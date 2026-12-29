// Works out which games the running programs belong to.
const { HELPER } = require('./files');
const { mayClose } = require('./actions');

const norm = (p) => String(p || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
const base = (p) => p.slice(p.lastIndexOf('\\') + 1);
// A drive or a top folder is too wide to count everything inside it as one game.
const usable = (dir) => dir.split('\\').filter(Boolean).length >= 3 || (/^[a-z]:\\/.test(dir) && dir.split('\\').filter(Boolean).length >= 2 && !/^[a-z]:\\(windows|users|program files( \(x86\))?|programdata)$/.test(dir));
const CLIENT = /--assetIndex|net\.minecraft\.client\.|KnotClient/i;

function matcher(games) {
  const dirs = [], exes = new Map(), names = new Map();
  let java = null;
  for (const g of games) {
    for (const d of g.dirs || []) if (usable(norm(d))) dirs.push([norm(d) + '\\', g.id]);
    for (const e of g.exes || []) exes.set(norm(e), g.id);
    for (const n of g.names || []) names.set(n.toLowerCase(), g.id);
    if (g.java) java = g.id;
  }
  dirs.sort((a, b) => b[0].length - a[0].length);
  return {
    java,
    of(file, helpers = false) {
      const p = norm(file), name = base(p);
      const own = exes.get(p) || names.get(name);
      if (own) return own;
      if (!helpers && HELPER.test(name)) return null;
      return dirs.find(([d]) => p.startsWith(d))?.[1] || null;
    },
  };
}

function running({ list, commandLines }) {
  const known = new Map();   // Java programs already looked at
  return async (games) => {
    const match = matcher(games), found = new Set(), javas = [];
    for (const p of list()) {
      const id = match.of(p.path);
      if (id) found.add(id);
      else if (match.java && /(^|[\\/])javaw?\.exe$/i.test(p.path)) javas.push(p.pid);
    }
    const fresh = javas.filter((pid) => !known.has(pid));
    if (fresh.length) {
      const lines = await commandLines(fresh);
      // Only yes or no is kept; the command line holds a sign-in token and is dropped at once.
      for (const pid of fresh) if (lines[pid] !== undefined) known.set(pid, CLIENT.test(lines[pid]));
    }
    for (const pid of [...known.keys()]) if (!javas.includes(pid)) known.delete(pid);
    if (javas.some((pid) => known.get(pid))) found.add(match.java);
    return found;
  };
}
// Every program that belongs to one game, for stopping it. Its own crash reporters and helpers are
// included; Windows, launchers and anti-cheat never are.
async function programsOf(id, games, list, commandLines) {
  const match = matcher(games), pids = [], javas = [];
  for (const p of list()) {
    if (!mayClose(p.path)) continue;
    if (match.of(p.path, true) === id) pids.push(p.pid);
    else if (match.java === id && /(^|[\\/])javaw?\.exe$/i.test(p.path)) javas.push(p.pid);
  }
  if (javas.length) {
    const lines = await commandLines(javas);
    pids.push(...javas.filter((pid) => CLIENT.test(lines[pid] || '')));
  }
  return pids;
}
module.exports = { running, matcher, programsOf };
