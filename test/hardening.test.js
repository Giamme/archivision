'use strict';
// What the review of 0.5 found: credentials and local paths in a shared page, a map glob that hung the build,
// code links in GitHub's shapes on other hosts, options that were ignored without a word, --effort lost on the way to
// Claude, the Claude backend's tools, sources that were archivision's own output, a malformed model, and Windows.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync, execFileSync } = require('child_process');
const { scanRepo, autoMap, buildRepo, readInputs, generate } = require('../lib');
const { webRemote } = require('../lib/repo/scan/compare');
const { which, launcher } = require('../lib/arch/ai');
const { makeRepo } = require('./support/fixture-repo');

const BIN = path.join(__dirname, '..', 'bin', 'archivision.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'archivision-hard-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const ENV = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', ARCHIVISION_NO_UPDATE_CHECK: '1' };
const cli = (...a) => spawnSync(process.execPath, [BIN, ...a], { encoding: 'utf8', env: ENV, timeout: 120e3 });
const setOrigin = (root, url) => execFileSync('git', ['-C', root, 'remote', 'add', 'origin', url], { env: ENV });

test('the origin\'s credentials never reach the page, and --no-local-path leaves the repo\'s path out', () => {
  const r = makeRepo('mini-shop');
  try {
    setOrigin(r.root, 'https://x-access-token:ghs_SECRET123@github.com/acme/shop.git');
    const S = scanRepo(r.root, {});
    assert.equal(S.repo.remote, 'https://github.com/acme/shop');
    assert.equal(S.repo.host, 'github');
    const out = path.join(r.dir, 'page.html');
    const run = cli('repo', r.root, '--out', out);
    assert.equal(run.status, 0, run.stderr);
    const html = fs.readFileSync(out, 'utf8');
    assert.ok(!html.includes('SECRET123') && !html.includes('x-access-token'), 'the token is in the page');
    assert.ok(html.includes(r.root), 'by default the page keeps the local path, for the editor links');
    const hidden = path.join(r.dir, 'shared.html');
    assert.equal(cli('repo', r.root, '--out', hidden, '--no-local-path').status, 0);
    assert.ok(!fs.readFileSync(hidden, 'utf8').includes(r.root), 'the local path is in the page');
  } finally { r.cleanup(); }
});

test('origin addresses: credentials dropped, ssh and scp forms made web addresses, the host told apart', () => {
  const cases = [
    ['https://user:pa55@github.com/o/r.git', 'https://github.com/o/r', 'github'],
    ['git@github.com:o/r.git', 'https://github.com/o/r', 'github'],
    ['git@gitlab.com:group/sub/r.git', 'https://gitlab.com/group/sub/r', 'gitlab'],
    ['ssh://git@gitlab.example.com:2222/o/r.git', 'https://gitlab.example.com/o/r', 'gitlab'],
    ['https://oauth2:tok@bitbucket.org/o/r.git/', 'https://bitbucket.org/o/r', 'bitbucket'],
    ['https://u:p@git.corp.example:8443/o/r.git', 'https://git.corp.example:8443/o/r', ''],
    ['/srv/git/r.git', '', ''], ['file:///srv/git/r', '', ''], ['C:\\repos\\r', '', ''],
  ];
  for (const [url, remote, host] of cases) assert.deepEqual(webRemote(url), { remote, host }, url);
});

// each host's link shapes, read off the page as it runs (test/check-page.mjs prints them)
const SHAPES = [
  ['https://github.com/o/r.git', sha => `web host GitHub: https://github.com/o/r/blob/${sha}/src/a%20b.ts#L3-L5 · https://github.com/o/r/blob/${sha}/src/c.ts#L7 · https://github.com/o/r/compare/main...feature%2Fx`],
  ['git@gitlab.com:o/r.git', sha => `web host GitLab: https://gitlab.com/o/r/-/blob/${sha}/src/a%20b.ts#L3-5 · https://gitlab.com/o/r/-/blob/${sha}/src/c.ts#L7 · https://gitlab.com/o/r/-/compare/main...feature%2Fx`],
  ['https://bitbucket.org/o/r.git', sha => `web host Bitbucket: https://bitbucket.org/o/r/src/${sha}/src/a%20b.ts#lines-3:5 · https://bitbucket.org/o/r/src/${sha}/src/c.ts#lines-7 · https://bitbucket.org/o/r/branches/compare/feature%2Fx%0Dmain`],
  ['https://git.corp.example/o/r.git', () => 'web host: none, editor links only'],
];
for (const [url, want] of SHAPES) {
  test(`code links on ${url}: the host's own shapes, or editor links only`, () => {
    const r = makeRepo('mini-shop');
    try {
      setOrigin(r.root, url);
      const out = path.join(r.dir, 'page.html'), run = cli('repo', r.root, '--out', out);
      assert.equal(run.status, 0, run.stderr);
      const c = spawnSync(process.execPath, [path.join(__dirname, 'check-page.mjs'), out], { encoding: 'utf8', timeout: 300e3, env: { ...process.env, SAMPLE: '1' } });
      assert.equal(c.status, 0, c.stdout.slice(-2500) + c.stderr.slice(-800));
      const sha = execFileSync('git', ['-C', r.root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
      assert.ok(c.stdout.includes(want(sha)), c.stdout.split('\n').filter(l => /web host/.test(l)).join('\n'));
    } finally { r.cleanup(); }
  });
}

test('a map glob with an unclosed { is a literal brace and a warning, not a build that never ends', () => {
  const r = makeRepo('mini-shop');
  try {
    const map = path.join(r.dir, 'map.json'), m = autoMap(scanRepo(r.root, {}));
    m.modules[0].parts[0].globs = ['src/{lib', ...(m.modules[0].parts[0].globs || [])];
    fs.writeFileSync(map, JSON.stringify(m));
    // in a child, so a hang fails this test instead of stalling the run
    const run = spawnSync(process.execPath, [BIN, 'repo', r.root, '--map', map, '--out', path.join(r.dir, 'p.html')], { encoding: 'utf8', env: ENV, timeout: 60e3 });
    assert.equal(run.signal, null, 'the build hung');
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /glob has an unclosed \{: src\/\{lib/);
  } finally { r.cleanup(); }
});

test('CLI: an option the command does not take, or a value it cannot use, is an error', () => {
  const cases = [
    [['repo', '.', '--ouut', 'x.html'], /unknown option --ouut \(did you mean --out\?\)/],
    [['repo', '.', '--since', 'abc'], /--since abc: give a number of days/],
    [['repo', '.', '--max', '0'], /--max 0: give a whole number above 0/],
    [['repo', '.', '--effort', 'high'], /--effort is an option of «archivision arch», not of «repo»/],
    [['arch', 'docs', '--effort', 'extreme'], /--effort extreme: use low, medium, high, xhigh, max/],
    [['arch', 'docs', '--ai', 'gpt'], /--ai gpt: use auto, claude or codex/],
    [['render', 'x.arch.json', '--fetch'], /--fetch is an option of «archivision repo», not of «render»/],
    [['repo', '.', '--fetch=no'], /--fetch takes no value/],
    [['repo', '.', '-o', 'x.html'], /unknown option -o/],
  ];
  for (const [args, re] of cases) { const r = cli(...args); assert.equal(r.status, 2, args.join(' ')); assert.match(r.stderr, re, args.join(' ')); }
});

// a fake claude CLI that keeps its arguments and answers a model
function fakeClaude() {
  const bin = fs.mkdtempSync(path.join(tmp, 'bin-')), calls = path.join(bin, 'calls.json');
  fs.writeFileSync(path.join(bin, 'claude'), `#!${process.execPath}\nconst fs = require('fs'); let s = ''; process.stdin.on('data', d => s += d).on('end', () => {
    fs.writeFileSync(${JSON.stringify(calls)}, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }));
    console.log(JSON.stringify({ is_error: false, result: '', structured_output: { title: 'Fake', modules: [{ id: 'm', name: 'M', parts: [{ id: 'p', name: 'P' }] }] } }));
  });`, { mode: 0o755 });
  return { bin, call: () => JSON.parse(fs.readFileSync(calls, 'utf8')) };
}
const withPath = async (dir, fn) => { const keep = process.env.PATH; process.env.PATH = `${dir}:/usr/bin:/bin`; try { return await fn(); } finally { process.env.PATH = keep; } };

test('claude backend: --effort is passed on, and its tools are an allow list (none for text sources)', async () => {
  const f = fakeClaude();
  await withPath(f.bin, async () => {
    const r = await generate([{ name: 'a.md', file: path.join(tmp, 'a.md'), type: 'markdown', text: 'x' }], { ai: 'claude', effort: 'low' });
    assert.equal(r.model.title, 'Fake');
    const { args, cwd } = f.call(), after = k => args[args.indexOf(k) + 1];
    assert.equal(after('--effort'), 'low');
    assert.equal(after('--tools'), '');
    for (const k of ['--strict-mcp-config', '--disable-slash-commands']) assert.ok(args.includes(k), k);
    assert.equal(after('--permission-mode'), 'dontAsk');
    assert.ok(!args.includes('--disallowedTools'), 'still a deny list');
    assert.notEqual(fs.realpathSync(path.dirname(cwd)), fs.realpathSync(process.cwd()), 'runs in the caller\'s folder');
    // an image is read from disk: Read is the one tool, on its folder only
    const img = path.join(tmp, 'pics', 'd.png'); fs.mkdirSync(path.dirname(img), { recursive: true }); fs.writeFileSync(img, 'x');
    await generate([{ name: 'd.png', file: img, type: 'image' }], { ai: 'claude' });
    const b = f.call().args, at = k => b[b.indexOf(k) + 1];
    assert.equal(at('--tools'), 'Read'); assert.equal(at('--allowedTools'), 'Read'); assert.equal(at('--add-dir'), path.dirname(img));
    assert.equal(at('--effort'), 'high', 'the default effort');
  });
});

test('arch reads a folder without its own earlier page, model and map, unless they are named', () => {
  const d = path.join(tmp, 'docs'); fs.mkdirSync(d);
  fs.writeFileSync(path.join(d, 'notes.md'), '# Shop\nThe cart calls orders.\n');
  const r = cli('render', path.join(__dirname, '..', 'examples', 'shop', 'shop.arch.json'), '--out', path.join(d, 'shop.archivision.html'));
  assert.equal(r.status, 0, r.stderr);
  fs.copyFileSync(path.join(__dirname, '..', 'examples', 'shop', 'shop.arch.json'), path.join(d, 'shop.arch.json'));
  fs.copyFileSync(path.join(__dirname, '..', 'examples', 'shop', 'shop.arch.json'), path.join(d, 'renamed.json'));
  fs.copyFileSync(path.join(d, 'shop.archivision.html'), path.join(d, 'renamed.html'));
  const { docs, skipped } = readInputs([d]);
  assert.deepEqual(docs.map(x => x.name), ['notes.md']);
  assert.equal(skipped.filter(s => /archivision's own output/.test(s)).length, 4, skipped.join('; '));
  // named on the command line, a file is read whatever it is
  assert.deepEqual(readInputs([path.join(d, 'shop.arch.json')]).docs.map(x => x.type), ['json']);
});

test('render: a model with null or non-object entries is repaired and drawn, not a raw TypeError', () => {
  const f = path.join(tmp, 'bad.arch.json');
  fs.writeFileSync(f, JSON.stringify({ title: 'Bad', layers: [null], modules: [null, { name: 'A', parts: [null, 3, { name: 'P', children: [null], links: [null] }], zones: [null], links: [7] }], flows: [null], bus: { name: 'Bus', ports: [null] }, journeys: [null, { name: 'J', steps: [null] }] }));
  const r = cli('render', f, '--out', path.join(tmp, 'bad.html'));
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout + r.stderr, /Cannot read properties/);
  assert.match(r.stdout, /blocks: dropped null, not an object/);
});

test('Windows: a CLI is found by PATHEXT, never the shell script npm puts beside it, and its .cmd shim is run without a shell', () => {
  const d = fs.mkdtempSync(path.join(tmp, 'win-'));
  fs.writeFileSync(path.join(d, 'claude'), '#!/bin/sh\n');
  fs.writeFileSync(path.join(d, 'claude.cmd'), '@ECHO off\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n)\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*\r\n');
  assert.equal(which('claude', { PATH: d, PATHEXT: '.COM;.EXE;.BAT;.CMD' }, 'win32'), path.join(d, 'claude.cmd'));
  assert.equal(which('nothing', { PATH: d, PATHEXT: '.CMD' }, 'win32'), null);
  const [exe, script] = launcher(path.join(d, 'claude.cmd'));
  assert.equal(exe, process.execPath);
  assert.match(script, /node_modules[\\/]@anthropic-ai[\\/]claude-code[\\/]cli\.js$/);
  // where no program is named, the shim is not run through cmd.exe either
  fs.writeFileSync(path.join(d, 'odd.cmd'), '@echo hi\r\n');
  assert.throws(() => launcher(path.join(d, 'odd.cmd')), /without a shell/);
});
