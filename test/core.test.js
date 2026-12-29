const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { vdf } = require('../src/core/vdf');
const finders = require('../src/core/finders');
const { Library, total } = require('../src/core/library');
const { running, matcher, programsOf } = require('../src/core/running');
const { covers, steamCover } = require('../src/core/covers');
const { actions, folderSize, mayClose } = require('../src/core/actions');
const { choices } = require('../src/core/programs');
const { gameLogo, launcherLogo, programLogo } = require('../src/core/logos');
const { fake, put } = require('./fake');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'portal-games-'));

test('reads Valve files, whatever case their keys are', () => {
  const v = vdf('"LibraryFolders"\n{\n // note\n "0" { "Path" "C:\\\\Steam" }\n}');
  assert.equal(v.libraryfolders['0'].path, 'C:\\Steam');
});

test('finds games from every launcher', () => {
  const env = fake(temp());
  const { games, failed } = finders.scan(env);
  assert.deepEqual(failed, []);
  const by = Object.fromEntries(games.map((g) => [g.id, g]));
  for (const id of ['steam:10', 'steam:20', 'steam:30', 'epic:Quartz', 'gog:77', 'ubisoft:5', 'ea:{ea-game}', 'battlenet:Blizzard Game', 'rockstar:{rs}', 'riot:sample.live', 'amazon:amzn1.abc', 'xbox:Studio.Sky_abc', 'xbox:Microsoft.4297127D64EC6_abc']) assert.ok(by[id], id);
  assert.equal(games.length, 13, games.map((g) => g.id).join());
  assert.equal(by['steam:10'].launch.url, 'steam://rungameid/10');
  assert.match(by['epic:Quartz'].launch.url, /^com\.epicgames\.launcher:\/\/apps\/ns%3Aitem1%3AQuartz\?action=launch&silent=true$/);
  assert.match(by['gog:77'].launch.exe, /Old Keep\.exe$/);
  assert.equal(by['riot:sample.live'].launch.args[0], '--launch-product=sample');
});

test('sources that need Windows are unknown, not empty, when the lookup fails', () => {
  const env = { ...fake(temp()), system: null };
  const { games, failed } = finders.scan(env);
  assert.ok(failed.includes('gog') && failed.includes('minecraft'));
  assert.ok(games.every((g) => g.source === 'steam' || g.source === 'epic'));
});

test('reads Steam hours and Epic cover addresses', () => {
  const env = fake(temp());
  assert.deepEqual(finders.steamHours(env)['steam:10'], { ms: 90 * 60000, last: 1700000000000 });
  assert.equal(finders.epicCovers(env).item1, 'https://cdn1.epicgames.com/sample/tall.png');
});

test('counts playtime, skips sleep, and keeps uninstalled games', () => {
  const env = fake(temp());
  let now = new Date(2026, 5, 10, 12).getTime();
  const lib = new Library(temp(), () => now);
  lib.merge(finders.scan(env));
  lib.steamHours(finders.steamHours(env));
  const tick = (ids, after) => { now += after; lib.tick(new Set(ids)); };
  tick(['steam:10'], 0);
  tick(['steam:10'], 5000);
  tick(['steam:10'], 5000);
  tick(['steam:10'], 3 * 3600000);   // asleep
  tick(['steam:10'], 5000);
  assert.equal(lib.get('steam:10').ms, 15000);
  assert.equal(total(lib.get('steam:10')), 90 * 60000 + 15000);
  assert.equal(lib.stats().today, 15000);
  // Steam's own total is never added on top of what was counted here.
  lib.steamHours({ 'steam:10': { ms: 100 * 60000, last: 0 } });
  assert.equal(total(lib.get('steam:10')), 100 * 60000);
  lib.merge({ games: [], failed: ['gog'] });
  assert.equal(lib.get('steam:10').installed, false);
  assert.equal(lib.get('gog:77').installed, true);
  assert.equal(total(new Library(path.dirname(lib.file)).get('steam:10')), 100 * 60000);
});

test('added games, favourites and collections', () => {
  const lib = new Library(temp());
  const id = lib.addManual('C:\\Games\\Thing\\thing.exe', 'Thing');
  assert.equal(lib.addManual('c:\\games\\thing\\THING.exe', 'Again'), id);
  lib.addCollection('  Co-op ');
  lib.collect(id, 'Co-op', true);
  lib.favourite(id, true);
  assert.deepEqual(lib.view().games[0].collections, ['Co-op']);
  lib.removeCollection('Co-op');
  assert.deepEqual(lib.get(id).collections, []);
  lib.remove(id);
  assert.throws(() => lib.get(id));
  assert.throws(() => lib.get('__proto__'));
});

test('keeps a damaged library file instead of writing over it', () => {
  const dir = temp();
  put(path.join(dir, 'games.json'), '{broken');
  new Library(dir).save();
  assert.equal(fs.readFileSync(path.join(dir, 'games.json.damaged'), 'utf8'), '{broken');
});

test('matches running programs to games', () => {
  const match = matcher([
    { id: 'a', dirs: ['D:\\Games\\Alpha'] }, { id: 'b', dirs: ['D:\\Games\\Alpha\\Beta'] },
    { id: 'm', exes: ['C:\\Tools\\m.exe'] }, { id: 'wide', dirs: ['C:\\'] }, { id: 'pf', dirs: ['C:\\Program Files'] },
  ]);
  assert.equal(match.of('d:\\games\\alpha\\bin\\x.exe'), 'a');
  assert.equal(match.of('D:\\Games\\Alpha\\Beta\\x.exe'), 'b');
  assert.equal(match.of('D:\\Games\\AlphaTwo\\x.exe'), null);
  assert.equal(match.of('C:\\tools\\M.exe'), 'm');
  assert.equal(match.of('D:\\Games\\Alpha\\UnityCrashHandler64.exe'), null);
  assert.equal(match.of('C:\\Program Files\\Other\\o.exe'), null);
  assert.equal(match.of('C:\\Windows\\notepad.exe'), null);
});

test('tells Minecraft apart from other Java programs', async () => {
  const lines = { 1: 'javaw.exe -jar server-tool.jar', 2: 'javaw.exe net.minecraft.client.main.Main --accessToken x' };
  let list = [{ pid: 1, path: 'C:\\j\\javaw.exe' }];
  const look = running({ list: () => list, commandLines: async (ids) => Object.fromEntries(ids.map((i) => [i, lines[i]])) });
  const games = [{ id: 'minecraft:java', java: true }, { id: 'minecraft:bedrock', names: ['minecraft.windows.exe'] }];
  assert.deepEqual([...await look(games)], []);
  list = [...list, { pid: 2, path: 'C:\\j\\javaw.exe' }, { pid: 3, path: 'C:\\x\\Minecraft.Windows.exe' }];
  assert.deepEqual([...await look(games)].sort(), ['minecraft:bedrock', 'minecraft:java']);
});

test('finds Steam covers in old and new places', () => {
  const dir = temp(), cache = path.join(dir, 'appcache', 'librarycache');
  put(path.join(cache, '1_library_600x900.jpg'), 'a');
  put(path.join(cache, '2', 'library_600x900.jpg'), 'b');
  put(path.join(cache, '3', 'abc123', 'library_capsule.jpg'), 'c');
  for (const id of ['1', '2', '3']) assert.ok(steamCover(dir, id), id);
  assert.equal(steamCover(dir, '4'), '');
});

test('Epic covers come only from Epic, once, and only when allowed', async () => {
  const asked = [];
  let on = false;
  const art = covers({
    dir: temp(), steamDir: () => '', allowed: () => on,
    epicUrls: () => ({ good: 'https://cdn1.epicgames.com/a.png', bad: 'https://epicgames.com.evil.test/a.png' }),
    fetch: async (url) => { asked.push(url); return new Response('png', { headers: { 'content-type': 'image/png' } }); },
  });
  const games = [{ id: 'epic:g', source: 'epic', catalogId: 'good' }, { id: 'epic:b', source: 'epic', catalogId: 'bad' }];
  assert.equal(await art.fetchEpic(games), 0);
  on = true;
  assert.equal(await art.fetchEpic(games), 1);
  assert.equal(await art.fetchEpic(games), 0);
  assert.equal(asked.length, 1);
  assert.ok(art.file(games[0]));
  assert.throws(() => art.choose(games[0], 'x.png'), /launcher/);
});

// A small app cache in Steam's binary layout, in the version with and without a table of key names.
function appinfo(table, apps) {
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const text = (s) => Buffer.from(`${s}\0`);
  const keys = ['appinfo', 'appid', 'common', 'name'];
  const key = (k) => (table ? u32(keys.indexOf(k)) : text(k));
  const map = (k, ...items) => Buffer.concat([Buffer.from([0]), key(k), ...items, Buffer.from([8])]);
  const records = Buffer.concat([...apps.map(([id, name]) => {
    const kv = Buffer.concat([map('appinfo', Buffer.from([2]), key('appid'), u32(id), map('common', Buffer.from([1]), key('name'), text(name))), Buffer.from([8])]);
    return Buffer.concat([u32(id), u32(60 + kv.length), Buffer.alloc(60), kv]);
  }), u32(0)]);
  const head = [u32(table ? 0x07564429 : 0x07564428), u32(1)];
  if (!table) return Buffer.concat([...head, records]);
  const at = Buffer.alloc(8);
  at.writeBigUInt64LE(BigInt(16 + records.length));
  return Buffer.concat([...head, at, records, u32(keys.length), ...keys.map(text)]);
}

test('gets the proper name when Steam wrote a stand-in', () => {
  const env = fake(temp());
  const apps = path.join(env.steamDir, 'steamapps');
  const manifest = (id, name, folder) => put(path.join(apps, `appmanifest_${id}.acf`), `"AppState" { "appid" "${id}" ${name === null ? '' : `"name" "${name}"`} "installdir" "${folder}" "StateFlags" "4" }`);
  manifest(100, 'appid_100', 'CacheFolder');
  manifest(200, 'appid_200', 'ListedFolder');
  manifest(300, null, 'Folder Name');
  env.system.installed.push({ key: 'Steam App 200', name: 'Listed Name' });
  const names = () => Object.fromEntries(finders.steam(env).map((g) => [g.id, g.name]));
  for (const table of [false, true]) {
    put(path.join(env.steamDir, 'appcache', 'appinfo.vdf'), appinfo(table, [[5, 'Other'], [100, 'Cache Name']]));
    const found = names();
    assert.equal(found['steam:100'], 'Cache Name');
    assert.equal(found['steam:200'], 'Listed Name');
    assert.equal(found['steam:300'], 'Folder Name');
  }
  // A damaged cache falls back instead of failing.
  put(path.join(env.steamDir, 'appcache', 'appinfo.vdf'), appinfo(true, [[100, 'Cache Name']]).subarray(0, 30));
  assert.equal(names()['steam:100'], 'CacheFolder');
});

test('Minecraft is only the launcher, which counts time from both editions', () => {
  const env = fake(temp());
  const lib = new Library(temp());
  const old = (id, ms, extra) => ({ id, source: id.split(':')[0], name: id, added: 5, ms, collections: [], ...extra });
  const id = 'xbox:Microsoft.4297127D64EC6_abc';
  lib.data.games = { [id]: old(id, 60), 'minecraft:java': old('minecraft:java', 1000, { favourite: true }), 'minecraft:bedrock': old('minecraft:bedrock', 500, { lastPlayed: 9 }) };
  lib.data.days = { '2026-01-01': { 'minecraft:java': 1000, 'minecraft:bedrock': 500 } };
  lib.merge(finders.scan(env));
  const mine = Object.values(lib.data.games).filter((g) => /minecraft/i.test(g.name));
  assert.deepEqual(mine.map((g) => [g.id, g.name]), [[id, 'Minecraft Launcher']]);
  assert.equal(mine[0].ms, 1560);
  assert.equal(mine[0].lastPlayed, 9);
  assert.ok(mine[0].favourite);
  assert.deepEqual(lib.data.days['2026-01-01'], { [id]: 1500 });
  const match = matcher([mine[0]]);
  assert.equal(match.of('C:\\x\\Minecraft.Windows.exe'), id);
  assert.equal(match.java, id);
  // Without the Store launcher there is still only one entry.
  env.system.startApps = env.system.startApps.filter((a) => a.name !== 'Minecraft Launcher');
  assert.deepEqual(finders.scan(env).games.filter((g) => g.java).map((g) => g.id), ['minecraft:launcher']);
});

test('programs open with a game, and closed ones come back after it', async () => {
  const running = [{ pid: 1, path: 'C:\\Apps\\Music.exe' }];
  const log = [];
  const step = actions({
    list: () => running,
    open: async (exe) => { log.push(`open ${exe}`); running.push({ pid: 9, path: exe }); },
    close: async (pid) => { log.push(`close ${pid}`); running.splice(running.findIndex((p) => p.pid === pid), 1); },
  });
  const games = { g: { programs: { open: ['C:\\Apps\\Chat.exe'], close: ['c:\\apps\\music.exe', 'C:\\Windows\\explorer.exe', 'C:\\Apps\\NotRunning.exe'] } } };
  await step(new Set(['g']), games);
  assert.deepEqual(log, ['close 1', 'open C:\\Apps\\Chat.exe']);
  await step(new Set(), games);
  await step(new Set(['g']), games);   // a quick restart changes nothing
  assert.equal(log.length, 2);
  for (let i = 0; i < 3; i++) await step(new Set(), games);
  assert.deepEqual(log.slice(2), ['open c:\\apps\\music.exe']);
});

test('never closes Windows, launchers or anti-cheat', () => {
  for (const exe of ['C:\\Windows\\System32\\svchost.exe', 'D:\\Steam\\steam.exe', 'C:\\Program Files (x86)\\EasyAntiCheat\\x.exe', 'C:\\x\\EasyAntiCheat_EOS.exe', 'C:\\Program Files\\Riot Vanguard\\vgtray.exe']) assert.equal(mayClose(exe), false, exe);
  assert.equal(mayClose('C:\\Users\\a\\AppData\\Local\\Discord\\app\\Discord.exe'), true);
  const lib = new Library(temp());
  const id = lib.addManual('C:\\G\\g.exe', 'G');
  assert.throws(() => lib.addProgram(id, 'close', 'D:\\Steam\\steam.exe'));
  lib.addProgram(id, 'open', 'C:\\a.exe');
  lib.addProgram(id, 'close', 'C:\\A.exe');
  assert.deepEqual(lib.game(id).programs, { open: [], close: ['C:\\A.exe'] });
});

test('keeps the longest session and says when a break is due', () => {
  let now = new Date(2026, 5, 10, 12).getTime();
  const lib = new Library(temp(), () => now);
  const id = lib.addManual('C:\\G\\g.exe', 'G');
  lib.settings({ breakMinutes: 30, shortcut: 'Control+Alt+Delete' });
  assert.equal(lib.data.settings.shortcut, '');
  const play = (minutes) => { let due = 0; for (let i = 0; i <= minutes * 12; i++) { now += 5000; due += lib.tick(new Set([id])).length; } return due; };
  assert.equal(play(65), 2);
  lib.tick(new Set());
  assert.equal(play(10), 0);
  assert.ok(lib.game(id).longest >= 65 * 60000 && lib.game(id).longest < 66 * 60000);
  assert.ok(lib.game(id).days.at(-1).ms >= 75 * 60000);
});

test('knows install sizes and measures a folder', async () => {
  const env = fake(temp());
  put(path.join(env.steamDir, 'steamapps', 'appmanifest_10.acf'), '"AppState" { "appid" "10" "name" "Neon Drift" "installdir" "Neon Drift" "StateFlags" "4" "SizeOnDisk" "5000" }');
  assert.equal(finders.steam(env).find((g) => g.id === 'steam:10').size, 5000);
  const dir = temp();
  put(path.join(dir, 'a', 'b.bin'), '12345');
  put(path.join(dir, 'c.bin'), '123');
  assert.equal(await folderSize(dir), 8);
});

test('lists programs to open or close', () => {
  const root = temp();
  const exe = (...p) => put(path.join(root, ...p));
  const updater = exe('Discord', 'Update.exe'), chat = exe('Discord', 'app-1.0.9', 'Chat.exe');
  exe('Discord', 'app-1.0.2', 'Chat.exe');
  const links = [
    { name: 'Discord', lnk: 'd.lnk', target: updater, args: '--processStart Chat.exe' },
    { name: 'Editor', lnk: 'e.lnk', target: exe('e', 'editor.exe'), args: '' },
    { name: 'Uninstall Editor', lnk: 'u.lnk', target: exe('e', 'unins000.exe'), args: '' },
    { name: 'Notes', lnk: 'n.lnk', target: exe('n', 'notes.txt'), args: '' },
  ];
  const startApps = [{ name: 'Store Music', id: 'Maker.Music_abcdefgh12345!App' }, { name: 'Editor', id: 'C:\\e\\editor.exe' }];
  const running = [{ pid: 1, path: 'C:\\Tools\\recorder.exe' }, { pid: 2, path: 'C:\\Windows\\explorer.exe' }, { pid: 3, path: 'D:\\Steam\\steam.exe' }];
  const open = choices('open', { links, startApps, running });
  assert.deepEqual(open.map((c) => c.name), ['Discord', 'Editor', 'Store Music']);
  assert.equal(open[0].value, 'd.lnk');
  assert.equal(open[2].value, 'shell:AppsFolder\\Maker.Music_abcdefgh12345!App');
  const close = choices('close', { links, startApps, running });
  assert.deepEqual(close.map((c) => c.name), ['recorder', 'Discord', 'Editor']);
  assert.equal(close[1].value, chat);
  const lib = new Library(temp());
  const id = lib.addManual('C:\\G\\g.exe', 'G');
  lib.addProgram(id, 'open', open[2].value, 'Store Music');
  assert.equal(lib.game(id).names[open[2].value], 'Store Music');
  assert.throws(() => lib.addProgram(id, 'close', open[2].value));
});

test('finds everything to stop for one game, and nothing else', async () => {
  const games = [{ id: 'a', dirs: ['D:\\Games\\Alpha'] }, { id: 'm', java: true }];
  const list = () => [
    { pid: 1, path: 'D:\\Games\\Alpha\\a.exe' }, { pid: 2, path: 'D:\\Games\\Alpha\\CrashReporter.exe' },
    { pid: 3, path: 'D:\\Games\\Alpha\\EasyAntiCheat\\eac.exe' }, { pid: 4, path: 'C:\\Windows\\explorer.exe' },
    { pid: 5, path: 'C:\\j\\javaw.exe' }, { pid: 6, path: 'C:\\j\\javaw.exe' },
  ];
  const lines = async () => ({ 5: 'javaw net.minecraft.client.main.Main', 6: 'javaw -jar tool.jar' });
  assert.deepEqual(await programsOf('a', games, list, lines), [1, 2]);
  assert.deepEqual(await programsOf('m', games, list, lines), [5]);
});

test('finds the small icon of games, launchers and Store apps', () => {
  const root = temp();
  const steamDir = path.join(root, 'Steam');
  const own = put(path.join(steamDir, 'appcache', 'librarycache', '10', `${'ab'.repeat(20)}.jpg`));
  assert.equal(gameLogo({ id: 'steam:10', source: 'steam', dirs: [] }, { steamDir }), own);
  const store = path.join(root, 'App');
  put(path.join(store, 'AppxManifest.xml'), '<Package><VisualElements Square44x44Logo="Assets\\Logo.png"/></Package>');
  put(path.join(store, 'Assets', 'Logo.scale-100.png'));
  put(path.join(store, 'Assets', 'Logo.targetsize-48.png'));
  put(path.join(store, 'Assets', 'Logo.targetsize-48_contrast-black.png'));
  const system = { packages: [{ family: 'A_abc', location: store }], installed: [] };
  const best = path.join(store, 'Assets', 'Logo.targetsize-48.png');
  assert.equal(gameLogo({ id: 'x', source: 'xbox', launch: { appsFolder: 'A_abc!App' } }, { system }), best);
  assert.equal(programLogo('shell:AppsFolder\\A_abc!App', { system }), best);
  const exe = put(path.join(root, 'G', 'g.exe'));
  assert.equal(gameLogo({ id: 'manual:1', source: 'manual', launch: { exe } }, {}), exe);
  assert.equal(launcherLogo('epic', { system }), '');
});
