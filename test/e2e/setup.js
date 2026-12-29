// Writes the made-up launchers, plus plain generated patterns as covers, and prints where they are.
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { fake, put } = require('../fake');

function png(width, height, seed) {
  const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc(body), body.length + 4); return out; };
  const rows = Buffer.alloc((width * 3 + 1) * height);
  const tint = [[60, 110, 190], [170, 70, 90], [60, 150, 120], [180, 130, 50], [120, 80, 170]][seed % 5];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const ring = Math.hypot(x - width * (0.2 + 0.15 * (seed % 4)), y - height * 0.35);
    const light = (0.25 + 0.75 * (1 - y / height)) * (Math.floor(ring / 26) % 2 ? 1 : 0.62);
    for (let c = 0; c < 3; c++) rows[y * (width * 3 + 1) + 1 + x * 3 + c] = Math.round(tint[c] * light);
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-games-'));
const env = fake(path.join(root, 'fake'));
[10, 20].forEach((id, i) => put(path.join(env.steamDir, 'appcache', 'librarycache', String(id), 'library_600x900.jpg'), png(300, 450, i)));
// Steam's small icons, named by a long code as Steam does.
[10, 20].forEach((id, i) => put(path.join(env.steamDir, 'appcache', 'librarycache', String(id), `${'a'.repeat(40)}.jpg`), png(32, 32, i)));
// Only Windows can be asked what is running; elsewhere the answer is made up too.
if (process.platform !== 'win32') env.processes = [{ pid: 5, path: path.join(env.steamDir, 'steamapps', 'common', 'Neon Drift', 'game.exe') }];
// Start menu shortcuts for the program list.
env.shortcuts = ['Discord', 'Music Player', 'OBS Studio', 'Uninstall Thing', 'Web Browser', 'Voice Chat'].map((name) => ({ name, lnk: `${name}.lnk`, target: put(path.join(root, 'apps', `${name}.exe`)), args: '' }));
const file = path.join(root, 'fake.json');
fs.writeFileSync(file, JSON.stringify(env));
fs.writeFileSync(path.join(root, 'picture.png'), png(300, 450, 2));
// Days already played, so the charts have something to show.
const data = path.join(root, 'data');
const day = (n) => { const d = new Date(Date.now() - n * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const days = {};
for (let n = 1; n < 50; n++) days[day(n)] = { 'steam:10': ((n * 37) % 100) * 60000, 'epic:Quartz': ((n * 53) % 70) * 60000 };
const epic = { added: 1, ms: 26 * 3600000, lastPlayed: Date.now() - 86400000, collections: [] };
const gone = { id: 'steam:99', source: 'steam', name: 'Last Lighthouse', dirs: [], exes: [], added: 1, ms: 12 * 3600000, lastPlayed: Date.now() - 9e8, collections: [] };
put(path.join(data, 'games.json'), JSON.stringify({ games: { 'epic:Quartz': { id: 'epic:Quartz', source: 'epic', ...epic }, 'steam:99': gone }, days, collections: ['Co-op'] }));
console.log(`PORTAL_GAMES_DATA=${data}`);
console.log(`PORTAL_GAMES_FAKE=${file}`);
