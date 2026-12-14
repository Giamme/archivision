'use strict';
// --offline: three.js and every addon module the page imports are in the page, in its import map as data: URLs, so
// it opens with no network. The map's modules are loaded here the way a browser resolves them (bare specifiers through
// the map, nothing else), so a module the page or an addon imports that the map does not carry fails the test, as it
// would fail to load in the browser.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), { pathToFileURL } = require('url');
const { validate, archToScene, renderPage } = require('../lib');

const page = opts => renderPage(archToScene(validate(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'examples', 'shop', 'shop.arch.json'), 'utf8'))).model, { by: 'hand', source: 'test' }), 'Shop', opts);
const importMap = html => JSON.parse(html.match(/<script type="importmap">\s*([\s\S]*?)\s*<\/script>/)[1]).imports;
const IMPORTS = /^\s*(?:import|export)\b[^;'"]*?\bfrom\s*(['"])([^'"\n]+)\1|^\s*import\s*(['"])([^'"\n]+)\3/gm;
const specs = code => [...code.matchAll(IMPORTS)].map(m => m[2] || m[4]);

test('offline: the import map carries three.js and every module the page imports, and nothing is fetched', async () => {
  const html = page({ offline: true }), map = importMap(html);
  assert.ok(!/https?:\/\//.test(JSON.stringify(map)), 'no URL in the import map');
  for (const [k, v] of Object.entries(map)) assert.match(v, /^data:text\/javascript;base64,/, k);
  // the page's own module imports: each one the map names exactly
  const mod = html.slice(html.indexOf('<script type="module">'));
  const own = specs(mod.slice(0, mod.indexOf('</script>')));
  assert.ok(own.includes('three') && own.some(s => s.startsWith('three/addons/')));
  for (const s of own) assert.ok(map[s], `the page imports ${s}, which the map carries`);
  // every module in the map, written out with its imports resolved through the map alone, then imported: an import
  // the map does not carry (a relative path left as it was, an addon not followed) throws here
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'archivision-offline-')), fileOf = new Map();
  try {
    Object.keys(map).forEach((k, i) => fileOf.set(k, path.join(dir, `m${i}.mjs`)));
    for (const [k, v] of Object.entries(map)) {
      const src = Buffer.from(v.slice(v.indexOf(',') + 1), 'base64').toString('utf8').replace(IMPORTS, (all, q1, s1, q3, s3) => {
        const s = s1 || s3; assert.ok(fileOf.has(s), `${k} imports ${s}, which the map does not carry`);
        return all.replace(`${q1 || q3}${s}${q1 || q3}`, JSON.stringify(pathToFileURL(fileOf.get(s)).href));
      });
      fs.writeFileSync(fileOf.get(k), src);
    }
    const THREE = await import(pathToFileURL(fileOf.get('three')).href);
    assert.equal(THREE.REVISION, '160');
    const lines = await import(pathToFileURL(fileOf.get('three/addons/lines/LineSegments2.js')).href);
    assert.equal(typeof lines.LineSegments2, 'function');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  // three.js's own licence goes in the page with it
  assert.match(html.slice(0, html.indexOf('</head>')), /three\.js 0\.160\.0 is included in this page:[\s\S]*The MIT License[\s\S]*three\.js authors/);
});

test('offline: a page without it still loads three.js from the CDN, and is a megabyte lighter', () => {
  const on = page(), off = page({ offline: true });
  assert.deepEqual(importMap(on), { three: 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js', 'three/addons/': 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/' });
  assert.match(on, /three\.js 0\.160\.0 \(MIT, Copyright \(c\) 2010-2023 three\.js authors\) is loaded from cdn\.jsdelivr\.net/);
  assert.ok(off.length - on.length > 1e6, `${off.length - on.length} bytes more`);
});
