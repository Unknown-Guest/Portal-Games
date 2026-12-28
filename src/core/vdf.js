// Reads Valve's text format (libraryfolders.vdf, appmanifest_*.acf, localconfig.vdf).
// Keys are lower-cased, because Steam does not keep their case the same between files.
function vdf(text) {
  const token = /"((?:\\.|[^"\\])*)"|([{}])|\/\/[^\n]*/g;
  const root = {}, stack = [root];
  let key = null, m;
  while ((m = token.exec(text))) {
    if (m[2] === '{') {
      const child = {};
      if (key !== null) stack[stack.length - 1][key] = child;
      stack.push(child);
      key = null;
    } else if (m[2] === '}') {
      if (stack.length > 1) stack.pop();
      key = null;
    } else if (m[1] !== undefined) {
      const value = m[1].replace(/\\(["\\])/g, '$1');
      if (key === null) key = value.toLowerCase();
      else { stack[stack.length - 1][key] = value; key = null; }
    }
  }
  return root;
}
module.exports = { vdf };
