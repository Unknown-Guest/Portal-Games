const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { vdf } = require('../src/core/vdf');
const finders = require('../src/core/finders');
const { Library, total } = require('../src/core/library');
const { running, matcher } = require('../src/core/running');
const { covers, steamCover } = require('../src/core/covers');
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
  for (const id of ['steam:10', 'steam:20', 'steam:30', 'epic:Quartz', 'gog:77', 'ubisoft:5', 'ea:{ea-game}', 'battlenet:Blizzard Game', 'rockstar:{rs}', 'riot:sample.live', 'amazon:amzn1.abc', 'xbox:Studio.Sky_abc', 'minecraft:java', 'minecraft:bedrock']) assert.ok(by[id], id);
  assert.equal(games.length, 14, games.map((g) => g.id).join());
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
