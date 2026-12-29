// Finds the little icon of a game, launcher or Store app, all from files already on this PC.
const path = require('path');
const { read, list, exists, mainExe } = require('./files');

// The logo a Store app ships, from the sizes it provides.
function storeLogo(family, system) {
  const app = (system?.packages || []).find((p) => p.family === family);
  if (!app?.location) return '';
  const manifest = read(path.join(app.location, 'AppxManifest.xml')) || '';
  const named = /Square44x44Logo="([^"]+)"/.exec(manifest)?.[1] || /<Logo>([^<]+)<\/Logo>/.exec(manifest)?.[1];
  if (!named) return '';
  const file = path.join(app.location, ...named.split(/[\\/]/));
  const base = path.basename(file, path.extname(file)).toLowerCase();
  const sizes = ['targetsize-48', 'targetsize-64', 'targetsize-44', 'scale-200', 'targetsize-32', 'scale-100'];
  const order = (n) => { const i = sizes.findIndex((t) => n.toLowerCase().includes(t)); return i < 0 ? sizes.length : i; };
  const best = list(path.dirname(file)).map((e) => e.name)
    .filter((n) => n.toLowerCase().startsWith(base) && /\.png$/i.test(n) && !/contrast/i.test(n))
    .sort((a, b) => order(a) - order(b))[0];
  return best ? path.join(path.dirname(file), best) : '';
}

const iconFile = (value) => {
  const file = String(value || '').replace(/,\s*-?\d+$/, '').replace(/^"|"$/g, '');
  return /\.(exe|ico)$/i.test(file) && !/unins|setup/i.test(path.basename(file)) && exists(file) ? file : '';
};
const familyOf = (appsFolder) => String(appsFolder || '').split('!')[0];

// Returns a picture, program or icon file, or ''.
function gameLogo(g, { steamDir, system }) {
  if (g.source === 'steam') {
    const id = g.id.slice(6), cache = path.join(steamDir || '', 'appcache', 'librarycache');
    // Steam keeps each game's icon under a long code for a name.
    const own = list(path.join(cache, id)).find((e) => /^[0-9a-f]{40}\.jpg$/i.test(e.name));
    if (own) return path.join(cache, id, own.name);
    if (exists(path.join(cache, `${id}_icon.jpg`))) return path.join(cache, `${id}_icon.jpg`);
    const listed = iconFile(system?.installed?.find((p) => p.key === `Steam App ${id}`)?.icon);
    if (listed) return listed;
  }
  if (g.launch?.appsFolder) {
    const logo = storeLogo(familyOf(g.launch.appsFolder), system);
    if (logo) return logo;
  }
  if (g.icon && iconFile(g.icon)) return iconFile(g.icon);
  if (g.source !== 'riot' && g.launch?.exe && exists(g.launch.exe)) return g.launch.exe;
  return g.dirs?.[0] ? mainExe(g.dirs[0], g.name) : '';
}

const LAUNCHER_NAMES = {
  epic: /^epic games launcher$/i, gog: /^gog galaxy$/i, ubisoft: /^ubisoft connect$/i, ea: /^(ea app|ea desktop)$/i,
  battlenet: /^battle\.net$/i, rockstar: /^rockstar games launcher$/i, riot: /^riot client$/i, amazon: /^amazon games$/i,
};
function launcherLogo(source, { steamDir, system }) {
  if (source === 'steam') { const exe = path.join(steamDir || '', 'steam.exe'); return exists(exe) ? exe : ''; }
  if (source === 'xbox') { const app = system?.packages?.find((p) => p.name === 'Microsoft.GamingApp'); return app ? storeLogo(app.family, system) : ''; }
  const name = LAUNCHER_NAMES[source];
  const entry = name && system?.installed?.find((p) => name.test(p.name || ''));
  return entry ? iconFile(entry.icon) : '';
}

// A program chosen to open or close with a game.
function programLogo(value, { system }) {
  if (value.startsWith('shell:AppsFolder\\')) return storeLogo(familyOf(value.slice(17)), system);
  return exists(value) ? value : '';
}
module.exports = { gameLogo, launcherLogo, programLogo, storeLogo };
