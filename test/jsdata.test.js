'use strict';
// JavaScript data layers besides Prisma (lib/repo/scan/jsdata.js): Drizzle tables, TypeORM entities and Sequelize
// models are resources, with their relations, and the calls on them data uses, each tied to its table through the
// imports. Look-alikes are none: a pgTable or an @Entity imported from somewhere else, a Set's delete, an array's find.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const { scanRepo, autoMap, buildRepo, writePage, validateScan } = require('../lib');

const FIX = path.join(__dirname, 'fixtures', 'js-data');
let S;
test.before(() => { S = scanRepo(FIX, {}); });

test('js data: tables, entities and models, each with its declaration, fields and relations', () => {
  assert.deepEqual(validateScan(S), []);
  const R = id => { const r = S.resources[id]; return r && [r.store, r.name, r.file, r.line, r.end, r.fields, r.rel]; };
  assert.deepEqual(R('drizzle:jd:users'), ['drizzle', 'users', 'src/db/schema.ts', 2, 5, 2, []]);
  assert.deepEqual(R('drizzle:jd:posts'), ['drizzle', 'posts', 'src/db/schema.ts', 6, 9, 2, ['drizzle:jd:users']]);
  assert.deepEqual(R('drizzle:jd:audit_log'), ['drizzle', 'audit_log', 'src/db/schema.ts', 10, 10, 1, []], 'a table no code uses is on the map');
  assert.deepEqual(R('typeorm:jd:Order'), ['typeorm', 'Order', 'src/entities/order.ts', 3, 8, 3, ['typeorm:jd:Customer']]);
  assert.deepEqual(R('typeorm:jd:Customer'), ['typeorm', 'Customer', 'src/entities/customer.ts', 2, 6, 2, []]);
  assert.deepEqual(R('sequelize:jd:Invoice'), ['sequelize', 'Invoice', 'src/seq/db.ts', 3, 3, 2, []]);
  assert.deepEqual(R('sequelize:jd:Refund'), ['sequelize', 'Refund', 'src/seq/db.ts', 4, 4, 0, []]);
  assert.deepEqual(Object.keys(S.resources).sort(), ['drizzle:jd:audit_log', 'drizzle:jd:posts', 'drizzle:jd:users', 'sequelize:jd:Invoice', 'sequelize:jd:Refund', 'typeorm:jd:Customer', 'typeorm:jd:Order'],
    'pgTable and @Entity from a module of the repo\'s own are not Drizzle or TypeORM');
  assert.ok(S.adapters.some(a => a.name === 'jsdata'));
});

test('js data: every read and write, through namespaces, joins, the relational API, repositories and models', () => {
  const D = S.data.map(d => `${d.from} ${d.op} ${d.resource.split(':').slice(1).join(':')}${d.n > 1 ? ` ×${d.n}` : ''}`).sort();
  assert.deepEqual(D, [
    'src/orders.ts#OrderService read jd:Customer',      // a Repository<Customer> field
    'src/orders.ts#OrderService rw jd:Order ×2',        // @InjectRepository(Order): find, then save
    'src/orders.ts#activeRecord read jd:Order',         // Order.findBy(…): the entity's own static method
    'src/orders.ts#viaDataSource read jd:Customer',     // const repo = ds.getRepository(Customer); repo.count()
    'src/orders.ts#viaManager write jd:Order',          // manager.delete(Order, …)
    'src/posts.ts#addPost write jd:posts',              // db.insert(s.posts), through a namespace import
    'src/posts.ts#allUsers read jd:users',              // db.query.users.findMany()
    'src/posts.ts#postsWithAuthors read jd:posts',      // .from(s.posts)
    'src/posts.ts#postsWithAuthors read jd:users',      // .innerJoin(users, …)
    'src/posts.ts#renameUser write jd:users',           // db.update(users)
    'src/seq/use.ts#refund write jd:Invoice',           // Invoice.update(…), a sequelize.define model
    'src/seq/use.ts#refund write jd:Refund',            // Refund.create(…), a class that extends Model
    'src/seq/use.ts#unpaid read jd:Invoice',
  ]);
  assert.ok(S.data.every(d => d.status === 'inferred' && ['drizzle', 'typeorm', 'sequelize'].includes(d.prov)));
  assert.ok(!S.data.some(d => d.from.startsWith('src/lookalike.ts')), 'a Set\'s delete, an array\'s find and an insert on a plain object are no data use');
});

test('js data: the map gets a data rail of them, and the page links each use and table to its line', () => {
  const B = buildRepo(autoMap(S), S);
  assert.equal(B.ATLAS.groups.reduce((a, g) => a + g.models.length, 0), 7);
  assert.deepEqual(B.warnings, []);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'archivision-jsdata-')), page = path.join(dir, 'jd.html');
  try {
    writePage(B, 'js data', page);
    const c = spawnSync(process.execPath, [path.join(__dirname, 'check-page.mjs'), page], { encoding: 'utf8', timeout: 180e3 });
    assert.equal(c.status, 0, c.stdout.slice(-3000) + c.stderr);
    assert.match(c.stdout, /FAIL none/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
