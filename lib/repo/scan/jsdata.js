'use strict';
// JavaScript and TypeScript data layers besides Prisma: Drizzle tables, TypeORM entities and Sequelize models become
// resources, and the calls that read or write them data uses. Read while the TypeScript adapter walks each file (a
// hook, like Prisma), with its checker: a library is known by what the code imports from it, never by a name alone,
// and a call is tied to a table, an entity or a model only when its argument or its receiver resolves, through the
// imports, to that declaration in the repo.
// - Drizzle: `const users = pgTable('users', {…})` (mysqlTable, sqliteTable…, imported from drizzle-orm/*-core) is
//   a table, and its columns' `.references(() => other.id)` its relations. `db.insert(users)`, `.update(users)` and
//   `.delete(users)` write it; `.from(users)` and the joins read it. `db.query.users.findMany()` (the relational API)
//   reads the one table declared under that name, when only one is.
// - TypeORM: a class decorated with @Entity() (from typeorm) is an entity, its relations from @ManyToOne(() => X)
//   and the like. A repository of it is `x.getRepository(E)`, a value or field whose type is Repository<E>, or a
//   parameter or field decorated with @InjectRepository(E); its find…/count… read, and save, insert, update, delete,
//   remove… write. So do the entity's own static methods (Active Record), and an entity manager's methods given the
//   entity first (`manager.save(E, …)`).
// - Sequelize: a class that extends Model (from sequelize or sequelize-typescript) is a model, and so is
//   `const User = sequelize.define('User', …)` on an instance made with `new Sequelize(…)`; findAll, findOne, count…
//   read, and create, update, destroy, upsert… write.
// A call is recognised by its shape and what it resolves to, not by a checked type: each use is inferred.
const NAME = 'jsdata', VERSION = '1';

const DRIZZLE_MOD = /^drizzle-orm\/(pg|mysql|sqlite|singlestore|gel)-core$/, DRIZZLE_TABLE = /^(pgTable|mysqlTable|sqliteTable|singlestoreTable|gelTable)$/;
const DRIZZLE_W = new Set(['insert', 'update', 'delete']), DRIZZLE_R = new Set(['from', 'innerJoin', 'leftJoin', 'rightJoin', 'fullJoin', 'crossJoin']);
const DRIZZLE_Q = new Set(['findMany', 'findFirst']);
const TYPEORM_OPS = {
  find: 'r', findOne: 'r', findBy: 'r', findOneBy: 'r', findAndCount: 'r', findAndCountBy: 'r', findOneOrFail: 'r', findOneByOrFail: 'r', findByIds: 'r',
  count: 'r', countBy: 'r', exist: 'r', exists: 'r', existsBy: 'r', sum: 'r', average: 'r', minimum: 'r', maximum: 'r', preload: 'r',
  save: 'w', insert: 'w', update: 'w', upsert: 'w', delete: 'w', remove: 'w', softDelete: 'w', softRemove: 'w', restore: 'w', recover: 'w', increment: 'w', decrement: 'w', clear: 'w',
};
const TYPEORM_REL = /^(OneToOne|OneToMany|ManyToOne|ManyToMany)$/;
const SEQUELIZE_MOD = /^sequelize(-typescript)?$/;
const SEQUELIZE_OPS = {
  findAll: 'r', findOne: 'r', findByPk: 'r', findAndCountAll: 'r', count: 'r', max: 'r', min: 'r', sum: 'r', aggregate: 'r',
  findOrCreate: 'rw', create: 'w', bulkCreate: 'w', update: 'w', destroy: 'w', upsert: 'w', increment: 'w', decrement: 'w', restore: 'w', truncate: 'w',
};

// D: what discover found (its pkgOf)
function jsdataAdapter(D) {
  const t0 = Date.now();
  const pkgOf = p => (D.pkgOf ? D.pkgOf(p) : D.pkg) || null;
  const resources = {}, DATA = new Map(), MEMO = new Map(), counts = {};
  const count = k => { counts[k] = (counts[k] || 0) + 1; };
  let ms = Date.now() - t0;

  // what an identifier is imported as: [module, the name it has there] (`* as x` gives the name after it), else null
  function importOf(ts, checker, e) {
    let id = e, prop = null;
    if (ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression)) { id = e.expression; prop = e.name.text; }
    if (!ts.isIdentifier(id)) return null;
    let sym = null; try { sym = checker.getSymbolAtLocation(id); } catch { return null; }
    const d = sym && (sym.declarations || [])[0]; if (!d) return null;
    const modOf = n => { while (n && !ts.isImportDeclaration(n) && !ts.isSourceFile(n)) n = n.parent; return n && ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier) ? n.moduleSpecifier.text : null; };
    if (ts.isImportSpecifier(d) && !prop) return [modOf(d), (d.propertyName || d.name).text];
    if (ts.isNamespaceImport(d) && prop) return [modOf(d), prop];
    // const { pgTable } = require('drizzle-orm/pg-core')
    if (ts.isBindingElement(d) && !prop) {
      let v = d.parent; while (v && !ts.isVariableDeclaration(v)) v = v.parent;
      const init = v && v.initializer;
      if (init && ts.isCallExpression(init) && ts.isIdentifier(init.expression) && init.expression.text === 'require' && init.arguments[0] && ts.isStringLiteral(init.arguments[0]))
        return [init.arguments[0].text, (d.propertyName && ts.isIdentifier(d.propertyName) ? d.propertyName : d.name).text];
    }
    return null;
  }
  const decorators = (ts, n) => (ts.canHaveDecorators && ts.canHaveDecorators(n) ? ts.getDecorators(n) || [] : n.decorators || []);
  // a decorator's call and what it is imported as
  const decoCall = (ts, checker, dec) => { const c = dec.expression; if (!ts.isCallExpression(c)) return null; const im = importOf(ts, checker, c.expression); return im ? { im, args: c.arguments } : null; };
  const lineOf = (n, sf) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const endOf = (n, sf) => sf.getLineAndCharacterOfPosition(n.getEnd()).line + 1;
  // an arrow `() => X` or `() => X.y`: the X
  const arrowTarget = (ts, a) => { if (!a || !ts.isArrowFunction(a) || !a.body || ts.isBlock(a.body)) return null; let b = a.body; while (ts.isPropertyAccessExpression(b)) b = b.expression; return ts.isIdentifier(b) ? b : null; };

  // the resource a declaration is (a Drizzle table, a TypeORM entity, a Sequelize model), or null; read once per
  // declaration, by its file and position, in whichever program reaches it first
  function resourceOf(ts, ctx, d) {
    if (!d) return null;
    const sf = d.getSourceFile(), file = ctx.rel(sf.fileName);
    if (!file || file.startsWith('..') || /(^|\/)node_modules\//.test(file)) return null;
    const key = `${file}:${d.pos}`;
    if (MEMO.has(key)) return MEMO.get(key);
    MEMO.set(key, null);   // a declaration that refers to itself while it is read is none
    const res = readDecl(ts, ctx, d, sf, file);
    MEMO.set(key, res);
    if (res && !resources[res.id]) resources[res.id] = res.r;
    if (res && res.rels) {
      const ids = res.rels.map(x => { const t = resourceOf(ts, ctx, ctx.resolve(x)); return t && t.id !== res.id ? t.id : null; }).filter(Boolean);
      resources[res.id].rel = [...new Set([...resources[res.id].rel, ...ids])];
    }
    return res;
  }
  function readDecl(ts, ctx, d, sf, file) {
    const checker = ctx.checker, pkg = pkgOf(file), mk = (store, name, fields, prov) => ({ id: `${store}:${pkg || '.'}:${name}`, r: { store, kind: 'table', name, pkg, file, line: lineOf(d, sf), end: endOf(d, sf), fields, rel: [], prov: prov || NAME, status: 'exact' } });
    // Drizzle: const users = pgTable('users', { … })
    if (ts.isVariableDeclaration(d) && d.initializer && ts.isCallExpression(d.initializer) && ts.isIdentifier(d.name)) {
      const c = d.initializer, im = importOf(ts, checker, c.expression);
      if (im && DRIZZLE_MOD.test(im[0]) && DRIZZLE_TABLE.test(im[1]) && c.arguments[0] && ts.isStringLiteralLike(c.arguments[0])) {
        let cols = c.arguments[1]; if (cols && ts.isArrowFunction(cols) && !ts.isBlock(cols.body)) cols = ts.isParenthesizedExpression(cols.body) ? cols.body.expression : cols.body;
        const props = cols && ts.isObjectLiteralExpression(cols) ? cols.properties : [], rels = [];
        const walk = n => { if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'references') { const t = arrowTarget(ts, n.arguments[0]); if (t) rels.push(t); } ts.forEachChild(n, walk); };
        if (cols) walk(cols);
        const res = mk('drizzle', c.arguments[0].text, props.length, 'drizzle');
        res.varName = d.name.text; res.rels = rels; return res;
      }
      // Sequelize: const User = sequelize.define('User', { … }), on an instance of Sequelize
      if (ts.isPropertyAccessExpression(c.expression) && c.expression.name.text === 'define' && c.arguments[0] && ts.isStringLiteralLike(c.arguments[0])) {
        const inst = ctx.resolve(ts.isIdentifier(c.expression.expression) ? c.expression.expression : ts.isPropertyAccessExpression(c.expression.expression) ? c.expression.expression.name : null);
        const ni = inst && ts.isVariableDeclaration(inst) && inst.initializer && ts.isNewExpression(inst.initializer) ? inst.initializer : null, im2 = ni && importOf(ts, checker, ni.expression);
        if (im2 && SEQUELIZE_MOD.test(im2[0]) && im2[1] === 'Sequelize') { const a = c.arguments[1]; return mk('sequelize', c.arguments[0].text, a && ts.isObjectLiteralExpression(a) ? a.properties.length : 0, 'sequelize'); }
      }
      return null;
    }
    if (ts.isClassDeclaration(d) && d.name) {
      // TypeORM: @Entity() class Order { … }
      if (decorators(ts, d).some(x => { const k = decoCall(ts, checker, x); return k && k.im[0] === 'typeorm' && k.im[1] === 'Entity'; })) {
        let fields = 0; const rels = [];
        for (const m of d.members) {
          const ds = decorators(ts, m).map(x => decoCall(ts, checker, x)).filter(k => k && k.im[0] === 'typeorm');
          if (ds.some(k => /Column$/.test(k.im[1]))) fields++;
          for (const k of ds.filter(k => TYPEORM_REL.test(k.im[1]))) { fields++; const t = arrowTarget(ts, k.args[0]); if (t) rels.push(t); }
        }
        const res = mk('typeorm', d.name.text, fields, 'typeorm'); res.rels = rels; return res;
      }
      // Sequelize: class User extends Model { … }
      const ext = (d.heritageClauses || []).find(h => h.token === ts.SyntaxKind.ExtendsKeyword), base = ext && ext.types[0] && ext.types[0].expression;
      const im = base && importOf(ts, checker, base);
      if (im && SEQUELIZE_MOD.test(im[0]) && im[1] === 'Model') {
        const fields = d.members.filter(m => decorators(ts, m).some(x => { const k = decoCall(ts, checker, x) || (ts.isIdentifier(x.expression) ? { im: importOf(ts, checker, x.expression) } : null); return k && k.im && SEQUELIZE_MOD.test(k.im[0]) && /Column$/.test(k.im[1]); })).length;
        return mk('sequelize', d.name.text, fields, 'sequelize');
      }
    }
    return null;
  }
  const declOf = (ts, ctx, e) => { e = e && unwrap(ts, e); if (!e) return null; return ctx.resolve(ts.isPropertyAccessExpression(e) ? e.name : e); };
  const unwrap = (ts, e) => { while (e && (ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e) || ts.isAsExpression(e) || ts.isAwaitExpression(e))) e = e.expression; return e; };
  const tableAt = (ts, ctx, e, store) => { const r = resourceOf(ts, ctx, declOf(ts, ctx, e)); return r && (!store || store.includes(r.r.store)) ? r : null; };

  // the entity a TypeORM repository value stands for: getRepository(E), Repository<E>, @InjectRepository(E)
  function repoEntity(ts, ctx, recv) {
    recv = unwrap(ts, recv);
    const getRepo = c => (ts.isCallExpression(c) && ts.isPropertyAccessExpression(c.expression) && /^get(Tree|Mongo)?Repository$/.test(c.expression.name.text) || ts.isCallExpression(c) && ts.isIdentifier(c.expression) && /^get(Tree|Mongo)?Repository$/.test(c.expression.text)) ? c.arguments[0] : null;
    if (ts.isCallExpression(recv)) return getRepo(recv) ? tableAt(ts, ctx, getRepo(recv), ['typeorm']) : null;
    const d = declOf(ts, ctx, recv); if (!d) return null;
    if (ts.isVariableDeclaration(d) && d.initializer && getRepo(unwrap(ts, d.initializer))) return tableAt(ts, ctx, getRepo(unwrap(ts, d.initializer)), ['typeorm']);
    if (ts.isVariableDeclaration(d) || ts.isPropertyDeclaration(d) || ts.isParameter(d)) {
      for (const x of decorators(ts, d)) { const k = decoCall(ts, ctx.checker, x); if (k && /^@nestjs\/typeorm$/.test(k.im[0]) && k.im[1] === 'InjectRepository' && k.args[0]) return tableAt(ts, ctx, k.args[0], ['typeorm']); }
      const t = d.type;
      if (t && ts.isTypeReferenceNode(t) && t.typeArguments && t.typeArguments.length === 1 && /Repository$/.test(t.typeName.getText()) && ts.isTypeReferenceNode(t.typeArguments[0])) {
        const im = importOf(ts, ctx.checker, ts.isIdentifier(t.typeName) ? t.typeName : t.typeName.right);
        const tn = t.typeArguments[0].typeName;
        if (im && im[0] === 'typeorm') return resourceOf(ts, ctx, ctx.resolve(ts.isIdentifier(tn) ? tn : tn.right));
      }
    }
    return null;
  }

  const use = (ctx, node, res, op) => {
    const from = ctx.from(node), k = `${from}|${res.id}`, site = ctx.site(node), e = DATA.get(k), w = op.includes('w'), r = op.includes('r');
    if (e) { e.n++; e.sites.push(site); e.w = e.w || w; e.r = e.r || r; e.prov.add(res.r.store); }
    else DATA.set(k, { from, resource: res.id, sites: [site], n: 1, r, w, prov: new Set([res.r.store]) });
  };

  // called by the TypeScript adapter for every node
  function onNode(ts, node, ctx) {
    const t = Date.now();
    try { visit(ts, node, ctx); } finally { ms += Date.now() - t; }
  }
  function visit(ts, node, ctx) {
    // declarations are read as they are walked, so a table no code uses is still on the map
    if (ts.isVariableDeclaration(node) && node.initializer && ts.isCallExpression(node.initializer) || ts.isClassDeclaration(node) && node.name) { resourceOf(ts, ctx, node); return; }
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return;
    const m = node.expression.name.text, recv = node.expression.expression, a0 = node.arguments[0];
    // Drizzle: db.insert(users) … / db.select().from(users) …
    if ((DRIZZLE_W.has(m) || DRIZZLE_R.has(m)) && a0) { const r = tableAt(ts, ctx, a0, ['drizzle']); if (r) return use(ctx, node, r, DRIZZLE_W.has(m) ? 'w' : 'r'); }
    // Drizzle's relational API: db.query.users.findMany()
    if (DRIZZLE_Q.has(m) && ts.isPropertyAccessExpression(recv) && ts.isPropertyAccessExpression(recv.expression) && recv.expression.name.text === 'query') {
      const name = recv.name.text, hits = [...MEMO.values()].filter(x => x && x.r.store === 'drizzle' && x.varName === name);
      if (hits.length === 1) return use(ctx, node, hits[0], 'r');
      if (hits.length > 1) count('drizzle-query-ambiguous'); else pending.push({ name, node, ctx: { from: ctx.from(node), site: ctx.site(node) } });
      return;
    }
    const top = TYPEORM_OPS[m], sop = SEQUELIZE_OPS[m];
    if (!top && !sop) return;
    // a model or an entity itself: User.findAll(), Order.save()
    const self = tableAt(ts, ctx, recv, ['typeorm', 'sequelize']);
    if (self) { const op = self.r.store === 'typeorm' ? top : sop; if (op) return use(ctx, node, self, op); return; }
    if (top) {
      const ent = repoEntity(ts, ctx, recv);
      if (ent) return use(ctx, node, ent, top);
      // an entity manager, given the entity first: manager.save(Order, …)
      if (a0) { const r = tableAt(ts, ctx, a0, ['typeorm']); if (r) return use(ctx, node, r, top); }
    }
  }
  // relational queries seen before their table was read: matched once every file is walked
  const pending = [];
  function data() {
    for (const p of pending.splice(0)) {
      const hits = [...MEMO.values()].filter(x => x && x.r.store === 'drizzle' && x.varName === p.name);
      if (hits.length === 1) use({ from: () => p.ctx.from, site: () => p.ctx.site }, p.node, hits[0], 'r');
      else count(hits.length ? 'drizzle-query-ambiguous' : 'drizzle-query-unknown');
    }
    return [...DATA.values()].map(({ r, w, prov, ...d }) => ({ ...d, op: r && w ? 'rw' : w ? 'write' : 'read', status: 'inferred', prov: [...prov].join('+') }));
  }
  const info = () => ({ name: NAME, version: VERSION, files: new Set(Object.values(resources).map(r => r.file)).size, facts: Object.keys(resources).length + DATA.size, ms });
  return { name: NAME, resources, onNode, data, info, unresolved: () => ({ ...counts }) };
}

module.exports = { jsdataAdapter };
