'use strict';
// Brings a saved map up to date with the code and keeps what people changed in it: names, words, ids, which part
// holds which files, zones, table groups and walkthroughs stay as they are. What the code no longer has goes (a glob
// that matches nothing, a part or block left with no files, a model no schema has, a walkthrough whose steps are
// gone), and what the code gained comes in where a fresh map (automap, on the same scan) puts it:
// - a new file joins the saved block that holds most of the files the fresh map groups it with, in the saved part that
//   holds most of its fresh part's files, else a saved part of the same kind, else a new part like the fresh one;
// - files whose fresh block shares no file with the saved map (a new package, a new feature) come in as that block;
// - a new model joins the saved table group of the fresh group's id, else comes in as the fresh group.
// Every change is listed, in words a person reads.
const { facts } = require('./facts');
const { autoMap } = require('./automap');
const { matchers, partOf, globOf } = require('./globs');

/**
 * @param {object} saved  the map as it was saved (by an earlier run, by hand or by an LLM)
 * @param {object} S      the scan of the repo now (scanRepo)
 * @param {object} [fresh]  the map automap would write now; made from S when not given
 * @returns {{map: object, changes: string[], summary: string}}
 */
function refreshMap(saved, S, fresh = autoMap(S)) {
  const X = facts(S), FILES = X.srcFiles, ALL = Object.keys(X.files);
  const map = JSON.parse(JSON.stringify(saved)), changes = [];
  map.modules = map.modules || []; map.layers = map.layers || [];
  const uniqueId = (want, taken) => { let id = want, n = 1; while (taken.has(id)) id = `${want}-${++n}`; taken.add(id); return id; };
  const by = (a, f) => a.reduce((o, x) => ((o[f(x)] = o[f(x)] || []).push(x), o), Object.create(null));

  /* ---------- 1. what the code no longer has ---------- */
  for (const m of map.modules) for (const p of m.parts || []) {
    const keep = (p.globs || []).filter(g => { const re = globOf(g); return ALL.some(f => re.test(f)); });
    for (const g of (p.globs || []).filter(g => !keep.includes(g))) changes.push(`dropped glob ${g} from ${m.id}/${p.id}: it matches no file`);
    p.globs = keep;
  }
  // parts that take no source file (an earlier part's globs may take all of theirs), then blocks with no parts left
  {
    const take = partOf(matchers(map)), held = new Set(FILES.map(take).filter(Boolean));
    for (const m of map.modules) {
      const gone = (m.parts || []).filter(p => !held.has(`${m.id}/${p.id}`));
      for (const p of gone) changes.push(`dropped part ${m.id}/${p.id} («${p.name}»): it holds no file`);
      m.parts = (m.parts || []).filter(p => !gone.includes(p));
      m.zones = (m.zones || []).map(z => ({ ...z, parts: (z.parts || []).filter(id => m.parts.some(p => p.id === id)) })).filter(z => z.parts.length);
    }
    for (const m of map.modules.filter(m => !m.parts.length)) changes.push(`dropped block ${m.id} («${m.name}»): it holds no file`);
    map.modules = map.modules.filter(m => m.parts.length);
  }

  /* ---------- 2. what the code gained: files no glob of the saved map takes ---------- */
  const savedOf = partOf(matchers(map)), freshOf = partOf(matchers(fresh));
  const fresh_ = { mod: new Map(fresh.modules.map(m => [m.id, m])) };
  const isNew = FILES.filter(f => !savedOf(f));
  // each fresh block: the saved block that holds most of its files that the saved map places, if any
  const target = new Map();
  for (const [fm, fs_] of Object.entries(by(FILES.filter(freshOf), f => freshOf(f).split('/')[0]))) {
    const tally = by(fs_.filter(savedOf), f => savedOf(f).split('/')[0]), best = Object.entries(tally).sort((a, b) => b[1].length - a[1].length)[0];
    target.set(fm, best ? best[0] : null);
  }
  const modIds = new Set(map.modules.map(m => m.id)), layerIds = new Set(map.layers.map(l => l.id));
  const added = new Map();   // fresh block id -> the block brought in for it
  const goesTo = new Map();  // saved or new part (the object) -> [its block, the new files]
  const put = (m, p, f) => { if (!goesTo.has(p)) goesTo.set(p, [m, []]); goesTo.get(p)[1].push(f); };
  const unplaced = [];
  for (const f of isNew) {
    const fk = freshOf(f); if (!fk) { unplaced.push(f); continue; }
    const [fmId, fpId] = fk.split('/'), FM = fresh_.mod.get(fmId), FP = FM.parts.find(p => p.id === fpId), tid = target.get(fmId);
    if (tid) {
      const m = map.modules.find(x => x.id === tid);
      // the saved part that holds most of the fresh part's other files, else one of the same kind, else a new part
      const others = FILES.filter(x => freshOf(x) === fk && savedOf(x) && savedOf(x).startsWith(tid + '/'));
      const most = Object.entries(by(others, x => savedOf(x).split('/')[1])).sort((a, b) => b[1].length - a[1].length)[0];
      let p = most ? m.parts.find(x => x.id === most[0]) : m.parts.find(x => x.kind === FP.kind);
      if (!p) {
        const fz = (FM.zones || []).find(z => z.parts.includes(FP.id));
        p = { ...FP, id: uniqueId(FP.id, new Set(m.parts.map(x => x.id))), globs: [] };
        m.parts.push(p);
        const zn = fz ? fz.name : 'Other', z = m.zones.find(x => x.name === zn);
        if (z) z.parts.push(p.id); else m.zones.push({ name: zn, ...(fz && fz.tip ? { tip: fz.tip } : {}), parts: [p.id] });
        changes.push(`added part ${m.id}/${p.id} («${p.name}») for new files`);
      }
      put(m, p, f);
    } else {
      // a block of the fresh map that shares no file with the saved one: it comes in whole, with its new files only
      let m = added.get(fmId);
      if (!m) {
        const fl = (fresh.layers || []).find(l => l.id === FM.layer);
        if (fl && !layerIds.has(fl.id)) { map.layers.push(JSON.parse(JSON.stringify(fl))); layerIds.add(fl.id); changes.push(`added area ${fl.id} («${fl.name}»)`); }
        m = { ...JSON.parse(JSON.stringify(FM)), id: uniqueId(FM.id, modIds), parts: FM.parts.map(p => ({ ...p, globs: [] })) };
        map.modules.push(m); added.set(fmId, m);
      }
      put(m, m.parts.find(p => p.id === fpId), f);
    }
  }
  // the globs for each part's new files: a whole folder when every file in it is new and goes to that part
  for (const [p, [m, fs_]] of goesTo) {
    const mine = new Set(fs_), done = [];
    const dirs = [...new Set(fs_.flatMap(f => { const d = f.split('/'), o = []; for (let i = 1; i < d.length; i++) o.push(d.slice(0, i).join('/')); return o; }))].sort((a, b) => a.split('/').length - b.split('/').length);
    for (const d of dirs) {
      if (done.some(x => d.startsWith(x + '/'))) continue;
      const under = ALL.filter(f => f.startsWith(d + '/'));
      if (under.length >= 2 && under.filter(f => FILES.includes(f)).every(f => mine.has(f)) && under.every(f => !savedOf(f))) done.push(d);
    }
    const globs = [...done.map(d => `${d}/**`), ...fs_.filter(f => !done.some(d => f.startsWith(d + '/')))];
    p.globs = [...(p.globs || []), ...globs];
    if (![...added.values()].includes(m)) changes.push(`placed ${fs_.length} new file${fs_.length === 1 ? '' : 's'} in ${m.id}/${p.id}: ${globs.slice(0, 4).join(', ')}${globs.length > 4 ? ` +${globs.length - 4}` : ''}`);
  }
  // the blocks brought in: only their parts that took files, and the zones of those
  for (const m of added.values()) {
    m.parts = m.parts.filter(p => p.globs.length);
    m.zones = (m.zones || []).map(z => ({ ...z, parts: z.parts.filter(id => m.parts.some(p => p.id === id)) })).filter(z => z.parts.length);
    const n = m.parts.reduce((a, p) => a + (goesTo.get(p) || [0, []])[1].length, 0);
    changes.push(`added block ${m.id} («${m.name}») with ${n} new file${n === 1 ? '' : 's'} in ${m.parts.length} part${m.parts.length === 1 ? '' : 's'}`);
  }
  if (unplaced.length) changes.push(`${unplaced.length} new file${unplaced.length === 1 ? '' : 's'} the fresh map does not place either: ${unplaced.slice(0, 5).join(', ')}${unplaced.length > 5 ? ` +${unplaced.length - 5}` : ''}`);

  /* ---------- 3. table groups ---------- */
  const groups = (map.dbGroups || []).map(g => ({ ...g, models: [...(g.models || [])] })), seen = new Set();
  for (const g of groups) {
    const gone = g.models.filter(x => !X.models[x]);
    if (gone.length) changes.push(`dropped from table group ${g.id}: ${gone.join(', ')} (no longer in the code)`);
    g.models = g.models.filter(x => X.models[x]);
    for (const x of g.models) seen.add(x);
  }
  for (const g of groups.filter(g => !g.models.length && (saved.dbGroups || []).find(s => s.id === g.id && (s.models || []).length))) changes.push(`dropped table group ${g.id} («${g.name}»): its models are gone`);
  const kept = groups.filter(g => g.models.length || !(saved.dbGroups || []).find(s => s.id === g.id && (s.models || []).length));
  const newModels = Object.keys(X.models).filter(x => !seen.has(x));
  for (const x of newModels) {
    const fg = (fresh.dbGroups || []).find(g => (g.models || []).includes(x)) || { id: 'other', name: 'Other', tip: 'Models not placed in a group.' };
    let g = kept.find(k => k.id === fg.id);
    if (!g) { g = { id: fg.id, name: fg.name, ...(fg.tip ? { tip: fg.tip } : {}), models: [] }; kept.push(g); changes.push(`added table group ${g.id} («${g.name}»)`); }
    g.models.push(x); changes.push(`added ${x} to table group ${g.id}`);
  }
  if (map.dbGroups || kept.length) map.dbGroups = kept;

  /* ---------- 4. walkthroughs: kept while every step still names a block, a part and code that exist ---------- */
  const stepOk = s => {
    const m = map.modules.find(x => x.id === s.module); if (!m) return false;
    if (s.part && !m.parts.some(p => p.id === s.part)) return false;
    if (!s.symbol) return true;
    if (s.file && (X.syms(s.file).some(y => y.name === s.symbol) || X.member(s.file, s.symbol))) return true;
    return ALL.filter(f => X.syms(f).some(y => y.name === s.symbol)).length === 1;
  };
  const freshJ = new Map((fresh.journeys || []).map(j => [j.name, j]));
  const journeys = [];
  for (const j of map.journeys || []) {
    if ((j.steps || []).every(stepOk)) { journeys.push(j); continue; }
    const r = freshJ.get(j.name);
    if (r && r.steps.every(stepOk)) { journeys.push(r); changes.push(`walkthrough «${j.name}»: its steps no longer match the code, replaced by the one the code gives now`); }
    else changes.push(`dropped walkthrough «${j.name}»: its steps no longer match the code`);
  }
  if (map.journeys) map.journeys = journeys;

  // the areas no block is in any more
  const usedL = new Set(map.modules.map(m => m.layer));
  for (const l of map.layers.filter(l => !usedL.has(l.id) && (saved.layers || []).some(s => s.id === l.id))) changes.push(`dropped area ${l.id} («${l.name}»): no block is in it`);
  map.layers = map.layers.filter(l => usedL.has(l.id));
  map.commit = S.repo.sha; map.refreshed = new Date().toISOString();
  const nNew = isNew.length - unplaced.length;
  const summary = changes.length ? `refreshed: ${nNew} new file${nNew === 1 ? '' : 's'} placed, ${changes.length} change${changes.length === 1 ? '' : 's'}` : 'refreshed: the map already fits the code';
  return { map, changes, summary };
}

module.exports = { refreshMap };
