// Cover pictures, all taken from or saved on this PC. None are part of the app.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { list, exists } = require('./files');

const STEAM_NAMES = ['library_600x900_2x.jpg', 'library_600x900.jpg', 'library_capsule_2x.jpg', 'library_capsule.jpg'];
const EPIC_HOSTS = /(^|\.)(epicgames\.com|unrealengine\.com)$/i;
const PICTURES = /\.(png|jpe?g|webp|gif)$/i;

// Steam has moved these about over the years: flat files, a folder per game, and folders inside that.
function steamCover(steamDir, appid) {
  const cache = path.join(steamDir || '', 'appcache', 'librarycache');
  const dir = path.join(cache, appid);
  const dirs = [dir, ...list(dir).filter((e) => e.isDirectory()).map((e) => path.join(dir, e.name))];
  for (const name of STEAM_NAMES) for (const d of dirs) if (exists(path.join(d, name))) return path.join(d, name);
  return STEAM_NAMES.map((n) => path.join(cache, `${appid}_${n}`)).find(exists) || '';
}

function covers({ dir, steamDir, epicUrls, fetch, allowed }) {
  const store = path.join(dir, 'covers');
  const nameFor = (id) => crypto.createHash('sha1').update(id).digest('hex');
  const epicFile = (id) => path.join(store, `${nameFor(id)}.epic`);
  const failed = new Set();

  return {
    file(g) {
      if (g.source === 'steam') return steamCover(steamDir(), g.id.slice(6));
      if (g.source === 'epic') return exists(epicFile(g.id)) ? epicFile(g.id) : '';
      return g.picture && exists(path.join(store, g.picture)) ? path.join(store, g.picture) : '';
    },

    // Each Epic cover is fetched once, then read from this PC.
    async fetchEpic(games) {
      if (!allowed()) return 0;
      const urls = epicUrls();
      let got = 0;
      for (const g of games) {
        if (g.source !== 'epic' || exists(epicFile(g.id)) || failed.has(g.id)) continue;
        try {
          const url = new URL(urls[g.catalogId]);
          if (url.protocol !== 'https:' || !EPIC_HOSTS.test(url.hostname)) continue;
          url.searchParams.set('w', '600');
          url.searchParams.set('h', '900');
          url.searchParams.set('resize', '1');
          const res = await fetch(url.href, { signal: AbortSignal.timeout(15000) });
          if (!res.ok || !/^image\//.test(res.headers.get('content-type') || '')) throw new Error('Not a picture');
          const bytes = Buffer.from(await res.arrayBuffer());
          if (bytes.length > 8 * 1024 * 1024) throw new Error('Too big');
          fs.mkdirSync(store, { recursive: true });
          fs.writeFileSync(epicFile(g.id), bytes);
          got++;
        } catch { failed.add(g.id); }
      }
      return got;
    },

    // A picture chosen by hand, for games that no store supplies one for.
    choose(g, from) {
      if (g.source === 'steam' || g.source === 'epic') throw new Error('This cover comes from the launcher');
      if (!PICTURES.test(from)) throw new Error('Choose a PNG, JPG, WEBP or GIF picture');
      if (fs.statSync(from).size > 10 * 1024 * 1024) throw new Error('That picture is over 10 MB');
      fs.mkdirSync(store, { recursive: true });
      const name = `${nameFor(g.id)}-${Date.now()}${path.extname(from).toLowerCase()}`;
      fs.copyFileSync(from, path.join(store, name));
      this.drop(g);
      g.picture = name;
    },

    drop(g) {
      if (g.picture) try { fs.unlinkSync(path.join(store, g.picture)); } catch {}
      delete g.picture;
    },
  };
}
module.exports = { covers, steamCover };
