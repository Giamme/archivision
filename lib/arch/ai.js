'use strict';
// Sends the sources to a model and gets the architecture model back as JSON that matches the schema.
// Only through the AI CLIs already installed and logged in on this machine; archivision never asks for an API key.
//   claude     the Claude Code CLI (`claude -p`), with the user's own login
//   codex      the Codex CLI (`codex exec`), read-only sandbox, with the user's own login
// `auto` tries them in that order and moves on when one cannot run here (no CLI, not logged in).
const fs = require('fs'), os = require('os'), path = require('path'), { spawn, spawnSync } = require('child_process');
const { ARCH_SCHEMA } = require('./schema');
const { SYSTEM, userText } = require('./prompt');

class Unavailable extends Error {}
const DEFAULTS = { claude: 'opus', codex: 'gpt-6-astra' };
// a command on the PATH, looked up without a shell, so it works on Windows too (with its PATHEXT: claude.cmd, codex.exe)
function which(cmd, env = process.env, platform = process.platform) {
  // on Windows only by PATHEXT: npm puts a shell script named plain `claude` beside claude.cmd, and it cannot run there
  const exts = platform === 'win32' ? String(env.PATHEXT || '.COM;.EXE;.BAT;.CMD').toLowerCase().split(';').filter(Boolean) : [''];
  for (const d of String(env.PATH || env.Path || '').split(platform === 'win32' ? ';' : ':')) {
    if (!d) continue;
    for (const x of exts) {
      try { const p = path.join(d, cmd + x); const st = fs.statSync(p); if (!st.isFile()) continue; if (platform !== 'win32') fs.accessSync(p, fs.constants.X_OK); return p; } catch {}
    }
  }
  return null;
}
// low … max, as the CLI flags take them (codex has no max: xhigh is its top)
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const effortOf = e => { if (e == null || e === '') return 'high'; if (!EFFORTS.includes(e)) throw new Error(`unknown effort «${e}»: use ${EFFORTS.join(', ')}`); return e; };

// the sources as one text prompt, for the CLIs; binary files they cannot take inline are listed by path
function textPrompt(docs, opts, { images }) {
  const parts = [SYSTEM, '', '<sources>'];
  const byPath = [];
  for (const d of docs) {
    if (d.type === 'image') { if (images) continue; byPath.push(d); continue; }
    if (d.type === 'pdf' && !d.text) { byPath.push(d); continue; }
    parts.push(`<source name="${d.name}" type="${d.type}">`, d.text, '</source>');
  }
  parts.push('</sources>');
  if (byPath.length) parts.push('', 'Also read these files with your file tools:', ...byPath.map(d => `- ${d.file} (${d.type})`));
  if (images && docs.some(d => d.type === 'image')) parts.push('', `The attached images are: ${docs.filter(d => d.type === 'image').map(d => d.name).join(', ')}.`);
  parts.push('', userText(docs, opts), '', 'Reply with the JSON object only.');
  return parts.join('\n');
}

const parseJson = s => {
  const t = String(s).trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(t); } catch (e) {
    const i = t.indexOf('{'), j = t.lastIndexOf('}');
    if (i >= 0 && j > i) return JSON.parse(t.slice(i, j + 1));
    throw new Error(`the model did not return JSON: ${e.message}`);
  }
};

function run(cmd, args, input, { log, timeout = 45 * 60e3, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const [exe, ...pre] = launcher(cmd);
    const p = spawn(exe, [...pre, ...args], { stdio: ['pipe', 'pipe', 'pipe'], cwd });
    let out = '', err = '';
    const t0 = Date.now(), tick = setInterval(() => log && log(`  ${cmd} working · ${Math.round((Date.now() - t0) / 1000)} s`), 30e3);
    const kill = setTimeout(() => { p.kill('SIGTERM'); }, timeout);
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { err += d; });
    p.on('error', e => { clearInterval(tick); clearTimeout(kill); reject(e); });
    p.on('close', code => { clearInterval(tick); clearTimeout(kill); resolve({ code, out, err }); });
    p.stdin.end(input);
  });
}

/* ---------- Claude Code ---------- */
// The tools the model gets are an allow list: Read, and only when a source must be read from disk (an image, a PDF
// with no text); no tool at all otherwise. No MCP server of the user's, no skill or slash command, and anything that
// would need a permission is refused, so a prompt hidden in a source document has nothing to reach for.
function claudeArgs(docs, opts) {
  const binary = docs.filter(d => d.type === 'image' || (d.type === 'pdf' && !d.text));
  const dirs = [...new Set(binary.map(d => path.dirname(d.file)))];
  return ['-p', '--output-format', 'json', '--json-schema', JSON.stringify(ARCH_SCHEMA), '--model', opts.model || DEFAULTS.claude, '--effort', effortOf(opts.effort),
    '--tools', binary.length ? 'Read' : '', '--strict-mcp-config', '--disable-slash-commands', '--permission-mode', 'dontAsk',
    ...(binary.length ? ['--allowedTools', 'Read', ...dirs.flatMap(d => ['--add-dir', d])] : [])];
}

async function viaClaude(docs, opts) {
  const bin = which('claude'); if (!bin) throw new Unavailable('the claude CLI is not on PATH');
  // from an empty folder, so no CLAUDE.md or project settings of wherever archivision was started apply, and the
  // working folder Read may look in holds nothing
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'archivision-claude-'));
  let r; try { r = await run(bin, claudeArgs(docs, opts), textPrompt(docs, opts, { images: false }), { log: opts.log, cwd }); }
  finally { fs.rmSync(cwd, { recursive: true, force: true }); }
  let env = null; try { env = JSON.parse(r.out); } catch {}
  const msg = env ? String(env.result || '') : (r.err || r.out).trim();
  if (!env || env.is_error || r.code) {
    if (/log ?in|\/login|api key|authenticat|credit balance|not logged/i.test(msg + r.err)) throw new Unavailable(`claude CLI: ${msg.split('\n')[0] || r.err.split('\n')[0]}`);
    if (/unknown option.*--(effort|tools|strict-mcp-config|disable-slash-commands|permission-mode)/i.test(r.err)) throw new Error(`the claude CLI is too old for archivision: update it (claude update). ${r.err.trim().split('\n')[0]}`);
    throw new Error(`claude CLI failed (exit ${r.code}): ${(msg || r.err).slice(0, 400)}`);
  }
  return { model: env.structured_output || parseJson(env.result), by: 'Claude Code CLI', usage: env.usage };
}

/* ---------- Codex ---------- */
async function viaCodex(docs, opts) {
  const bin = which('codex'); if (!bin) throw new Unavailable('the codex CLI is not on PATH');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'archivision-')), schemaF = path.join(tmp, 'schema.json'), outF = path.join(tmp, 'out.json');
  fs.writeFileSync(schemaF, JSON.stringify(ARCH_SCHEMA));
  const imgs = docs.filter(d => d.type === 'image');
  const args = ['exec', '-m', opts.model || DEFAULTS.codex, '-s', 'read-only', '--skip-git-repo-check', '-C', opts.cwd || process.cwd(),
    '-c', `model_reasoning_effort=${effortOf(opts.effort) === 'max' ? 'xhigh' : effortOf(opts.effort)}`, '--output-schema', schemaF, '-o', outF, '-', ...imgs.map(d => `--image=${d.file}`)];
  try {
    const r = await run(bin, args, textPrompt(docs, opts, { images: true }), { log: opts.log });
    if (r.code || !fs.existsSync(outF)) {
      const e = (r.err || r.out).trim().split('\n').slice(-6).join('\n');
      if (/log ?in|auth|api key|401/i.test(e)) throw new Unavailable(`codex CLI: ${e.split('\n').pop()}`);
      throw new Error(`codex failed (exit ${r.code}): ${e.slice(0, 600)}`);
    }
    return { model: parseJson(fs.readFileSync(outF, 'utf8')), by: `${opts.model || DEFAULTS.codex} (Codex CLI)` };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

const BACKENDS = { claude: viaClaude, codex: viaCodex };

async function generate(docs, opts = {}) {
  const want = opts.ai || 'auto', log = opts.log || (() => {});
  const order = want === 'auto' ? ['claude', 'codex'] : [want];
  if (!order.every(k => BACKENDS[k])) throw new Error(`unknown --ai ${want}: use auto, claude or codex`);
  const tried = [];
  for (const k of order) {
    try {
      log(`asking ${k}${opts.model ? ` (${opts.model})` : ''}…`);
      return { ...(await BACKENDS[k](docs, { ...opts, log })), backend: k };
    } catch (e) {
      if (!(e instanceof Unavailable)) throw e;
      tried.push(`${k}: ${e.message}`); log(`  ${k} cannot run here: ${e.message}`);
    }
  }
  throw new Error(`no AI backend could run:\n  ${tried.join('\n  ')}`);
}

// How to start a CLI without a shell. On Windows npm installs one as a .cmd shim, which Node runs only through
// cmd.exe, whose quoting the JSON schema argument would not survive (nor its 8191-character line). The shim names
// the program it starts, relative to its own folder: that program is run directly, a script with this Node.
function launcher(cmd) {
  if (!/\.(cmd|bat)$/i.test(cmd)) return [cmd];
  let t = ''; try { t = fs.readFileSync(cmd, 'utf8'); } catch {}
  const m = [...t.matchAll(/"%~?dp0%?\\?([^"%]+\.(?:js|cjs|mjs|exe))"/gi)].filter(x => !/(^|\\)node\.exe$/i.test(x[1])).pop();   // the node.exe beside it is the runner, not the program
  if (!m) throw new Unavailable(`cannot start ${path.basename(cmd)} without a shell: no program named in it`);
  const target = path.join(path.dirname(cmd), m[1]);
  return /\.exe$/i.test(target) ? [target] : [process.execPath, target];
}

module.exports = { generate, Unavailable, DEFAULTS, claudeArgs, which, effortOf, launcher };
