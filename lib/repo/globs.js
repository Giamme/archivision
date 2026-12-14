'use strict';
// The globs of a map's parts, as the build reads them: `*` and `?` within a folder, `**` across folders, `{a,b}` for
// alternatives, and a plain path with no extension (`src/orders`) for everything under that folder. A file belongs to
// the first part, in the map's order, whose glob matches it.

const reEsc = s => s.replace(/[.+^$()|[\]\\]/g, '\\$&');
function globRe(g) {
  let re = '', i = 0;
  while (i < g.length) {
    const c = g[i];
    if (c === '*' && g[i + 1] === '*') { i += 2; if (g[i] === '/') { i++; re += '(?:.*/)?'; } else re += '.*'; continue; }
    if (c === '*') { re += '[^/]*'; i++; continue; }
    if (c === '?') { re += '[^/]'; i++; continue; }
    if (c === '{') {
      const j = g.indexOf('}', i);
      if (j < 0) { re += reEsc(c); i++; continue; }   // a brace that never closes is a brace
      re += '(?:' + g.slice(i + 1, j).split(',').map(x => reEsc(x).replace(/\\\*|\*/g, '[^/]*')).join('|') + ')'; i = j + 1; continue;
    }
    re += reEsc(c); i++;
  }
  return new RegExp('^' + re + '$');
}
// a glob with a { that no } follows: its brace is read as a brace, and the build warns
const unclosedBrace = g => g.lastIndexOf('{') > g.lastIndexOf('}');
// a plain path (no wildcard, no extension) names a folder
const isPlain = g => !/[*?{]/.test(g) && !/\.\w+$/.test(g);
const globOf = g => globRe(isPlain(g) ? g.replace(/\/$/, '') + '/**' : g);

// every glob of a map, in the order the build tries them: [{ key: block/part, g, re }]
const matchers = map => (map.modules || []).flatMap(m => (m.parts || []).flatMap(p => (p.globs || []).map(g => ({ key: `${m.id}/${p.id}`, g, re: globOf(g) }))));
// the part (block/part) whose glob takes a file first, or null
const partOf = ms => f => { const hit = ms.find(x => x.re.test(f)); return hit ? hit.key : null; };

module.exports = { globRe, globOf, isPlain, matchers, partOf, unclosedBrace };
