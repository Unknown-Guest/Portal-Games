const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const electron = require('electron');
const { pathToFileURL } = require('url');
const { Library } = require('./core/library');
const finders = require('./core/finders');
const { system, commandLines } = require('./core/system');
const { running } = require('./core/running');
const { covers } = require('./core/covers');
const { updater } = require('./core/updater');

const { app, BrowserWindow, ipcMain, Menu, Tray, dialog, shell, protocol, net } = electron;
const hidden = process.argv.includes('--hidden');
const loginItem = { args: ['--hidden'] };
const page = (name) => path.join(__dirname, 'ui', name);
let win, tray, quitting = false;
const show = () => { if (!win || win.isDestroyed()) return; win.show(); win.restore(); win.focus(); };

protocol.registerSchemesAsPrivileged([{ scheme: 'cover', privileges: { standard: true, secure: true } }]);

// Used by the build to prove an installed copy can reach Windows, then closes.
if (process.argv.includes('--self-check')) {
  app.whenReady().then(async () => {
    try {
      const found = require('./core/processes').processes()();
      app.exit(found.length && (await system()) ? 0 : 3);
    } catch { app.exit(2); }
  });
} else if (!app.requestSingleInstanceLock() || process.argv.includes('--quit')) app.quit();
else {
  // `--quit` closes the running copy properly, which also installs a downloaded update.
  app.on('second-instance', (_e, argv) => (argv.includes('--quit') ? app.quit() : show()));
  app.whenReady().then(start);
  app.on('window-all-closed', () => app.quit());
}

async function start() {
  app.setAppUserModelId('app.portal.games');
  const dataDir = process.env.PORTAL_GAMES_DATA || app.getPath('userData');
  // The automated check points the app at made-up launcher folders.
  const test = !app.isPackaged && process.env.PORTAL_GAMES_FAKE ? JSON.parse(fs.readFileSync(process.env.PORTAL_GAMES_FAKE, 'utf8')) : null;
  const library = new Library(dataDir);
  let env = { steamDir: '', programData: '', appData: '', drives: [], system: null };

  const art = covers({
    dir: dataDir, steamDir: () => env.steamDir, epicUrls: () => finders.epicCovers(env),
    fetch: (url, options) => net.fetch(url, options), allowed: () => library.data.settings.epicCovers,
  });
  // The automated check plays the part of the update server.
  const fakeUpdates = test ? Object.assign(new (require('events'))(), { checkForUpdates: async () => {} }) : null;
  const updates = updater({ app, autoUpdater: app.isPackaged ? require('electron-updater').autoUpdater : fakeUpdates, onChange: () => push() });
  const push = () => { if (win && !win.isDestroyed()) win.webContents.send('change'); };

  let scanning = null, version = 1;
  const scan = () => scanning ||= (async () => {
    push();
    const sys = test ? test.system : await system();
    const drives = process.platform === 'win32' ? 'CDEFGHIJ'.split('').map((d) => `${d}:\\`).filter((d) => fs.existsSync(d)) : [];
    env = test || {
      steamDir: sys?.steam ? path.resolve(sys.steam) : path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam'),
      programData: process.env.ProgramData, appData: app.getPath('appData'), drives, system: sys,
    };
    library.merge(finders.scan(env));
    try { library.steamHours(finders.steamHours(env)); } catch {}
    version++;
    art.fetchEpic(Object.values(library.data.games)).then((got) => { if (got) { version++; push(); } });
  })().finally(() => { scanning = null; push(); });

  // --- playtime ---
  const list = test?.processes ? () => test.processes : process.platform === 'win32' ? require('./core/processes').processes() : () => [];
  const look = running({ list, commandLines });
  let looking = false, saved = Date.now(), shown = '';
  const watch = async () => {
    if (looking) return;
    looking = true;
    try {
      const ids = await look(Object.values(library.data.games).filter((g) => g.installed !== false));
      library.tick(ids);
      const now = [...ids].sort().join();
      if (now !== shown || Date.now() - saved > 30000) {
        const stopped = shown.split(',').some((id) => id && !ids.has(id));
        shown = now;
        saved = Date.now();
        // Steam writes its own total when a game closes.
        if (stopped) try { library.steamHours(finders.steamHours(env)); } catch {}
        library.save();
      }
      if (ids.size || now !== shown) push();
      tray.setToolTip(ids.size ? `Portal Games \u2013 ${[...ids].map((i) => library.data.games[i]?.name).join(', ')}`.slice(0, 120) : 'Portal Games');
    } catch (e) { console.error(e); } finally { looking = false; }
  };
  let wasPlaying = false;

  // --- launching ---
  const run = (file, args = []) => new Promise((resolve, reject) => {
    const child = spawn(file, args, { cwd: path.dirname(file), detached: true, stdio: 'ignore' });
    child.once('spawn', () => { child.unref(); resolve(); });
    // A game that wants administrator rights has to be opened by Windows itself.
    child.once('error', async () => { const problem = await shell.openPath(file); if (problem) reject(new Error('Could not start it')); else resolve(); });
  });
  const play = async (id) => {
    const g = library.get(id);
    if (g.installed === false || !g.launch) throw new Error('Not installed');
    if (g.launch.url) await shell.openExternal(g.launch.url);
    else if (g.launch.appsFolder) await run(path.join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe'), [`shell:AppsFolder\\${g.launch.appsFolder}`]);
    else await run(g.launch.exe, g.launch.args);
  };

  protocol.handle('cover', async (request) => {
    const id = decodeURIComponent(new URL(request.url).pathname.slice(1));
    const g = Object.hasOwn(library.data.games, id) && library.data.games[id];
    const file = g && art.file(g);
    if (!file) return new Response('', { status: 404 });
    return net.fetch(pathToFileURL(file).href);
  });

  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1120, height: 780, minWidth: 560, minHeight: 480, show: false, backgroundColor: '#000000', icon: page('icon.png'),
    ...(process.platform === 'win32' ? { titleBarStyle: 'hidden', titleBarOverlay: { color: '#000000', symbolColor: '#ffffff', height: 30 } } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  // Closing can keep the app in the tray, so playtime is still counted.
  win.on('close', (e) => { if (!quitting && library.data.settings.closeToTray) { e.preventDefault(); win.hide(); } });
  win.once('ready-to-show', () => { if (!hidden) win.show(); });

  tray = new Tray(page('icon.png'));
  const trayMenu = () => {
    const recent = library.view().games.filter((g) => g.canPlay && !g.hidden && g.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 5);
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open', click: show }, { type: 'separator' },
      ...recent.map((g) => ({ label: g.name, click: () => play(g.id).catch(() => {}) })),
      ...(recent.length ? [{ type: 'separator' }] : []),
      { label: 'Quit', click: () => app.quit() },
    ]));
  };
  tray.on('click', show);

  const api = {
    state: () => ({ ...library.view(), update: updates.get(), scanning: !!scanning, version, titlebar: process.platform === 'win32' }),
    stats: () => library.stats(),
    info: () => ({ ...updates.get(), startup: app.getLoginItemSettings(loginItem).openAtLogin }),
    scan: () => scan(),
    play,
    add: async () => {
      const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Games and programs', extensions: ['exe', 'lnk'] }] });
      let file = r.filePaths[0];
      if (!file) return null;
      const name = path.basename(file, path.extname(file));
      if (/\.lnk$/i.test(file)) file = shell.readShortcutLink(file).target;
      if (!/\.exe$/i.test(file) || !fs.existsSync(file)) throw new Error('Choose a program (.exe)');
      const id = library.addManual(file, name);
      push();
      return id;
    },
    picture: async (id) => {
      const g = library.get(id);
      const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }] });
      if (!r.filePaths[0]) return;
      art.choose(g, r.filePaths[0]);
      library.save(); version++; push();
    },
    removePicture: (id) => { art.drop(library.get(id)); library.save(); version++; push(); },
    rename: (id, name) => { const g = library.get(id); if (g.source !== 'manual') throw new Error('Only added games'); g.name = String(name).trim().slice(0, 80) || g.name; library.save(); push(); },
    remove: (id) => { art.drop(library.get(id)); library.remove(id); push(); },
    favourite: (id, on) => { library.favourite(id, on); push(); },
    hide: (id, on) => { library.hide(id, on); push(); },
    addCollection: (name) => { library.addCollection(name); push(); },
    removeCollection: (name) => { library.removeCollection(name); push(); },
    collect: (id, name, on) => { library.collect(id, name, on); push(); },
    settings: (input) => {
      library.settings(input);
      if (input.epicCovers) art.fetchEpic(Object.values(library.data.games)).then((got) => { if (got) { version++; push(); } });
      push();
    },
    startup: (on) => { app.setLoginItemSettings({ ...loginItem, openAtLogin: !!on }); push(); },
    checkUpdates: () => updates.check(),
    install: () => { quitting = true; require('electron-updater').autoUpdater.quitAndInstall(true, true); },
  };
  ipcMain.handle('api', async (e, name, args) => {
    if (!win || e.sender !== win.webContents) return { error: 'Not allowed' };
    if (!Object.hasOwn(api, name)) return { error: 'Unknown' };
    try { return { value: await api[name](...args) }; } catch (err) { return { error: err.message }; } finally { if (['play', 'add', 'remove', 'hide'].includes(name)) trayMenu(); }
  });

  app.on('before-quit', () => { quitting = true; library.save(); });
  await win.loadFile(page('index.html'));
  trayMenu();
  await scan();
  trayMenu();
  setInterval(async () => { await watch(); const is = library.playing.size > 0; if (wasPlaying && !is) { trayMenu(); push(); } wasPlaying = is; }, test ? 500 : 5000);
  // New installs show up without pressing anything.
  setInterval(scan, 15 * 60000);
  if (!app.isPackaged && process.env.PORTAL_GAMES_TEST) require(path.resolve(process.env.PORTAL_GAMES_TEST))({ app, win, library, api, test, scan, fakeUpdates });
}
