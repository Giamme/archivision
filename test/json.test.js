'use strict';
// --json: stdout is one JSON object and nothing else (the progress lines go to stderr), for agents and CI; a failure
// is a JSON object too, with ok false, so a caller that parses stdout always gets one.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');

const BIN = path.join(__dirname, '..', 'bin', 'archivision.js'), FIX = path.join(__dirname, 'fixtures', 'mini-shop');
const run = (...a) => spawnSync(process.execPath, [BIN, ...a, '--no-update-check'], { encoding: 'utf8' });

test('json: repo prints one object with the page, the map, the scan, the build and its warnings', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'archivision-json-'));
  try {
    const out = path.join(dir, 'shop.html'), r = run('repo', FIX, '--out', out, '--json');
    assert.equal(r.status, 0, r.stderr);
    const j = JSON.parse(r.stdout);   // the whole of stdout: nothing else is mixed in
    assert.equal(j.ok, true); assert.equal(j.command, 'repo');
    assert.equal(j.page.path, out); assert.equal(j.page.bytes, fs.statSync(out).size); assert.equal(j.page.offline, false);
    assert.deepEqual([j.map.path, j.map.how], [path.join(dir, 'shop.map.json'), 'new']);
    assert.match(j.scan.summary, /files · .* symbols/);
    assert.ok(j.scan.files > 0 && j.scan.symbols > 0 && j.scan.resources.prisma > 0);
    assert.ok(j.scan.adapters.some(a => a.name === 'tsc'));
    assert.ok(Array.isArray(j.build.warnings) && Array.isArray(j.build.summary) && Array.isArray(j.build.coverage));
    assert.equal(j.build.placed.files, j.build.placed.byGlob + j.build.placed.byFolder + j.build.placed.unplaced.length);
    // the progress lines a person reads went to stderr
    assert.match(r.stderr, /^1 parse {3}/m); assert.match(r.stderr, /^4 page {4}/m);
    // a second run reuses the saved map, and says so
    assert.equal(JSON.parse(run('repo', FIX, '--out', out, '--json').stdout).map.how, 'saved');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('json: render, and failures, are JSON too', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'archivision-json-'));
  try {
    const r = run('render', path.join(__dirname, '..', 'examples', 'shop', 'shop.arch.json'), '--out', path.join(dir, 's.html'), '--json');
    assert.equal(r.status, 0, r.stderr);
    const j = JSON.parse(r.stdout);
    assert.equal(j.command, 'render'); assert.ok(j.model.title); assert.ok(Array.isArray(j.model.repairs));
    const bad = run('repo', path.join(dir, 'nope'), '--json');
    assert.equal(bad.status, 1);
    assert.deepEqual(JSON.parse(bad.stdout), { ok: false, command: 'repo', error: `archivision repo: no such folder: ${path.join(dir, 'nope')}` });
    const usage = run('frobnicate', '--json');
    assert.equal(usage.status, 2);
    assert.equal(JSON.parse(usage.stdout).ok, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
