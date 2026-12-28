// Steam's own cache of game details (appcache/appinfo.vdf), read only to get proper names.
// It is binary: a header, one record per app, and in newer versions a table of key names at the end.
const fs = require('fs');

const VERSIONS = { 0x07564427: { skip: 40 }, 0x07564428: { skip: 60 }, 0x07564429: { skip: 60, table: true } };

function cstring(buf, at) {
  const end = buf.indexOf(0, at);
  if (end < 0) throw new Error('Cut short');
  return [buf.toString('utf8', at, end), end + 1];
}

// Reads one block of keys and values, returning it and where it ended.
function block(buf, at, keys, depth = 0) {
  const out = {};
  while (at < buf.length) {
    const type = buf[at++];
    if (type === 8) return [out, at];
    let key, value;
    if (keys) { key = keys[buf.readUInt32LE(at)]; at += 4; } else [key, at] = cstring(buf, at);
    if (type === 0 && depth < 20) [value, at] = block(buf, at, keys, depth + 1);
    else if (type === 1) [value, at] = cstring(buf, at);
    else if (type === 2 || type === 3 || type === 4 || type === 6) at += 4;
    else if (type === 7 || type === 10) at += 8;
    else throw new Error('Unknown kind of value');
    out[String(key).toLowerCase()] = value;
  }
  throw new Error('Cut short');
}

// Names for the given app ids. Anything it cannot read is simply left out.
function appNames(file, ids) {
  const names = {}, wanted = new Set(ids.map(Number));
  try {
    const buf = fs.readFileSync(file);
    const version = VERSIONS[buf.readUInt32LE(0)];
    if (!version) return names;
    let at = 8, keys = null;
    if (version.table) {
      let t = Number(buf.readBigUInt64LE(at));
      at += 8;
      const count = buf.readUInt32LE(t);
      t += 4;
      keys = [];
      for (let i = 0; i < count; i++) { let key; [key, t] = cstring(buf, t); keys.push(key); }
    }
    while (wanted.size && at + 8 <= buf.length) {
      const id = buf.readUInt32LE(at), size = buf.readUInt32LE(at + 4);
      if (!id) break;
      if (wanted.delete(id)) {
        try {
          const [data] = block(buf.subarray(0, at + 8 + size), at + 8 + version.skip, keys);
          const name = data.appinfo?.common?.name;
          if (name) names[id] = name;
        } catch {}
      }
      at += 8 + size;
    }
  } catch {}
  return names;
}
module.exports = { appNames };
