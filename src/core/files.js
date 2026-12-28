const fs = require('fs');
const path = require('path');

const read = (file) => { try { return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''); } catch { return null; } };
const list = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const json = (file) => { try { return JSON.parse(read(file)); } catch { return null; } };
const exists = (file) => { try { return !!file && fs.existsSync(file); } catch { return false; } };

// Programs that ship beside a game but are not the game.
const HELPER = /unins|setup|install|redist|crash|report|helper|updater|cleanup|activation|touchup|dxwebsetup|vcredist|notification|overlay|cefsharp|cefprocess|webhelper/i;

// Guesses which program starts a game: one named like the folder, otherwise the biggest.
function mainExe(dir, name = '', depth = 3) {
  const found = [];
  (function walk(d, left) {
    for (const e of list(d)) {
      const file = path.join(d, e.name);
      if (e.isDirectory()) { if (left && !/redist|support|__installer|directx|easyanticheat|battleye/i.test(e.name)) walk(file, left - 1); }
      else if (/\.exe$/i.test(e.name) && !HELPER.test(e.name)) {
        let size = 0;
        try { size = fs.statSync(file).size; } catch {}
        found.push({ file, base: e.name.slice(0, -4).toLowerCase().replace(/[^a-z0-9]/g, ''), size });
      }
    }
  })(dir, depth);
  const want = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  found.sort((a, b) => (b.base === want) - (a.base === want) || b.size - a.size);
  return found[0]?.file || '';
}
module.exports = { read, list, json, exists, mainExe, HELPER };
