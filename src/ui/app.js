const TABS = [['library', 'Library'], ['stats', 'Stats'], ['settings', 'Settings']];
const LAUNCHERS = { steam: 'Steam', epic: 'Epic', gog: 'GOG', ubisoft: 'Ubisoft', ea: 'EA', battlenet: 'Battle.net', xbox: 'Xbox', rockstar: 'Rockstar', riot: 'Riot', amazon: 'Amazon', minecraft: 'Minecraft', manual: 'Added' };
const SORTS = [['name', 'Name'], ['last', 'Last played'], ['most', 'Most played'], ['added', 'Date added']];
const order = {
  name: (a, b) => a.name.localeCompare(b.name), last: (a, b) => b.lastPlayed - a.lastPlayed || a.name.localeCompare(b.name),
  most: (a, b) => b.ms - a.ms || a.name.localeCompare(b.name), added: (a, b) => b.added - a.added || a.name.localeCompare(b.name),
};
let tab = 'library', state = null, search = '', filter = 'all', open = null, big = false;
const BREAKS = [[0, 'Off'], [30, '30 min'], [60, '1 hour'], [90, '90 min'], [120, '2 hours'], [180, '3 hours']];
const SHORTCUTS = [['', 'Off'], ['Control+Alt+G', 'Ctrl + Alt + G'], ['Control+Shift+G', 'Ctrl + Shift + G'], ['Control+Alt+P', 'Ctrl + Alt + P']];
const bytes = (n) => (n >= 1e9 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1024 ** 2))} MB`);

const time = (ms) => (ms ? span(ms) : '0M');
const when = (t) => (t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'Never');
const toast = (message) => {
  const t = $('#toast');
  t.textContent = message;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 4000);
};
const act = async (...args) => { try { return await call(...args); } catch (e) { toast(e.message); } };
const button = (text, onclick, className = '', name = '') => el('button', { type: 'button', className, onclick }, name ? icon(name) : null, text);
const iconButton = (label, name, onclick) => {
  const b = button('', onclick, '', name);
  b.title = label;
  b.setAttribute('aria-label', label);
  return b;
};
const toggle = (checked, onchange, label) => {
  const input = el('input', { type: 'checkbox', checked, onchange: () => onchange(input.checked) });
  input.setAttribute('aria-label', label);
  return el('span', { className: 'toggle-switch' }, input, el('span', { className: 'toggle-slider' }));
};

// An app's own small icon, left of its name. A plain mark stands in when there is none.
function logo(kind, key, fallback = true) {
  const box = el('span', { className: 'logo' });
  const img = el('img', { alt: '' });
  img.onerror = () => (fallback ? img.replaceWith(icon('library')) : box.remove());
  img.src = `cover://${kind}/${encodeURIComponent(key)}?v=${state.version}`;
  box.append(img);
  return box;
}

function art(g) {
  const box = el('span', { className: 'art' }, el('b', {}, g.name));
  const img = el('img', { alt: '', loading: 'lazy' });
  img.onerror = () => img.remove();
  img.onload = () => box.querySelector('b').remove();
  img.src = `cover://game/${encodeURIComponent(g.id)}?v=${state.version}`;
  box.append(img);
  return box;
}

// Starts the game straight from the library, without opening its details.
function playButton(g, className = 'play') {
  // Stopping loses anything unsaved, so it takes a second press.
  const b = g.playing
    ? button('Stop', (e) => twice(e.currentTarget, () => act('stop', g.id)), `${className} danger`, 'stop')
    : button(g.installed ? 'Play' : 'Uninstalled', () => act('play', g.id), className, 'play');
  b.disabled = !g.playing && !g.canPlay;
  b.setAttribute('aria-label', `${b.textContent} ${g.name}`);
  return b;
}
const withPlay = (g, main) => el('div', { className: 'game' }, main, playButton(g));

function tile(g) {
  return withPlay(g, el('button', { type: 'button', className: `tile${g.playing ? ' playing' : ''}${g.installed ? '' : ' gone'}`, title: g.name, onclick: () => details(g.id) },
    g.playing ? el('span', { className: 'tag' }, 'PLAYING') : null, g.favourite ? icon('star') : null, art(g),
    el('span', { className: 'meta' }, el('strong', {}, g.name), el('small', {}, `${time(g.ms)} \u00b7 ${LAUNCHERS[g.source].toUpperCase()}`))));
}
function line(g) {
  return withPlay(g, el('button', { type: 'button', className: `line${g.installed ? '' : ' gone'}`, onclick: () => details(g.id) },
    logo('icon', g.id), el('span', { className: 'name' }, g.name), g.playing ? el('small', {}, 'PLAYING') : null,
    el('small', {}, LAUNCHERS[g.source]), el('small', {}, time(g.ms)), el('small', {}, when(g.lastPlayed))));
}
const shelf = (games) => (state.settings.view === 'list' ? el('div', { className: 'rows' }, games.map(line)) : el('div', { className: 'tiles' }, games.map(tile)));
const heading = (text, count, source) => el('h2', {}, source ? logo('launcher', source, false) : null, text, el('span', { className: 'count' }, String(count)));

// --- library ---
function results() {
  const q = search.trim().toLowerCase();
  const shown = state.games.filter((g) => {
    if (q && !g.name.toLowerCase().includes(q)) return false;
    if (filter === 'hidden') return g.hidden;
    if (g.hidden) return false;
    if (filter === 'favourites') return g.favourite;
    if (filter.startsWith('c:')) return g.collections.includes(filter.slice(2));
    return true;
  }).sort(order[state.settings.sort]);
  const installed = shown.filter((g) => g.installed), gone = shown.filter((g) => !g.installed);
  const out = [];
  const recent = state.games.filter((g) => g.installed && !g.hidden && g.lastPlayed).sort(order.last).slice(0, 8);
  if (filter === 'all' && !q && recent.length) out.push(el('h2', {}, 'Recently played'), el('div', { className: 'recent' }, recent.map(tile)));
  if (state.settings.groups) {
    for (const [source, label] of Object.entries(LAUNCHERS)) {
      const group = installed.filter((g) => g.source === source);
      if (group.length) out.push(heading(label, group.length, source), shelf(group));
    }
  } else if (installed.length) out.push(heading('Games', installed.length), shelf(installed));
  if (gone.length) out.push(heading('Uninstalled', gone.length), shelf(gone));
  if (!shown.length) out.push(el('div', { className: 'empty' }, state.scanning ? 'Looking for games' : 'No games'));
  return out;
}
const drawResults = () => $('#results')?.replaceChildren(...results());

function libraryPage() {
  const s = state.settings;
  const box = el('input', { type: 'search', placeholder: 'SEARCH', value: search, id: 'search', oninput: () => { search = box.value; drawResults(); } });
  const sort = el('select', { id: 'sort', onchange: () => act('settings', { sort: sort.value }) }, SORTS.map(([v, t]) => el('option', { value: v, selected: s.sort === v }, t)));
  const chip = (id, label) => button(label, () => { filter = id; draw(); }, filter === id ? 'on' : '');
  return [
    el('div', { className: 'tools' }, box, sort,
      button('', () => act('settings', { view: s.view === 'grid' ? 'list' : 'grid' }), '', s.view === 'grid' ? 'list' : 'grid'),
      el('span', { className: 'switch' }, 'Launchers', toggle(s.groups, (on) => act('settings', { groups: on }), 'Group by launcher')),
      button('Add', async () => { const id = await act('add'); if (id) { await refresh(); details(id); } }, '', 'plus'),
      iconButton('Pick for me', 'dice', () => pick()),
      iconButton('Full screen', 'full', () => setBig(true))),
    el('div', { className: 'chips' }, chip('all', 'All'), chip('favourites', 'Favourites'),
      state.collections.map((c) => chip(`c:${c}`, c)), state.games.some((g) => g.hidden) ? chip('hidden', 'Hidden') : null,
      button('', newCollection, '', 'plus'),
      filter.startsWith('c:') ? button('Delete collection', (e) => twice(e.currentTarget, async () => { const name = filter.slice(2); filter = 'all'; await act('removeCollection', name); }), 'danger') : null),
    el('div', { id: 'results', style: 'display:contents' }, results()),
  ];
}

// A second press confirms anything that cannot be undone.
function twice(target, go) {
  if (target.dataset.sure) return go();
  target.dataset.sure = '1';
  target.textContent = 'Press again';
  setTimeout(() => { if (target.isConnected) draw(); }, 3000);
}

function closeModal() { $('#modal').hidden = true; $('#modal').replaceChildren(); }
function modal(box) { const m = $('#modal'); m.replaceChildren(box); m.hidden = false; }

function newCollection() {
  const input = el('input', { placeholder: 'NAME', maxLength: 30 });
  modal(el('form', { className: 'box', onsubmit: async (e) => { e.preventDefault(); await act('addCollection', input.value); closeModal(); await refresh(); } },
    el('h2', {}, 'New collection'), input,
    el('div', { className: 'row' }, el('button', { type: 'submit', className: 'primary' }, 'Add'), button('Cancel', closeModal))));
  input.focus();
}

function details(id) {
  open = id;
  big = false;
  $('#main').scrollTop = 0;
  draw();
}
const leave = () => { open = null; draw(); };

function programList(id, kind, label, programs, names) {
  const name = (p) => names[p] || p.split(/[\\/]/).pop().replace(/\.(exe|lnk)$/i, '');
  return el('div', { className: 'card' }, el('h2', {}, label),
    programs.map((p) => el('div', { className: 'item', title: p }, logo('program', p), el('span', { className: 'grow' }, name(p)),
      button('', async () => { await act('removeProgram', id, kind, p); draw(); }, 'icon', 'close'))),
    button('Add program', () => chooser(id, kind, label), '', 'plus'));
}

// Every app on the PC, to click instead of hunting through folders.
async function chooser(id, kind, label) {
  const rows = el('div', { className: 'apps' }, el('div', { className: 'empty' }, 'Loading'));
  const box = el('input', { type: 'search', placeholder: 'SEARCH', id: 'app-search', oninput: () => filter() });
  const filter = () => { const q = box.value.trim().toLowerCase(); for (const r of rows.children) if (r.dataset.name) r.hidden = !r.dataset.name.includes(q); };
  const panel = el('div', { className: 'box chooser' }, el('h2', {}, label), box, rows,
    el('div', { className: 'row' }, button('Browse', async () => { await act('addProgram', id, kind); closeModal(); draw(); }, '', 'folder'), button('Done', () => { closeModal(); draw(); }, 'primary')));
  modal(panel);
  box.focus();
  const found = (await act('programs', kind)) || [];
  if (!panel.isConnected) return;
  rows.replaceChildren(...found.map((p) => {
    const row = el('button', { type: 'button', className: 'app', title: p.name, onclick: async () => {
      await act('chooseProgram', id, kind, p.n);
      row.classList.add('on');
      row.querySelector('small').textContent = 'ADDED';
      draw();
    } }, p.icon ? el('img', { src: p.icon, alt: '' }) : el('span', { className: 'blank' }), el('span', { className: 'grow' }, p.name), el('small', {}, p.running ? 'RUNNING' : ''));
    row.dataset.name = p.name.toLowerCase();
    return row;
  }));
  if (!found.length) rows.append(el('div', { className: 'empty' }, 'No programs'));
  filter();
}

async function gamePage() {
  const g = state.games.find((x) => x.id === open);
  if (!g) { open = null; return libraryPage(); }
  const id = g.id, info = await call('game', id);
  const own = !['steam', 'epic'].includes(g.source);
  const again = async (...args) => { await act(...args); await refresh(); draw(); };
  const name = g.source === 'manual'
    ? el('input', { value: g.name, maxLength: 80, id: 'rename', onchange: () => again('rename', id, name.value) })
    : el('div', { className: 'title' }, g.name);
  const play = playButton(g, g.playing ? 'big' : 'primary big');
  const collections = state.collections.length
    ? el('div', { className: 'chips' }, state.collections.map((c) => button(c, () => again('collect', id, c, !g.collections.includes(c)), g.collections.includes(c) ? 'on' : '')))
    : null;
  const fact = (label, value) => [el('span', {}, label), el('b', {}, value)];
  return [
    el('div', { className: 'tools' }, button('Back', leave, 'back', 'back')),
    el('div', { className: 'card detail' }, art(g), el('div', { className: 'side' },
      el('div', { className: 'named' }, logo('icon', id), name),
      el('div', { className: 'facts' }, fact('Played', time(g.ms)), fact('Last played', when(g.lastPlayed)), fact('Longest session', time(info.longest)),
        info.size ? fact('Size', bytes(info.size)) : null, fact('Launcher', el('span', { className: 'named' }, ['manual', 'minecraft'].includes(g.source) ? null : logo('launcher', g.source, false), LAUNCHERS[g.source]))),
      play,
      el('div', { className: 'row' },
        button(g.favourite ? 'Unfavourite' : 'Favourite', () => again('favourite', id, !g.favourite), '', 'star'),
        button(g.hidden ? 'Unhide' : 'Hide', () => again('hide', id, !g.hidden)),
        info.folder ? button('Open folder', () => act('openFolder', id), '', 'folder') : null),
      collections,
      own ? el('div', { className: 'row' }, button('Picture', () => again('picture', id)), g.picture ? button('Remove picture', () => again('removePicture', id)) : null) : null,
      g.source === 'manual' ? el('div', { className: 'row' }, button('Remove', (e) => twice(e.currentTarget, async () => { open = null; await again('remove', id); }), 'danger')) : null)),
    el('div', { className: 'pair' },
      el('div', { className: 'card' }, el('h2', {}, 'Days'), chart(info.days)),
      el('div', { className: 'card' }, el('h2', {}, 'Weeks'), chart(info.weeks)),
      programList(id, 'open', 'Open with game', info.programs.open, info.names),
      programList(id, 'close', 'Close while playing', info.programs.close, info.names)),
  ];
}

// --- pick for me ---
function pick(stale = false, not = '') {
  const month = Date.now() - 30 * 86400000;
  const pool = state.games.filter((g) => g.canPlay && !g.hidden && !g.playing && (!stale || g.lastPlayed < month));
  const others = pool.filter((g) => g.id !== not);
  const from = others.length ? others : pool;
  const g = from[Math.floor(Math.random() * from.length)];
  modal(el('div', { className: 'box pick' },
    el('div', { className: 'chips' }, button('Any', () => pick(false), stale ? '' : 'on'), button('Not played lately', () => pick(true), stale ? 'on' : '')),
    g ? [art(g), el('div', { className: 'title' }, g.name), button('Play', () => { closeModal(); act('play', g.id); }, 'primary big', 'play')] : el('div', { className: 'empty' }, 'No games'),
    el('div', { className: 'row' }, button('Again', () => pick(stale, g?.id), '', 'dice'), button('Close', closeModal))));
}

// In full screen the cover is the button, so stopping asks in a box of its own.
function askStop(g) {
  const cancel = button('Cancel', closeModal);
  modal(el('div', { className: 'box' }, el('h2', {}, logo('icon', g.id), g.name),
    el('div', { className: 'row' }, button('Stop', () => { closeModal(); act('stop', g.id); }, 'danger', 'stop'), cancel)));
  cancel.focus();
}

// --- the full screen view, made for a controller ---
async function setBig(on) {
  big = on;
  open = null;
  closeModal();
  await act('fullScreen', on);
  await draw();
  if (on) $('#main .tile')?.focus();
}
function bigPage() {
  const games = state.games.filter((g) => g.installed && !g.hidden && g.canPlay).sort((a, b) => b.lastPlayed - a.lastPlayed || a.name.localeCompare(b.name));
  return [
    el('div', { className: 'tools' }, el('span', { className: 'grow' }), button('Exit', () => setBig(false), 'back', 'close')),
    el('div', { className: 'tiles huge' }, games.map((g) => el('button', { type: 'button', className: `tile${g.playing ? ' playing' : ''}`, title: g.name, onclick: () => (g.playing ? askStop(g) : act('play', g.id)) },
      g.playing ? el('span', { className: 'tag' }, 'PLAYING') : null, art(g), el('span', { className: 'meta' }, el('strong', {}, g.name), el('small', {}, time(g.ms)))))),
    games.length ? null : el('div', { className: 'empty' }, 'No games'),
  ].filter(Boolean);
}

// --- stats ---
function chart(points) {
  const NS = 'http://www.w3.org/2000/svg';
  const node = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  const svg = node('svg', { viewBox: '0 0 600 150', class: 'chart' });
  const max = Math.max(...points.map((p) => p.ms), 1), step = 600 / points.length;
  svg.append(node('line', { x1: 0, x2: 600, y1: 130, y2: 130 }));
  points.forEach((p, i) => {
    const h = Math.round((p.ms / max) * 120);
    const bar = node('rect', { x: i * step + step * 0.2, y: 130 - h, width: step * 0.6, height: h });
    const title = node('title', {}); title.textContent = time(p.ms); bar.append(title);
    const label = node('text', { x: i * step + step / 2, y: 145 }); label.textContent = p.label;
    svg.append(bar, label);
  });
  return svg;
}
async function statsPage() {
  const s = await call('stats');
  const number = (label, ms) => el('div', { className: 'card' }, el('strong', {}, time(ms)), el('span', {}, label));
  const top = (title, rows) => el('div', { className: 'card' }, el('h2', {}, title),
    rows.length ? rows.map((r) => el('div', { className: 'item' }, logo('icon', r.id), el('span', { className: 'grow' }, r.name), el('b', {}, time(r.ms)))) : el('div', { className: 'empty' }, 'Nothing yet'));
  return [
    el('div', { className: 'numbers' }, number('All time', s.total), number('Today', s.today), number('Last 7 days', s.week)),
    el('div', { className: 'pair' },
      el('div', { className: 'card' }, el('h2', {}, 'Days'), chart(s.days)),
      el('div', { className: 'card' }, el('h2', {}, 'Weeks'), chart(s.weeks)),
      top('Last 7 days', s.topWeek), top('All time', s.topAll)),
  ];
}

// --- settings ---
async function settingsPage() {
  const info = await call('info'), s = state.settings;
  const choice = (key, options) => {
    const select = el('select', { id: key, onchange: async () => { await act('settings', { [key]: key === 'breakMinutes' ? Number(select.value) : select.value }); await refresh(); draw(); } },
      options.map(([v, t]) => el('option', { value: v, selected: s[key] === v }, t)));
    select.setAttribute('aria-label', key === 'breakMinutes' ? 'Break reminder' : 'Keyboard shortcut');
    return select;
  };
  const row = (label, control) => el('div', { className: 'item' }, el('span', {}, label), control);
  return [el('div', { className: 'pair' },
    el('div', { className: 'card settings' }, el('h2', {}, 'Settings'),
      row('Start with Windows', toggle(info.startup, (on) => act('startup', on), 'Start with Windows')),
      row('Keep in tray when closed', toggle(s.closeToTray, (on) => act('settings', { closeToTray: on }), 'Keep in tray when closed')),
      row('Download Epic covers', toggle(s.epicCovers, (on) => act('settings', { epicCovers: on }), 'Download Epic covers')),
      row('Break reminder', choice('breakMinutes', BREAKS)),
      row('Keyboard shortcut', choice('shortcut', SHORTCUTS))),
    el('div', { className: 'card settings' }, el('h2', {}, 'Games'),
      row(`${state.games.filter((g) => g.installed).length} installed`, button(state.scanning ? 'Looking' : 'Rescan', () => act('scan'), '', 'refresh'))),
    el('div', { className: 'card settings' }, el('h2', {}, 'Updates'),
      row(`Version ${info.version}`, el('span', { className: 'value' }, info.status)),
      el('div', { className: 'row' }, button('Check', async () => { await act('checkUpdates'); draw(); }), info.ready ? button('Restart and update', () => act('install'), 'primary') : null)))];
}

let drawing = 0;
async function draw() {
  const mine = ++drawing;
  const content = big ? bigPage() : open ? await gamePage() : tab === 'library' ? libraryPage() : tab === 'stats' ? await statsPage() : await settingsPage();
  if (mine !== drawing) return;
  const main = $('#main'), top = main.scrollTop, typing = document.activeElement?.id === 'search';
  document.body.classList.toggle('big', big);
  main.replaceChildren(...content);
  main.scrollTop = top;
  if (typing) { const s = $('#search'); s?.focus(); s?.setSelectionRange(search.length, search.length); }
  for (const b of $('#nav').children) b.classList.toggle('on', b.dataset.tab === tab);
  $('#sub').textContent = state.scanning ? 'Scanning' : state.games.some((g) => g.playing) ? 'Playing' : '';
}
// Playtime shows in whole minutes, so smaller changes are not worth redrawing for.
const signature = (s) => JSON.stringify(s, (key, value) => (key === 'ms' ? Math.round(value / 60000) : key === 'lastPlayed' ? Math.floor(value / 3600000) : value));
let seen = '';
let asking = 0;
async function refresh() {
  const mine = ++asking;
  const next = await call('state');
  if (mine !== asking) return;
  const mark = signature(next);
  if (mark === seen) return;
  seen = mark;
  state = next;
  document.body.classList.toggle('framed', state.titlebar);
  // A controller or keyboard keeps its place.
  const controls = () => [...($('#modal').hidden ? document : $('#modal')).querySelectorAll('button,select,input')];
  const at = controls().indexOf(document.activeElement);
  await draw();
  if (at >= 0 && document.activeElement === document.body) controls()[at]?.focus();
}

$('#nav').append(...TABS.map(([id, label]) => {
  const b = button('', () => { tab = id; open = null; closeModal(); $('#main').scrollTop = 0; draw(); }, '', id);
  b.append(el('span', {}, label));
  b.title = label;
  b.dataset.tab = id;
  return b;
}));
$('#modal').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeModal(); });
// Back closes whatever is on top: a box, then a game's page, then full screen.
const back = () => { if (!$('#modal').hidden) closeModal(); else if (open) leave(); else if (big) setBig(false); };
addEventListener('keydown', (e) => { if (e.key === 'Escape') back(); });

// --- controller: move with the d-pad or left stick, A chooses, B goes back, the shoulders change tabs, Start is full screen ---
function move(dx, dy) {
  const scope = $('#modal').hidden ? document : $('#modal');
  const all = [...scope.querySelectorAll('button:not(:disabled),select,.toggle-switch input')].filter((n) => n.offsetParent);
  const now = document.activeElement;
  if (!all.includes(now)) return (scope.querySelector('.tile,.line,button.primary') || all[0])?.focus();
  const centre = (n) => { const r = n.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
  const [x, y] = centre(now);
  let best = null, score = Infinity;
  for (const n of all) {
    const [a, b] = centre(n), along = (a - x) * dx + (b - y) * dy, across = Math.abs((a - x) * dy) + Math.abs((b - y) * dx);
    if (along > 4 && along + across * 3 < score) { best = n; score = along + across * 3; }
  }
  if (best) { best.focus(); best.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
}
const held = {};
function pad() {
  const p = [...(navigator.getGamepads?.() || [])].find(Boolean);
  if (p && document.hasFocus()) {
    const b = (i) => !!p.buttons[i]?.pressed, [ax = 0, ay = 0] = p.axes;
    const actions = {
      up: [b(12) || ay < -0.6, () => move(0, -1)], down: [b(13) || ay > 0.6, () => move(0, 1)],
      left: [b(14) || ax < -0.6, () => move(-1, 0)], right: [b(15) || ax > 0.6, () => move(1, 0)],
      a: [b(0), () => document.activeElement?.click()], b: [b(1), back], start: [b(9), () => setBig(!big)],
      prev: [b(4), () => step(-1)], next: [b(5), () => step(1)],
    };
    const now = performance.now();
    for (const [key, [down, go]] of Object.entries(actions)) {
      if (!down) delete held[key];
      else if (!held[key]) { held[key] = now + 400; go(); }
      else if (now > held[key] && !['a', 'b', 'start', 'prev', 'next'].includes(key)) { held[key] = now + 130; go(); }
    }
  }
  requestAnimationFrame(pad);
}
const step = (n) => { if (big) return; const i = TABS.findIndex(([id]) => id === tab); $('#nav').children[(i + n + TABS.length) % TABS.length].click(); };
addEventListener('gamepadconnected', () => requestAnimationFrame(pad), { once: true });

// While a game runs, updates arrive every few seconds; open lists and text boxes are left alone.
window.games_.on(() => {
  if (['SELECT', 'INPUT'].includes(document.activeElement?.tagName) && document.activeElement.type !== 'checkbox' && document.activeElement.id !== 'search') return;
  refresh();
});
refresh();
