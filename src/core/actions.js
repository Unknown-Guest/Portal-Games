// Opens and closes the programs chosen for a game as it starts and stops.
const path = require('path');

// Some apps move to a new "app-1.2.3" folder with every update; those still count as the same program.
const VERSION = /\\app-\d+(\.\d+)+\\/;
const STORE_VERSION = /(\\windowsapps\\[^\\_]+)_[^\\]*(__[a-z0-9]+\\)/;
const norm = (p) => String(p || '').replace(/\//g, '\\').toLowerCase().replace(VERSION, '\\app\\').replace(STORE_VERSION, '$1$2');

// Where a chosen program is now, if an update has moved it.
function current(exe) {
  const fs = require('fs');
  if (fs.existsSync(exe)) return exe;
  const m = /^(.*)[\\/]app-\d+(?:\.\d+)+[\\/](.*)$/i.exec(exe);
  if (!m) return '';
  try {
    return fs.readdirSync(m[1]).filter((n) => /^app-\d/i.test(n)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
      .map((n) => path.join(m[1], n, m[2])).find((p) => fs.existsSync(p)) || '';
  } catch { return ''; }
}
// A game has to be gone for this many looks in a row, so a restart is not taken for closing it.
const GONE_AFTER = 3;
// Never closed, whatever is chosen: Windows, the launchers games need, anti-cheat and this app.
const KEEP = /\\windows\\|\\(explorer|steam|steamwebhelper|steamservice|epicgameslauncher|eadesktop|ealauncher|battle\.net|galaxyclient|upc|ubisoftconnect|riotclientservices|minecraftlauncher|portal games|[^\\]*(easyanticheat|beservice|battleye|vgtray|vgc)[^\\]*)\.exe$|\\(easyanticheat|battleye|riot vanguard)\\/;
const mayClose = (exe) => !KEEP.test(norm(exe));

function actions({ list, open, close }) {
  const active = new Map();   // running game -> looks missed in a row
  const closed = new Map();   // program we closed -> the games that wanted it closed

  return async function step(ids, games) {
    const started = [...ids].filter((id) => !active.has(id));
    const stopped = [];
    for (const id of ids) active.set(id, 0);
    for (const [id, missed] of active) {
      if (ids.has(id)) continue;
      if (missed + 1 >= GONE_AFTER) { active.delete(id); stopped.push(id); } else active.set(id, missed + 1);
    }
    if (!started.length && !stopped.length) return;

    const running = list();
    const pidsOf = (exe) => running.filter((p) => norm(p.path) === norm(exe)).map((p) => p.pid);
    for (const id of started) {
      const programs = games[id]?.programs || {};
      for (const exe of programs.close || []) {
        const pids = pidsOf(exe);
        if (!mayClose(exe) || (!pids.length && !closed.has(exe))) continue;
        if (!closed.has(exe)) closed.set(exe, new Set());
        closed.get(exe).add(id);
        for (const pid of pids) await close(pid).catch(() => {});
      }
      for (const exe of programs.open || []) if (!pidsOf(exe).length) await open(exe).catch(() => {});
    }
    for (const [exe, wanted] of closed) {
      for (const id of stopped) wanted.delete(id);
      if (wanted.size) continue;
      closed.delete(exe);
      if (!pidsOf(exe).length) await open(exe).catch(() => {});
    }
  };
}

// How much room a folder takes. Gives up on anything enormous instead of running for ever.
async function folderSize(dir, limit = 200000) {
  const fs = require('fs').promises;
  let total = 0, seen = 0;
  const queue = [dir];
  while (queue.length) {
    const current = queue.pop();
    let entries;
    try { entries = await fs.readdir(current, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (++seen > limit) return 0;
      const file = path.join(current, e.name);
      if (e.isDirectory()) queue.push(file);
      else if (e.isFile()) try { total += (await fs.stat(file)).size; } catch {}
    }
  }
  return total;
}
module.exports = { actions, folderSize, mayClose, current };
