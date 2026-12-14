'use strict';
// One self-contained HTML page: the iso-glow 3D shell, the archivision figure module and the data.
// The page loads three.js from a CDN the first time it opens; everything else is inline. With `offline`, three.js and
// the addons the shell imports are inline too, so the page opens with no network at all.
const fs = require('fs'), path = require('path');

const ASSETS = path.join(__dirname, '..', 'assets');
const dump = o => JSON.stringify(o).replace(/<\//g, '<\\/').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const escHtml = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// the licences of what every page carries (archivision's own code and the iso-glow shell), as a comment in its head
// (and, on an offline page, three.js's own, since the page then carries a copy of it)
const read = f => fs.readFileSync(f, 'utf8').trim().replace(/--/g, '- -');
const NOTICE = three => `<!--\narchivision, https://github.com/Giamme/archivision\n\n${read(path.join(__dirname, '..', 'LICENSE'))}\n\n`
  + `The 3D shell is iso-glow:\n\n${read(path.join(ASSETS, 'ISO-GLOW-LICENSE'))}\n\n`
  + (three ? `three.js ${THREE_VERSION} is included in this page:\n\n${read(path.join(three, 'LICENSE'))}\n-->`
    : `three.js ${THREE_VERSION} (MIT, Copyright (c) 2010-2023 three.js authors) is loaded from cdn.jsdelivr.net.\n-->`);

// three.js for an offline page: the version the shell's import map names, from the `three` package. It is an optional
// peer dependency, not installed with archivision: only --offline needs it, and it weighs more than archivision itself
const THREE_VERSION = '0.160.0';
const CDN_MAP = `<script type="importmap">
{ "imports": {
  "three": "https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}/build/three.module.js",
  "three/addons/": "https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}/examples/jsm/"
} }
</script>`;
function threeDir() {
  let dir;
  try { dir = path.resolve(path.dirname(require.resolve('three')), '..'); } catch { throw new Error(`--offline puts three.js in the page, from the three package (${THREE_VERSION}), which archivision does not install. Install it where archivision can load it: npm i -g three@${THREE_VERSION} (next to a global archivision), npx -p archivision -p three@${THREE_VERSION} archivision … (with npx), or npm install (in a clone)`); }
  const v = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version;
  if (v !== THREE_VERSION) throw new Error(`--offline needs three ${THREE_VERSION}, the version the page is written for, but found ${v} in ${dir}`);
  return dir;
}
// an import map whose every entry is a data: URL. The modules are three's own build and each addon module the page
// imports, and every module those import, followed through their relative imports. A relative import cannot resolve
// from a data: URL, so each one is rewritten to the addon's full specifier (three/addons/…), which the map names
// exactly. Nothing is fetched: what the map does not name fails to load, and the tests check that it names all.
// an import or export statement at the start of a line, up to its module specifier (a comment that says «from '…'» is none)
const IMPORT = /^(\s*import\s*|\s*(?:import|export)\b[^;'"]*?\bfrom\s*)(['"])([^'"\n]+)\2/gm;
function inlineThree(code) {
  const dir = threeDir(), jsm = path.join(dir, 'examples', 'jsm'), mods = new Map(), todo = [];
  const want = spec => { if (spec !== 'three' && !spec.startsWith('three/addons/')) throw new Error(`the page imports ${spec}, which --offline cannot include`); if (!mods.has(spec)) { mods.set(spec, null); todo.push(spec); } };
  for (const [, , , spec] of code.matchAll(IMPORT)) if (/^three(\/|$)/.test(spec)) want(spec);
  while (todo.length) {
    const spec = todo.shift();
    if (spec === 'three') { mods.set(spec, fs.readFileSync(path.join(dir, 'build', 'three.module.min.js'), 'utf8')); continue; }
    const rel = spec.slice('three/addons/'.length), file = path.join(jsm, rel);
    if (!path.resolve(file).startsWith(path.resolve(jsm) + path.sep)) throw new Error(`the page imports ${spec}, outside three's addons`);
    const src = fs.readFileSync(file, 'utf8').replace(IMPORT, (all, kw, q, s) => {
      if (s === 'three') return all;
      if (!s.startsWith('.')) throw new Error(`${spec} imports ${s}, which --offline cannot include`);
      const to = `three/addons/${path.posix.normalize(path.posix.join(path.posix.dirname(rel), s))}`; want(to); return `${kw}${q}${to}${q}`;
    });
    mods.set(spec, src);
  }
  const imports = Object.fromEntries([...mods].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, `data:text/javascript;base64,${Buffer.from(v).toString('base64')}`]));
  return { dir, map: `<script type="importmap">\n${JSON.stringify({ imports }, null, 1)}\n</script>` };
}

// what the page shows until the map runs, and instead of it when the 3D engine cannot load: the shell's own demo
// controls stay hidden until then, and the panel says why the map is missing (no WebGL, three.js not reachable, an error)
const LOAD_CSS = `<style>
  html:not(.az-up) body > .ui { visibility:hidden !important; }
  #az-load { position:fixed; left:50%; top:50%; transform:translate(-50%, -50%); width:min(440px, calc(100vw - 32px)); padding:16px 18px; border:1px solid var(--line); border-radius:12px; background:var(--panel); color:var(--ink); font:13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; z-index:10; }
  #az-load h2 { margin:0 0 6px; font-size:12px; letter-spacing:.08em; text-transform:uppercase; color:var(--accent); font-weight:600; }
  #az-load p { margin:0; color:var(--dim); }
  #az-load.fail p { color:var(--ink); }
  #az-load.fail p + p { margin-top:8px; color:var(--dim); }
</style>\n</head>`;
const LOAD_BODY = (title, offline) => `<body>
<div id="az-load" role="status" aria-live="polite"><h2>${escHtml(title)}</h2><p>Loading the 3D map…</p><noscript><p>This map needs JavaScript.</p></noscript></div>
<script>
(function () {
  var el = document.getElementById('az-load'), net = false, err = null;
  // a module that cannot be fetched fires a plain error event on its script; one that throws, an ErrorEvent
  addEventListener('error', function (e) { if (e instanceof ErrorEvent) { if (!err) err = e.message || 'an error'; } else if (e.target && e.target.tagName === 'SCRIPT') net = true; }, true);
  addEventListener('load', function () { setTimeout(function () {
    if (document.documentElement.classList.contains('az-up') || !document.getElementById('az-load')) return;
    var gl = false; try { var c = document.createElement('canvas'); gl = !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) {}
    var why = !gl ? ['This browser has no WebGL, and the 3D map needs it.', 'Turn on hardware acceleration, or open the page in another browser.']
      : err && !net ? ['The map stopped while it was starting: ' + err + '.', 'Reload the page; if it happens again, write the page again with archivision.']
      : ${offline ? "['The 3D engine (three.js 0.160.0), included in this page, could not be loaded.', 'Reload the page; if it happens again, open it in another browser.']"
    : "['The 3D engine (three.js 0.160.0) could not be loaded from cdn.jsdelivr.net.', 'The page fetches it the first time it opens: check the connection, a proxy or a content blocker, then reload.']"};
    el.className = 'fail'; el.setAttribute('role', 'alert');
    var p = el.querySelectorAll('p'); for (var i = p.length - 1; i >= 0; i--) p[i].remove();
    why.forEach(function (t) { var q = document.createElement('p'); q.textContent = t; el.appendChild(q); });
  }, 0); });
})();
</script>`;
const LOAD_UP = `document.documentElement.classList.add('az-up'); { const l = document.getElementById('az-load'); if (l) l.remove(); }
requestAnimationFrame(frame);
</script>`;

/**
 * @param {{ATLAS: object, SCENE: object}} data  the page data, from buildRepo or archToScene
 * @param {string} title
 * @param {{offline?: boolean}} [opts]  offline: three.js inline, so the page needs no network
 */
function renderPage({ ATLAS, SCENE }, title, opts = {}) {
  const js = fs.readFileSync(path.join(ASSETS, 'figure.js'), 'utf8')
    .replace('__ATLAS__', () => dump(ATLAS)).replace('__SCENE__', () => dump(SCENE)).replace("'__NAME__'", () => dump(String(title)));   // a JSON string: quotes, newlines, </script> and U+2028 are all safe
  let shell = fs.readFileSync(path.join(ASSETS, 'shell-3d.html'), 'utf8');
  const three = opts.offline ? inlineThree(shell + js) : null;
  for (const [a, r] of [['<title>Iso 3D</title>', `<title>${escHtml(title)}</title>\n${NOTICE(three && three.dir)}`], ...(three ? [[CDN_MAP, three.map]] : []), ['<i></i>Iso 3D</div>', `<i></i>${escHtml(title)}</div>`], ['/* paste 3D figure modules here */', js],
    ['</head>', LOAD_CSS], ['<body>', LOAD_BODY(title, !!three)], ['requestAnimationFrame(frame);\n</script>', LOAD_UP]]) {
    if (!shell.includes(a)) throw new Error(`assets/shell-3d.html changed: «${a}» not found`);
    shell = shell.replace(a, () => r);
  }
  return shell;
}

function writePage(data, title, out, opts = {}) {
  const html = renderPage(data, title, opts);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  return Buffer.byteLength(html);   // its size on disk
}

module.exports = { renderPage, writePage, THREE_VERSION };
