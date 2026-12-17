#!/usr/bin/env node
// PROTOTYPE. Turns an AEL spec (https://ael.sh, the `.ael/` folder of a repo) into an archivision map file,
// so `archivision repo <path> --map <file>` draws the spec's components over the real code.
//
//   node scripts/ael-map.mjs --repo <path> [--ael <binary>] [--tables-from <map.json>] --out <map.json>
//   node scripts/ael-map.mjs --inspect <inspect.json> [--check <check.json>] [--tables-from <map.json>] --out <map.json>
//
// With --repo it runs `ael inspect --all --json` and `ael check --json` there (AEL 0.3.0); with --inspect and
// --check it reads what those two printed. What becomes what:
//   a Component with no parent      a block, in the layer of the top folder it owns
//   a Component with a parent       a part of its parent's block, with its `owns` globs
//   a Flow                          a walkthrough, one step per Operation, at the symbol the operation is bound to
//   an `ael check` diagnostic       a walkthrough in the group «Rules broken», from the offending line to the forbidden block
// AEL's State names no tables, so the table groups are not in the spec: --tables-from copies them from a map
// archivision wrote itself (without it, archivision puts every table in «Other»).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) {
  const k = args[i];
  if (!/^--(repo|ael|inspect|check|tables-from|out)$/.test(k) || args[i + 1] === undefined) { console.error(`ael-map: bad argument ${k}`); process.exit(2); }
  opt[k.slice(2)] = args[++i];
}
if (!opt.out || (!opt.repo && !opt.inspect)) { console.error('ael-map: give --out, and --repo or --inspect (see the top of this file)'); process.exit(2); }

const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8'));
// `ael check` exits 1 when it finds something, and still prints its report
const ael = (...a) => { try { return execFileSync(opt.ael || 'ael', [...a, '--root', path.resolve(opt.repo)], { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, AEL_NO_DAEMON: '1' } }); }
  catch (e) { if (e.stdout && e.stdout.trim().startsWith('{')) return e.stdout; throw e; } };
const inspect = opt.inspect ? readJson(opt.inspect) : JSON.parse(ael('inspect', '--all', '--json'));
const check = opt.check ? readJson(opt.check) : opt.repo ? JSON.parse(ael('check', '--json', '--allow-spec-edit')) : { diagnostics: [] };

const ents = inspect.matches || [], of = kind => ents.filter(m => m.entity.key.kind === kind);
const body = m => Object.values(m.entity.body || {})[0] || {};
const comps = of('component').filter(m => !body(m).external), C = Object.fromEntries(comps.map(m => [m.entity.key.id, m]));
const title = id => (C[id] && C[id].entity.title) || id;
const kids = id => comps.filter(m => (body(m).parent || {}).id === id);
const top = id => { let c = C[id]; while (c && body(c).parent) c = C[body(c).parent.id]; return c ? c.entity.key.id : id; };
const owns = m => (m.impl_binding || {}).owns || [];
const hasState = new Set(of('state').map(m => (body(m).component || {}).id));
const decisions = Object.fromEntries(of('decision').map(m => [m.entity.key.id, m.entity]));

const kindOf = m => { const s = `${m.entity.key.id} ${m.entity.title || ''}`.toLowerCase();
  return /page|component|screen|view|\bui\b/.test(s) ? 'ui' : /api|route|handler|endpoint/.test(s) ? 'endpoint' : /action|middleware|gate/.test(s) ? 'gate'
    : hasState.has(m.entity.key.id) ? 'store' : 'process'; };
const names = l => (l || []).map(x => title(x.target.id)).join(', ');
const why = l => (l || []).flatMap(x => (x.per || []).map(p => decisions[p.id]).filter(Boolean).map(d => d.statement).concat(x.reason ? [x.reason] : []));
const tipOf = m => { const b = body(m), f = b.forbids || [];
  return [m.entity.statement, b.uses && b.uses.length ? `Uses ${names(b.uses)}.` : '', f.length ? `Must not depend on ${names(f)}. ${[...new Set(why(f))].join(' ')}` : ''].filter(Boolean).join(' '); };
const part = m => ({ id: m.entity.key.id, name: m.entity.title || m.entity.key.id, kind: kindOf(m), what: `${owns(m).length} glob${owns(m).length === 1 ? '' : 's'} in the AEL spec`, tip: tipOf(m), globs: owns(m) });

/* ---------- blocks and parts ---------- */
const layers = [], modules = [];
const layer = (id, name, tip) => { if (!layers.some(l => l.id === id)) layers.push({ id, name, blurb: '', tip }); return id; };
for (const m of comps.filter(m => !body(m).parent)) {
  const id = m.entity.key.id, ch = kids(id).filter(k => owns(k).length);
  if (!ch.length && !owns(m).length) continue;   // a component that owns nothing has nothing to draw
  const parts = ch.map(part);
  if (owns(m).length) parts.unshift({ ...part(m), id: 'code', name: ch.length ? 'Own files' : 'Code' });
  const folder = (owns(m)[0] || owns(ch[0])[0]).split('/')[0];
  const b = body(m), role = [ch.length ? `${ch.length} parts` : '', (b.uses || []).length ? `uses ${b.uses.length}` : '', (b.forbids || []).length ? `forbids ${b.forbids.length}` : ''].filter(Boolean).join(' · ');
  modules.push({ id, layer: layer(`ael-${folder}`, folder, `Components of the AEL spec that own files under ${folder}/.`), name: m.entity.title || id, short: m.entity.title || id,
    role: role || 'AEL component', tip: tipOf(m), zones: [{ name: ch.length ? 'Components' : 'Code', tip: 'As the AEL spec declares them.', parts: parts.map(p => p.id) }], parts });
}
for (const l of layers) l.blurb = `${modules.filter(m => m.layer === l.id).length} blocks`;
// where a component is on the map: its block, and its part in it
const at = id => { const m = modules.find(x => x.id === top(id)); if (!m) return null; const p = m.parts.find(x => x.id === id) || m.parts.find(x => x.id === 'code') || m.parts[0]; return { module: m.id, part: p.id }; };

/* ---------- flows: walkthroughs over the operations' anchors ---------- */
const ops = Object.fromEntries(of('operation').map(m => [m.entity.key.id, m]));
const journeys = [];
for (const f of of('flow')) {
  const steps = (body(f).steps || []).map(s => {
    const op = s.target.kind === 'operation' ? ops[s.target.id] : null, where = at(op ? body(op).component.id : s.target.id); if (!where) return null;
    const a = op && ((op.impl_binding || {}).code || []).find(c => c.kind === 'symbol');
    return { ...where, ...(a ? { symbol: a.name.split('::').pop(), ...(a.file ? { file: a.file } : {}) } : {}), note: s.action || (op ? op.entity.statement : '') };
  }).filter(Boolean);
  if (steps.length > 1) journeys.push({ name: f.entity.title || f.entity.key.id, group: 'AEL flows', caption: f.entity.statement || '', steps });
}

/* ---------- what `ael check` found: one walkthrough per broken rule and pair of components ---------- */
const broken = {}, skipped = [];
for (const d of check.diagnostics || []) {
  if (d.severity !== 'error' || !d.loc || !d.entity || d.entity.kind !== 'component') { if (d.severity === 'error') skipped.push(d); continue; }
  // the forbidden component is only in the message: "(component.a) imports `x` (component.b)"
  const to = ((d.message.match(/\(component\.([\w:]+)\)/g) || []).map(x => x.slice(11, -1)).filter(x => x !== d.entity.id))[0];
  const a = at(d.entity.id), b = to && at(to); if (!a || !b) { skipped.push(d); continue; }
  const k = `${d.rule}|${d.entity.id}|${to}`;
  (broken[k] = broken[k] || { rule: d.rule, from: d.entity.id, to, a, b, sites: [], why: (d.governing_decisions || []).map(g => `${g.statement} ${g.rationale || ''}`.trim()) }).sites.push(d.loc);
}
for (const v of Object.values(broken)) journeys.push({
  name: `✗ ${title(v.from)} → ${title(v.to)}`, group: 'Rules broken',
  caption: `${v.rule}: ${title(v.from)} must not depend on ${title(v.to)}, and ${v.sites.length} place${v.sites.length === 1 ? ' does' : 's do'}. ${v.why.join(' ')}`.trim(),
  steps: [...v.sites.map(s => ({ ...v.a, file: s.file, line: s.line, symbol: `${path.basename(s.file)}:${s.line}`, note: `imports ${title(v.to)} here` })), { ...v.b, note: `forbidden for ${title(v.from)}` }] });

const map = { generator: 'ael-map (prototype)', generated: new Date().toISOString(),
  intro: `${modules.length} blocks drawn from the AEL spec in .ael/: its components and the files they own, its flows as walkthroughs, and what ael check found as the walkthroughs under «Rules broken».`,
  layers, modules, ...(opt['tables-from'] ? { dbGroups: readJson(opt['tables-from']).dbGroups || [] } : {}), journeys };
fs.writeFileSync(opt.out, JSON.stringify(map, null, 1) + '\n');
console.log(`ael-map: ${modules.length} blocks · ${modules.reduce((n, m) => n + m.parts.length, 0)} parts · ${journeys.filter(j => j.group === 'AEL flows').length} flows · ${Object.keys(broken).length} broken rules (${Object.values(broken).reduce((n, v) => n + v.sites.length, 0)} sites)${skipped.length ? ` · ${skipped.length} errors not placed` : ''} → ${opt.out}`);
