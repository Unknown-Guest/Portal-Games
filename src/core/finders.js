// Finds installed games by reading what each launcher keeps on this PC. Nothing is signed in to,
// and no launcher or game file is ever changed.
const path = require('path');
const { vdf } = require('./vdf');
const { appNames } = require('./appinfo');
const { read, list, json, exists, mainExe } = require('./files');

const game = (source, key, name, extra) => ({ id: `${source}:${key}`, source, name: String(name).trim(), dirs: [], exes: [], ...extra });

// --- Steam ---
const STEAM_TOOLS = /^(228980|1070560|1391110|1628350|1493710|2180100|961940|1887720|2805730)$/;
const TOOL_NAMES = /^(proton|steam linux runtime|steamworks common)/i;

// Steam sometimes writes a stand-in such as "appid_123" where a game's name belongs, when it
// rebuilds that game's file before it has downloaded the game's details.
const noName = (name) => !String(name || '').trim() || /^(appid[_ ]?\d+|valvetestapp\d+)$/i.test(String(name).trim());

// The proper name, from the best place that has one: the file itself, Steam's cache of game
// details, the entry Steam adds to Windows' installed programs, then the game's folder.
function steamNames(found, steamDir, system) {
  const missing = found.filter((a) => noName(a.name));
  const cached = missing.length ? appNames(path.join(steamDir, 'appcache', 'appinfo.vdf'), missing.map((a) => a.appid)) : {};
  for (const a of missing) {
    const listed = system?.installed?.find((p) => p.key === `Steam App ${a.appid}`)?.name;
    a.name = [cached[a.appid], listed, a.installdir].find((n) => !noName(n)) || `Steam game ${a.appid}`;
  }
}

function steam({ steamDir, system }) {
  if (!steamDir || !exists(path.join(steamDir, 'steamapps'))) return [];
  const libraries = new Set([path.resolve(steamDir)]);
  const folders = vdf(read(path.join(steamDir, 'steamapps', 'libraryfolders.vdf')) || '').libraryfolders || {};
  for (const f of Object.values(folders)) {
    const p = typeof f === 'string' ? (/[\\/]/.test(f) ? f : '') : f.path;
    if (p) libraries.add(path.resolve(p));
  }
  const manifests = [];
  for (const lib of libraries) {
    const apps = path.join(lib, 'steamapps');
    for (const e of list(apps)) {
      if (!/^appmanifest_\d+\.acf$/i.test(e.name)) continue;
      const a = vdf(read(path.join(apps, e.name)) || '').appstate;
      if (!a || !/^\d+$/.test(a.appid || '') || !a.installdir) continue;
      if (STEAM_TOOLS.test(a.appid)) continue;
      // Bit 4 means fully installed; a game still downloading is left out.
      if (a.stateflags && !(Number(a.stateflags) & 4)) continue;
      manifests.push({ appid: a.appid, name: a.name, installdir: a.installdir, size: Number(a.sizeondisk) || 0, apps });
    }
  }
  steamNames(manifests, steamDir, system);
  const found = new Map();
  for (const a of manifests) {
    if (TOOL_NAMES.test(a.name)) continue;
    found.set(a.appid, game('steam', a.appid, a.name, {
      size: a.size, dirs: [path.join(a.apps, 'common', a.installdir)], launch: { url: `steam://rungameid/${a.appid}` },
    }));
  }
  return [...found.values()];
}

// The hours Steam itself has recorded, from the account used most recently on this PC.
function steamHours({ steamDir }) {
  const users = list(path.join(steamDir || '', 'userdata')).filter((e) => e.isDirectory());
  const files = users.map((u) => path.join(steamDir, 'userdata', u.name, 'config', 'localconfig.vdf')).filter(exists);
  const fs = require('fs');
  files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  const apps = vdf(read(files[0] || '') || '').userlocalconfigstore?.software?.valve?.steam?.apps || {};
  const out = {};
  for (const [id, a] of Object.entries(apps)) {
    const ms = (Number(a.playtime) || 0) * 60000, last = (Number(a.lastplayed) || 0) * 1000;
    if (ms || last) out[`steam:${id}`] = { ms, last };
  }
  return out;
}

// --- Epic ---
function epic({ programData }) {
  const dir = path.join(programData || '', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  const found = new Map();
  for (const e of list(dir)) {
    if (!/\.item$/i.test(e.name)) continue;
    const m = json(path.join(dir, e.name));
    if (!m || !m.AppName || !m.DisplayName || !m.InstallLocation) continue;
    if (m.bIsIncompleteInstall || (m.MainGameAppName && m.MainGameAppName !== m.AppName)) continue;   // add-ons
    const categories = m.AppCategories || [];
    if (categories.length && !categories.includes('games')) continue;
    if (!exists(m.InstallLocation)) continue;
    const key = [m.CatalogNamespace, m.CatalogItemId, m.AppName].map((p) => encodeURIComponent(p || '')).join('%3A');
    found.set(m.AppName, game('epic', m.AppName, m.DisplayName, {
      size: Number(m.InstallSize) || 0, icon: m.LaunchExecutable ? path.join(m.InstallLocation, m.LaunchExecutable) : '', dirs: [path.resolve(m.InstallLocation)], catalogId: m.CatalogItemId,
      launch: { url: `com.epicgames.launcher://apps/${key}?action=launch&silent=true` },
    }));
  }
  return [...found.values()];
}

// Picture addresses the Epic launcher has noted down, by catalog item.
function epicCovers({ programData }) {
  const text = read(path.join(programData || '', 'Epic', 'EpicGamesLauncher', 'Data', 'Catalog', 'catcache.bin'));
  let items = [];
  try { items = JSON.parse(Buffer.from(text, 'base64').toString('utf8')); } catch {}
  const out = {};
  for (const item of Array.isArray(items) ? items : []) {
    const images = item.keyImages || [];
    const pick = images.find((i) => i.type === 'DieselGameBoxTall') || images.find((i) => i.type === 'DieselStoreFrontTall');
    if (pick?.url) out[item.id] = pick.url;
  }
  return out;
}

// --- Everything that Windows' list of installed programs knows about ---
const exeFrom = (value) => {
  const file = String(value || '').replace(/,\s*-?\d+$/, '').replace(/^"|"$/g, '');
  return /\.exe$/i.test(file) && !/unins|setup|installer/i.test(path.basename(file)) && exists(file) ? file : '';
};

// A game run straight from its own program.
function direct(source, key, name, dir, exe) {
  const file = exe || mainExe(dir, name);
  return file ? game(source, key, name, { dirs: [path.resolve(dir)], launch: { exe: file } }) : null;
}

function gog({ system }) {
  return (system.gog || []).map((g) => {
    if (g.dependsOn || !g.id || !g.name || !g.path || !exists(g.path)) return null;
    return direct('gog', g.id, g.name, g.path, exists(g.exe) ? g.exe : '');
  }).filter(Boolean);
}

function ubisoft({ system }) {
  return (system.ubisoft || []).map((u) => {
    if (!/^\d+$/.test(u.id) || !u.dir || !exists(u.dir)) return null;
    const entry = (system.installed || []).find((p) => p.key === `Uplay Install ${u.id}`);
    const name = entry?.name || path.basename(path.resolve(u.dir));
    return game('ubisoft', u.id, name, { dirs: [path.resolve(u.dir)], launch: { url: `uplay://launch/${u.id}/0` } });
  }).filter(Boolean);
}

const published = (system, publisher) => (system.installed || []).filter((p) => publisher.test(p.publisher || '') && p.name && p.location && exists(p.location));

function ea({ system }) {
  return published(system, /electronic arts/i)
    .filter((p) => !/^(ea app|ea desktop|origin|ea anticheat)\b/i.test(p.name))
    .map((p) => direct('ea', p.key, p.name, p.location, exeFrom(p.icon))).filter(Boolean);
}

function battlenet({ system }) {
  return published(system, /blizzard|activision/i)
    .filter((p) => !/^battle\.net/i.test(p.name))
    .map((p) => {
      const launcher = list(p.location).find((e) => / Launcher\.exe$/i.test(e.name));
      return direct('battlenet', p.key, p.name, p.location, launcher ? path.join(p.location, launcher.name) : exeFrom(p.icon));
    }).filter(Boolean);
}

function rockstar({ system }) {
  return published(system, /rockstar/i)
    .filter((p) => !/launcher|social club/i.test(p.name))
    .map((p) => direct('rockstar', p.key, p.name, p.location, exeFrom(p.icon))).filter(Boolean);
}

function riot({ system }) {
  return (system.installed || []).map((p) => {
    const m = /^"?([^"]*RiotClientServices\.exe)"?.*--uninstall-product=([a-z0-9_.-]+).*--uninstall-patchline=([a-z0-9_.-]+)/i.exec(p.uninstall || '');
    if (!m || !p.location || !exists(p.location)) return null;
    return game('riot', `${m[2]}.${m[3]}`, p.name, {
      icon: p.icon,
      dirs: [path.resolve(p.location)], launch: { exe: m[1], args: [`--launch-product=${m[2]}`, `--launch-patchline=${m[3]}`] },
    });
  }).filter(Boolean);
}

function amazon({ system }) {
  return (system.installed || []).map((p) => {
    const m = /Amazon Game Remover.*?-p\s+([A-Za-z0-9._-]+)/i.exec(p.uninstall || '');
    if (!m || !p.location || !exists(p.location)) return null;
    return game('amazon', m[1], p.name, { dirs: [path.resolve(p.location)], launch: { url: `amazon-games://play/${m[1]}` } });
  }).filter(Boolean);
}

// --- Xbox app and Microsoft Store games ---
const storeApp = (id) => ({ appsFolder: id });
const xml = (text, pattern) => (pattern.exec(text || '') || [])[1] || '';

function xbox({ system, drives = [] }) {
  const found = new Map();
  for (const a of system.packages || []) {
    if (!a.family || !a.location || /^Microsoft\.(Minecraft|GamingApp|Xbox)/i.test(a.name)) continue;
    const config = read(path.join(a.location, 'MicrosoftGame.config'));
    if (!config) continue;   // only packages built as games carry this file
    const entry = (system.startApps || []).find((s) => s.id.startsWith(`${a.family}!`));
    if (!entry || /^minecraft launcher$/i.test(entry.name)) continue;   // the launcher is listed below
    const dirs = [path.resolve(a.location)];
    // Games on another drive are also reachable through the XboxGames folder they were installed to.
    for (const d of drives) {
      const content = path.join(d, 'XboxGames', entry.name.replace(/[<>:"/\\|?*]/g, ''), 'Content');
      if (exists(content)) dirs.push(content);
    }
    const shown = xml(config, /DefaultDisplayName="([^"]+)"/);
    found.set(a.family, game('xbox', a.family, /^ms-resource:/i.test(shown) || !shown ? entry.name : shown, { dirs, launch: storeApp(entry.id) }));
  }
  return [...found.values()];
}

// --- Minecraft ---
// One entry for the launcher. Time counts while either edition is running, not the launcher itself.
function minecraft({ system, appData }) {
  const apps = system.startApps || [];
  const launcher = apps.find((a) => /^minecraft launcher$/i.test(a.name));
  const classic = (system.installed || []).find((p) => /^minecraft launcher$/i.test(p.name || ''));
  const exe = classic?.location ? path.join(classic.location, 'MinecraftLauncher.exe') : '';
  const opens = launcher ? storeApp(launcher.id) : exists(exe) ? { exe } : null;
  const bedrock = apps.find((a) => /^Microsoft\.MinecraftUWP_[^!]+!/i.test(a.id));
  const played = appData && exists(path.join(appData, '.minecraft', 'versions'));
  if (!opens && !bedrock && !played) return [];
  // The Store version of the launcher stays the Xbox entry it has always been.
  const [source, key] = launcher ? ['xbox', launcher.id.split('!')[0]] : ['minecraft', 'launcher'];
  return [game(source, key, opens ? 'Minecraft Launcher' : 'Minecraft', {
    folder: played ? path.join(appData, '.minecraft') : '', java: true, names: ['minecraft.windows.exe'], launch: opens || (bedrock ? storeApp(bedrock.id) : null),
  })];
}

const SOURCES = { steam, epic, gog, ubisoft, ea, battlenet, xbox, rockstar, riot, amazon, minecraft };
// Sources that rest on the Windows lookup; when that fails they are unknown, not uninstalled.
const NEEDS_SYSTEM = ['gog', 'ubisoft', 'ea', 'battlenet', 'xbox', 'rockstar', 'riot', 'amazon', 'minecraft'];

function scan(env) {
  const games = [], failed = [];
  for (const [source, find] of Object.entries(SOURCES)) {
    if (!env.system && NEEDS_SYSTEM.includes(source)) { failed.push(source); continue; }
    try { games.push(...find({ ...env, system: env.system || {} })); } catch { failed.push(source); }
  }
  return { games, failed };
}
module.exports = { scan, steam, steamHours, epic, epicCovers };
