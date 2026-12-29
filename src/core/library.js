// The library and the playtime, kept in one file on this PC.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { mayClose } = require('./actions');

const LONGEST_GAP = 30000;   // longer than this between looks means the PC was asleep
const day = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fresh = () => ({ games: {}, days: {}, collections: [], settings: { closeToTray: true, epicCovers: true, view: 'grid', groups: false, sort: 'name', breakMinutes: 0, shortcut: '' } });
const total = (g) => Math.max(g.steamMs || 0, (g.base || 0) + (g.ms || 0));
const clean = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

const BREAKS = [0, 30, 60, 90, 120, 180];
const SHORTCUTS = ['', 'Control+Alt+G', 'Control+Shift+G', 'Control+Alt+P'];

class Library {
  constructor(dir, now = Date.now) {
    this.file = path.join(dir, 'games.json');
    this.now = now;
    let saved = null;
    try { saved = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) {
      // A damaged file is kept aside instead of being written over.
      if (e.code !== 'ENOENT') try { fs.renameSync(this.file, `${this.file}.damaged`); } catch {}
    }
    const base = fresh();
    this.data = { ...base, ...saved, settings: { ...base.settings, ...saved?.settings } };
    this.last = 0;
    this.playing = new Set();
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(`${this.file}.new`, JSON.stringify(this.data));
    fs.renameSync(`${this.file}.new`, this.file);
  }

  get(id) {
    if (!Object.hasOwn(this.data.games, id)) throw new Error('No such game');
    return this.data.games[id];
  }

  // Takes the result of a scan. A source that could not be read keeps what it had.
  merge({ games, failed }) {
    const seen = new Set();
    for (const found of games) {
      seen.add(found.id);
      const old = this.data.games[found.id];
      this.data.games[found.id] = { added: this.now(), ms: 0, collections: [], ...old, ...found, installed: true };
    }
    const launcher = games.find((g) => g.java);
    if (launcher) this.fold(launcher.id, /^minecraft:(java|bedrock|launcher)$/);
    for (const g of Object.values(this.data.games)) {
      if (g.source !== 'manual' && !seen.has(g.id) && !failed.includes(g.source)) g.installed = false;
      if (g.source === 'manual') g.installed = fs.existsSync(g.launch.exe);
    }
    this.save();
  }

  // Moves what was recorded under entries that are now one into that one.
  fold(into, old) {
    const to = this.data.games[into];
    for (const id of Object.keys(this.data.games).filter((k) => k !== into && old.test(k))) {
      const from = this.data.games[id];
      to.ms = (to.ms || 0) + (from.ms || 0);
      to.lastPlayed = Math.max(to.lastPlayed || 0, from.lastPlayed || 0);
      to.added = Math.min(to.added, from.added || to.added);
      to.favourite = !!(to.favourite || from.favourite);
      to.collections = [...new Set([...(to.collections || []), ...(from.collections || [])])];
      to.picture ||= from.picture;
      for (const day of Object.values(this.data.days)) {
        if (day[id]) day[into] = (day[into] || 0) + day[id];
        delete day[id];
      }
      delete this.data.games[id];
    }
  }

  steamHours(hours) {
    for (const [id, h] of Object.entries(hours)) {
      const g = this.data.games[id];
      if (!g) continue;
      // What Steam had before this app started counting.
      if (g.base === undefined) g.base = Math.max(0, h.ms - (g.ms || 0));
      g.steamMs = h.ms;
      g.lastPlayed = Math.max(g.lastPlayed || 0, h.last);
    }
    this.save();
  }

  // Called every few seconds with the games that are running.
  tick(ids) {
    const now = this.now(), passed = now - this.last;
    const count = this.last && passed > 0 && passed <= LONGEST_GAP;
    const due = [], every = this.data.settings.breakMinutes * 60000;
    for (const id of ids) {
      const g = this.data.games[id];
      if (!g) continue;
      // Time counts only for a game that was also running at the look before.
      if (!count || !this.playing.has(id)) g.session = 0;
      if (count && this.playing.has(id)) {
        const before = g.session || 0;
        g.session = before + passed;
        g.longest = Math.max(g.longest || 0, g.session);
        if (every && Math.floor(g.session / every) > Math.floor(before / every)) due.push({ name: g.name, ms: g.session });
        g.ms = (g.ms || 0) + passed;
        const today = this.data.days[day(now)] ||= {};
        today[id] = (today[id] || 0) + passed;
      }
      g.lastPlayed = now;
    }
    this.playing = new Set(ids);
    this.last = now;
    return due;
  }

  addProgram(id, kind, exe, name = '') {
    const g = this.get(id);
    if (!['open', 'close'].includes(kind)) throw new Error('Unknown');
    // A shortcut can only be opened: what it starts cannot be told apart well enough to close it.
    if (!(kind === 'open' ? /\.(exe|lnk)$|^shell:AppsFolder\\/i : /\.exe$/i).test(exe)) throw new Error('Choose a program (.exe)');
    if (kind === 'close' && !mayClose(exe)) throw new Error('That program cannot be closed');
    g.programs ||= {};
    const same = (p) => p.toLowerCase() === exe.toLowerCase();
    // One program cannot be both opened and closed.
    for (const k of ['open', 'close']) g.programs[k] = (g.programs[k] || []).filter((p) => !same(p));
    g.programs[kind].push(exe);
    if (name) (this.data.programNames ||= {})[exe] = clean(name, 80);
    this.save();
  }

  removeProgram(id, kind, exe) {
    const g = this.get(id);
    if (g.programs?.[kind]) g.programs[kind] = g.programs[kind].filter((p) => p !== exe);
    this.save();
  }

  folder(id) {
    const g = this.get(id);
    return g.source === 'manual' ? path.dirname(g.launch.exe) : g.folder || g.dirs?.[0] || '';
  }

  // Everything a game's own page shows.
  game(id) {
    const g = this.get(id);
    const now = new Date(this.now());
    const back = (n) => day(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n, 12));
    const on = (n) => this.data.days[back(n)]?.[id] || 0;
    return {
      longest: g.longest || 0, size: g.size || 0, programs: { open: g.programs?.open || [], close: g.programs?.close || [] }, names: this.data.programNames || {},
      days: Array.from({ length: 14 }, (_, i) => 13 - i).map((n) => ({ label: back(n).slice(8), ms: on(n) })),
      weeks: Array.from({ length: 8 }, (_, i) => 7 - i).map((w) => ({ label: back(w * 7 + 6).slice(5).split('-').reverse().join('/'), ms: Array.from({ length: 7 }, (_, d) => on(w * 7 + d)).reduce((a, b) => a + b, 0) })),
    };
  }

  addManual(exe, name) {
    const same = Object.values(this.data.games).find((g) => g.source === 'manual' && g.launch.exe.toLowerCase() === exe.toLowerCase());
    if (same) return same.id;
    const id = `manual:${crypto.randomBytes(6).toString('hex')}`;
    this.data.games[id] = {
      id, source: 'manual', name: clean(name, 80) || 'Game', dirs: [], exes: [exe], launch: { exe },
      added: this.now(), ms: 0, collections: [], installed: true,
    };
    this.save();
    return id;
  }

  remove(id) {
    if (this.get(id).source !== 'manual') throw new Error('Only added games can be removed');
    delete this.data.games[id];
    for (const d of Object.values(this.data.days)) delete d[id];
    this.save();
  }

  favourite(id, on) { this.get(id).favourite = !!on; this.save(); }
  hide(id, on) { this.get(id).hidden = !!on; this.save(); }

  addCollection(name) {
    const n = clean(name, 30);
    if (n && !this.data.collections.includes(n)) this.data.collections.push(n);
    this.save();
  }

  removeCollection(name) {
    this.data.collections = this.data.collections.filter((c) => c !== name);
    for (const g of Object.values(this.data.games)) g.collections = (g.collections || []).filter((c) => c !== name);
    this.save();
  }

  collect(id, name, on) {
    const g = this.get(id);
    if (!this.data.collections.includes(name)) throw new Error('No such collection');
    g.collections = (g.collections || []).filter((c) => c !== name).concat(on ? [name] : []);
    this.save();
  }

  settings(input) {
    const s = this.data.settings;
    for (const k of ['closeToTray', 'epicCovers', 'groups']) if (input[k] !== undefined) s[k] = !!input[k];
    if (['grid', 'list'].includes(input.view)) s.view = input.view;
    if (['name', 'last', 'most', 'added'].includes(input.sort)) s.sort = input.sort;
    if (BREAKS.includes(input.breakMinutes)) s.breakMinutes = input.breakMinutes;
    if (SHORTCUTS.includes(input.shortcut)) s.shortcut = input.shortcut;
    this.save();
  }

  view() {
    return {
      games: Object.values(this.data.games).map((g) => ({
        id: g.id, source: g.source, name: g.name, installed: g.installed !== false, favourite: !!g.favourite, hidden: !!g.hidden,
        collections: g.collections || [], added: g.added, lastPlayed: g.lastPlayed || 0, ms: total(g),
        canPlay: g.installed !== false && !!g.launch, playing: this.playing.has(g.id), picture: !!g.picture,
      })),
      collections: this.data.collections, settings: this.data.settings,
    };
  }

  stats() {
    const now = new Date(this.now());
    const back = (n) => day(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n, 12));
    const sum = (d) => Object.values(this.data.days[d] || {}).reduce((a, b) => a + b, 0);
    const span = (from, to) => Array.from({ length: to - from }, (_, i) => back(from + i));
    const top = (days) => {
      const by = {};
      for (const d of days) for (const [id, ms] of Object.entries(this.data.days[d] || {})) by[id] = (by[id] || 0) + ms;
      return Object.entries(by).filter(([id]) => this.data.games[id]).map(([id, ms]) => ({ id, name: this.data.games[id].name, ms })).sort((a, b) => b.ms - a.ms).slice(0, 5);
    };
    return {
      total: Object.values(this.data.games).reduce((a, g) => a + total(g), 0),
      today: sum(back(0)),
      week: span(0, 7).reduce((a, d) => a + sum(d), 0),
      days: span(0, 14).reverse().map((d) => ({ label: d.slice(8), ms: sum(d) })),
      weeks: Array.from({ length: 8 }, (_, i) => 7 - i).map((w) => ({ label: back(w * 7 + 6).slice(5).split('-').reverse().join('/'), ms: span(w * 7, w * 7 + 7).reduce((a, d) => a + sum(d), 0) })),
      topWeek: top(span(0, 7)),
      topAll: Object.values(this.data.games).map((g) => ({ id: g.id, name: g.name, ms: total(g) })).filter((g) => g.ms).sort((a, b) => b.ms - a.ms).slice(0, 10),
    };
  }
}
module.exports = { Library, total };
