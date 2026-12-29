// Drives the real app over made-up launchers and saves a picture of each screen.
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { spawn } = require('child_process');

const out = path.resolve(process.env.SHOTS || 'shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 20000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if (await fn()) return;
  throw new Error(`Timed out waiting for ${what}`);
};

module.exports = async ({ app, win, library, api, fakeUpdates }) => {
  const run = (js) => win.webContents.executeJavaScript(js);
  const shot = async (name) => { await sleep(700); fs.writeFileSync(path.join(out, `${name}.png`), (await win.webContents.capturePage()).toPNG()); };
  const click = (selector) => run(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const press = (text) => run(`[...document.querySelectorAll('button')].find((b) => b.textContent === ${JSON.stringify(text)}).click()`);
  const errors = [];
  // A game without a cover is expected to answer "not found".
  win.webContents.on('console-message', (e) => { if (e.level === 'error' && !/Failed to load resource/.test(e.message)) errors.push(e.message); });
  try {
    fs.mkdirSync(out, { recursive: true });
    win.show();
    await until('library', () => run('document.querySelectorAll(".tiles .tile").length > 10'));
    await until('covers', () => run('[...document.querySelectorAll(".tile img")].some((i) => i.naturalWidth > 0)'));

    // A made-up game is started outside the app and must be noticed.
    let game, child;
    if (process.platform === 'win32') {
      const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'portal-real-')));   // the long name, as Windows reports it
      const exe = path.join(dir, 'Real Game.exe');
      fs.copyFileSync(path.join(process.env.SystemRoot, 'System32', 'PING.EXE'), exe);
      game = library.addManual(exe, 'Real Game');
      child = spawn(exe, ['-n', '600', '127.0.0.1'], { stdio: 'ignore' });
      const { commandLines, system } = require('../../src/core/system');
      assert.match((await commandLines([process.pid]))[process.pid], /electron/i, 'command lines cannot be read');
      const found = await system();
      assert.ok(found && found.installed.length > 0, 'Windows lookup failed');
    } else game = 'steam:10';
    await until('playtime', () => library.playing.has(game) && library.get(game).ms > 0, 40000);
    await until('playing tag', () => run('!!document.querySelector(".tile.playing")'));
    await shot('01-library');
    assert.ok(await run('[...document.querySelectorAll(".game")].every((g) => g.querySelector("button.play"))'), 'a game has no play button');
    // The library uses the width of the window.
    assert.ok(await run('document.querySelector("#main").clientWidth - document.querySelector(".tools").offsetWidth < 90'), 'space is wasted');
    // STOP asks twice, then really ends the game.
    const stopButton = 'document.querySelector(".tiles .tile.playing").parentElement.querySelector("button.danger")';
    await run(`${stopButton}.click()`);
    assert.ok(library.playing.has(game), 'one press must not stop a game');
    await run(`${stopButton}.click()`);
    await until('game stopped', () => !library.playing.has(game), 30000);
    if (child) await until('process ended', () => child.exitCode !== null || child.signalCode !== null);
    await until('play button back', () => run('!document.querySelector(".tile.playing")'));

    // A press anywhere on ADD must reach ADD, not something invisible lying over it.
    assert.ok(await run(`(() => { const b = [...document.querySelectorAll('.tools button')].find((x) => x.textContent === 'Add'); const r = b.getBoundingClientRect();
      return [0.05, 0.3, 0.5, 0.95].every((x) => b.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height / 2))); })()`), 'something covers ADD');

    await click('.tools .toggle-switch input');
    await until('groups', () => run('[...document.querySelectorAll("#results h2")].some((h) => h.textContent.startsWith("Steam"))'));
    await shot('02-launchers');
    await run('document.querySelector("#main").scrollTop = 99999');
    await shot('03-launchers-end');
    await run('document.querySelector("#main").scrollTop = 0');
    await click('.tools .toggle-switch input');
    await api.settings({ view: 'list' });
    await until('list', () => run('!!document.querySelector("button.line")'));
    await until('icons', () => run('[...document.querySelectorAll("button.line .logo img")].some((i) => i.naturalWidth > 0)'));
    assert.ok(await run('[...document.querySelectorAll("button.line")].every((r) => r.querySelector(".logo, svg"))'), 'a row has no icon');
    await shot('04-list');
    await api.settings({ view: 'grid' });

    api.favourite('steam:20', true);
    api.collect('steam:20', 'Co-op', true);
    await until('grid', () => run('!!document.querySelector(".tiles .ic-star")'));
    await run('[...document.querySelectorAll(".tiles .tile")].find((t) => t.title === "Hollow Signal").click()');
    await shot('05-game');
    await press('Back');
    const added = library.addManual(path.join(os.tmpdir(), 'My Game.exe'), 'My Game');
    const target = library.get(added);
    fs.writeFileSync(target.launch.exe, 'x');
    library.save();
    await api.scan();
    await until('added game', () => run('[...document.querySelectorAll(".tile")].some((t) => t.title === "My Game")'));
    await run('[...document.querySelectorAll(".tiles .tile")].find((t) => t.title === "My Game").click()');
    await shot('06-added-game');
    await press('Back');

    await run('{ const s = document.querySelector("#search"); s.value = "neon"; s.dispatchEvent(new Event("input")) }');
    await until('search', () => run('document.querySelectorAll("#results .tile").length === 1'));
    await run('{ const s = document.querySelector("#search"); s.value = ""; s.dispatchEvent(new Event("input")) }');

    // A game's page, with programs listed.
    library.addProgram('steam:10', 'open', 'C:\\Apps\\Discord.exe');
    library.addProgram('steam:10', 'close', 'C:\\Apps\\Music Player.exe');
    await run('[...document.querySelectorAll(".tiles .tile")].find((t) => t.title === "Neon Drift").click()');
    await until('game page', () => run('document.querySelectorAll("#main .chart").length === 2 && document.querySelector("#main").textContent.includes("Music Player")'));
    await shot('12-game-page');
    // Programs are picked from a list that can be searched.
    await press('Add program');
    await until('program list', () => run('document.querySelectorAll("button.app").length >= 5'));
    assert.ok(!(await run('[...document.querySelectorAll("button.app")].some((b) => /uninstall/i.test(b.title))')), 'uninstallers are listed');
    await shot('15-programs');
    await run('{ const s = document.querySelector("#app-search"); s.value = "obs"; s.dispatchEvent(new Event("input")) }');
    assert.equal(await run('[...document.querySelectorAll("button.app")].filter((b) => !b.hidden).length'), 1);
    await run('[...document.querySelectorAll("button.app")].find((b) => !b.hidden).click()');
    await until('program added', () => library.game('steam:10').programs.open.some((p) => /OBS Studio/.test(p)));
    await press('Done');
    if (process.platform === 'win32') {
      // Windows' own Start menu can really be read.
      const { shortcuts, choices } = require('../../src/core/programs');
      const links = shortcuts([path.join(process.env.ProgramData, 'Microsoft', 'Windows', 'Start Menu', 'Programs')], (f) => require('electron').shell.readShortcutLink(f));
      assert.ok(choices('open', { links }).length > 0, 'no programs found in the Start menu');
    }
    await press('Back');
    await click('.tools button[title="Pick for me"]');
    await until('pick', () => run('!!document.querySelector(".pick .title")'));
    await shot('13-pick');
    await press('Close');
    await click('.tools button[title="Full screen"]');
    await until('full screen', () => run('document.body.classList.contains("big") && !!document.querySelector(".tiles.huge .tile")'));
    await sleep(1500);
    await shot('14-full-screen');
    await press('Exit');
    await until('normal', () => run('!document.body.classList.contains("big")'));

    await click('#nav button[title="Stats"]');
    await until('stats', () => run('!!document.querySelector(".chart")'));
    await shot('07-stats');
    await click('#nav button[title="Settings"]');
    await until('settings', () => run('!!document.querySelector(".settings")'));
    await shot('08-settings');
    // An update is shown as it arrives, without leaving the page.
    const shows = (text) => run(`document.querySelector('#main').textContent.includes(${JSON.stringify(text)})`);
    fakeUpdates.emit('update-available', { version: '9.9.9' });
    await until('downloading', () => shows('Downloading 9.9.9'), 5000);
    fakeUpdates.emit('update-downloaded', { version: '9.9.9' });
    await until('install button', () => shows('Restart and update'), 5000);
    await click('#nav button[title="Library"]');
    win.setSize(1920, 1050);
    await shot('10-wide');
    await click('#nav button[title="Stats"]');
    await shot('11-wide-stats');
    await click('#nav button[title="Library"]');
    win.setSize(560, 720);
    await shot('09-narrow');
    assert.deepStrictEqual(errors, []);
    console.log('app check passed');
    app.exit(0);
  } catch (err) {
    console.error(err, errors);
    await shot('failed').catch(() => {});
    app.exit(1);
  }
};
