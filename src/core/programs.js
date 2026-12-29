// The list to choose a program from: Start menu shortcuts, Microsoft Store apps and what is running now.
const fs = require('fs');
const path = require('path');
const { mayClose, current } = require('./actions');

const NOT_AN_APP = /unins|uninstall|remove |repair|readme|help|manual|licen[cs]e|website|release notes|crash|report/i;
const OWN = /^portal games$/i;
const STORE_ID = /^[^\\!]+_[a-z0-9]{13}![^\\]+$/i;
const INTERNAL = /\\windows\\|helper|crashpad|crashhandler|updater|service|host\.exe$|broker/i;

// Every Start menu shortcut under the given folders.
function shortcuts(folders, read) {
  const found = [];
  const walk = (dir, depth) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const file = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth < 4) walk(file, depth + 1); }
      else if (/\.lnk$/i.test(e.name)) {
        try { const link = read(file); found.push({ name: e.name.slice(0, -4), lnk: file, target: link.target, args: link.args || '' }); } catch {}
      }
    }
  };
  folders.forEach((f) => walk(f, 0));
  return found;
}

// `kind` is 'open' or 'close'. Each entry's `value` is what gets remembered.
function choices(kind, { links = [], startApps = [], running = [] }) {
  const out = new Map();   // by name, so one app is listed once
  const add = (name, value, extra) => {
    const key = name.toLowerCase();
    if (!out.has(key) && !OWN.test(name)) out.set(key, { name, value, running: false, icon: '', ...extra });
  };
  const live = new Set(running.map((p) => p.path.toLowerCase()));

  for (const s of links) {
    if (NOT_AN_APP.test(s.name) || !/\.exe$/i.test(s.target || '')) continue;
    // Apps like Discord start through an updater, which is told which program to run.
    const through = /--processStart[ =]"?([^"]+?\.exe)/i.exec(s.args || '');
    let exe = s.target;
    if (through) {
      const folder = path.dirname(s.target);
      let versions = [];
      try { versions = fs.readdirSync(folder).filter((n) => /^app-\d/i.test(n)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })); } catch {}
      exe = versions.map((v) => path.join(folder, v, through[1])).find((p) => fs.existsSync(p)) || '';
    }
    if (kind === 'open') add(s.name, s.args ? s.lnk : s.target, { icon: exe || s.target, running: live.has(exe.toLowerCase()) });
    else if (exe && mayClose(exe) && !/\\windows\\/i.test(exe)) add(s.name, exe, { icon: exe, running: live.has(exe.toLowerCase()) });
  }

  if (kind === 'open') {
    for (const a of startApps) if (STORE_ID.test(a.id) && !NOT_AN_APP.test(a.name)) add(a.name, `shell:AppsFolder\\${a.id}`);
  } else {
    const listed = new Set([...out.values()].map((c) => c.value.toLowerCase()));
    for (const p of running) {
      if (listed.has(p.path.toLowerCase()) || INTERNAL.test(p.path) || !mayClose(p.path) || !/\.exe$/i.test(p.path)) continue;
      listed.add(p.path.toLowerCase());
      add(p.path.split(/[\\/]/).pop().slice(0, -4), p.path, { icon: p.path, running: true });
    }
  }
  // Running programs come first when choosing what to close.
  return [...out.values()].sort((a, b) => (kind === 'close' ? b.running - a.running : 0) || a.name.localeCompare(b.name));
}
module.exports = { shortcuts, choices, current };
