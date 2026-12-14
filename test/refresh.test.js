'use strict';
// --refresh: the saved map brought up to date with the code, the edits made to it by hand kept. The shop example is
// mapped, edited by hand, then its code changes (a new package, a new file in a package, a file deleted); the refresh
// places every new file by a glob, drops what the code no longer has, and keeps every name and placement chosen by hand.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const { scanRepo, autoMap, refreshMap, buildRepo } = require('../lib');

const SHOP = path.join(__dirname, '..', 'examples', 'corner-shop'), BIN = path.join(__dirname, '..', 'bin', 'archivision.js');
const write = (root, files) => { for (const [p, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), t); } };
const NEW = {
  'packages/reviews/package.json': '{ "name": "@corner/reviews", "version": "0.0.0", "private": true, "main": "src/index.ts" }\n',
  'packages/reviews/src/index.ts': "export { addReview } from './write';\nexport { listReviews } from './read';\n",
  'packages/reviews/src/write.ts': "import { prisma } from '@corner/db';\nexport async function addReview(id: string) { return prisma.product.findUnique({ where: { id } }); }\n",
  'packages/reviews/src/read.ts': "import { prisma } from '@corner/db';\nexport async function listReviews(id: string) { return prisma.product.findUnique({ where: { id } }); }\n",
  'packages/orders/src/returns.ts': "import { prisma } from '@corner/db';\nexport async function startReturn(id: string) { return prisma.order.update({ where: { id }, data: {} }); }\n",
};
const GONE = 'apps/web/src/lib/format.ts';

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'archivision-refresh-')), root = path.join(dir, 'shop');
  fs.cpSync(SHOP, root, { recursive: true });
  const { summary, ...map } = autoMap(scanRepo(root, {}));
  // edits by hand: a block and a part renamed, and a file moved from one block's part to another's
  const a = map.modules.find(m => m.id === 'checkout'), p = a.parts[0], moved = 'apps/web/src/components/catalog/SearchBox.tsx';
  a.name = 'Till'; p.name = 'Till screens';
  const from = map.modules.find(m => m.id === 'products').parts.find(x => x.globs.includes(moved));
  from.globs = from.globs.filter(g => g !== moved);
  map.modules.find(m => m.id === 'admin').parts.find(x => x.id === 'components').globs.push(moved);
  return { dir, root, map, moved, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}
const partOfFile = (B, f) => { for (const m of B.ATLAS.modules) for (const p of m.parts || []) if ((p.code && p.code.files || []).some(x => x[0] === f)) return `${m.id}/${p.id}`; return null; };

test('refresh: new code comes in by globs, what is gone goes, and every edit made by hand stays', () => {
  const r = setup();
  try {
    write(r.root, NEW); fs.rmSync(path.join(r.root, GONE));
    const S = scanRepo(r.root, {});
    // the saved map alone leaves the new package's files out: this is what --refresh is for
    const before = buildRepo(r.map, S);
    assert.deepEqual(before.placed.unplaced.sort(), ['packages/reviews/src/index.ts', 'packages/reviews/src/read.ts', 'packages/reviews/src/write.ts']);
    assert.ok(before.warnings.some(w => w.includes(GONE)), 'the deleted file\'s glob is stale');

    const { map, changes } = refreshMap(r.map, S);
    const B = buildRepo(map, S);
    assert.deepEqual(B.placed.unplaced, [], 'every source file is placed');
    assert.equal(B.placed.byFolder, 0, 'by a glob, not by its folder');
    assert.deepEqual(B.warnings.filter(w => /glob matches nothing|has no files|journey|outside any zone/.test(w)), []);
    // the edits by hand
    const checkout = map.modules.find(m => m.id === 'checkout');
    assert.equal(checkout.name, 'Till');
    assert.equal(checkout.parts[0].name, 'Till screens');
    assert.equal(partOfFile(B, r.moved), 'admin/components', 'a file moved by hand stays where it was put');
    // the new code: a file in a package joins that package's block; a new package is a block in its own area
    assert.match(partOfFile(B, 'packages/orders/src/returns.ts'), /^pkg-corner-orders\//);
    const rev = map.modules.find(m => m.id === 'pkg-corner-reviews');
    assert.ok(rev, 'the new package is a block');
    assert.ok(map.layers.some(l => l.id === rev.layer), 'in an area the map has');
    for (const f of ['index', 'read', 'write']) assert.match(partOfFile(B, `packages/reviews/src/${f}.ts`), /^pkg-corner-reviews\//);
    // what is gone, said
    assert.ok(changes.some(c => c.startsWith(`dropped glob ${GONE}`)), changes.join('\n'));
    assert.ok(changes.some(c => c.startsWith('added block pkg-corner-reviews')), changes.join('\n'));
    assert.equal(map.journeys.length, r.map.journeys.length, 'the walkthroughs still match the code');
    // a second refresh has nothing to do
    assert.deepEqual(refreshMap(map, S).changes, []);
  } finally { r.cleanup(); }
});

test('refresh: a walkthrough whose code is gone is dropped, a model no schema has leaves its group', () => {
  const r = setup();
  try {
    const S0 = scanRepo(r.root, {});
    const j = r.map.journeys[0], last = j.steps[j.steps.length - 1];
    // the walkthrough's last function renamed in the code, and a model removed from the schema
    const f = path.join(r.root, last.file); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(new RegExp(`\\b${last.symbol}\\b`, 'g'), `${last.symbol}Renamed`));
    const schema = path.join(r.root, 'packages/db/prisma/schema.prisma'), model = S0.resources[Object.keys(S0.resources).find(k => k.startsWith('prisma:') && /Discount$/.test(k))];
    assert.ok(model, 'the shop has a Discount model');
    const L = fs.readFileSync(schema, 'utf8').split('\n'); L.splice(model.line - 1, model.end - model.line + 1); fs.writeFileSync(schema, L.join('\n'));
    const S = scanRepo(r.root, {});
    const { map, changes } = refreshMap(r.map, S);
    assert.ok(!map.journeys.some(x => x.name === j.name && x.steps.some(s => s.symbol === last.symbol)), 'the stale walkthrough is not kept as it was');
    assert.ok(changes.some(c => c.includes(`«${j.name}»`)), changes.join('\n'));
    assert.ok(!map.dbGroups.some(g => g.models.includes('Discount')), 'Discount left its group');
    assert.ok(changes.some(c => /Discount/.test(c)), changes.join('\n'));
    assert.deepEqual(buildRepo(map, S).warnings.filter(w => /journey|unknown model/.test(w)), []);
  } finally { r.cleanup(); }
});

test('refresh: the CLI writes the refreshed map back, says what changed, and refuses --remap with it', () => {
  const r = setup();
  try {
    const out = path.join(r.dir, 'out', 'shop.html'), mapF = path.join(r.dir, 'out', 'shop.map.json');
    fs.mkdirSync(path.dirname(out)); fs.writeFileSync(mapF, JSON.stringify(r.map, null, 2));
    write(r.root, NEW);
    const run = (...a) => spawnSync(process.execPath, [BIN, 'repo', r.root, '--out', out, '--no-update-check', ...a], { encoding: 'utf8' });
    const c = run('--refresh');
    assert.equal(c.status, 0, c.stderr);
    assert.match(c.stdout, /2 group {3}refreshed: 4 new files placed/);
    assert.match(c.stdout, /added block pkg-corner-reviews/);
    const saved = JSON.parse(fs.readFileSync(mapF, 'utf8'));
    assert.equal(saved.modules.find(m => m.id === 'checkout').name, 'Till');
    assert.ok(saved.modules.some(m => m.id === 'pkg-corner-reviews'));
    const both = run('--refresh', '--remap');
    assert.equal(both.status, 1);
    assert.match(both.stderr, /--remap .* or --refresh .*not both/);
  } finally { r.cleanup(); }
});
