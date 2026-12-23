import assert from 'node:assert/strict'
import { buildSync } from 'esbuild'

const load = file => import('data:text/javascript,' + encodeURIComponent(buildSync({ entryPoints: [file], bundle: true, format: 'esm', write: false }).outputFiles[0].text))
const { merge, flatten, branch, matcher, bury } = await load('src/model.ts')
const { parse, serialize } = await load('src/files.ts')

const mark = (id, at, more = {}) => ({ id, url: `https://x.test/${id}`, title: id, note: '', tags: [], collectionId: null, favorite: false, createdAt: 1, updatedAt: at, trashedAt: null, ...more })
const col = (id, title, parentId = null, updatedAt = 1) => ({ id, title, parentId, updatedAt })
const data = (bookmarks, collections = []) => ({ bookmarks, collections })
const apply = (local, incoming, foreign = false) => {
  const { changes } = merge(local, incoming, foreign), over = (a, b) => [...new Map([...a, ...b].map(r => [r.id, r])).values()]
  return data(over(local.bookmarks, changes.bookmarks), over(local.collections, changes.collections))
}
const alive = d => d.bookmarks.filter(b => !b.purged)
const sorted = d => JSON.stringify([d.bookmarks, d.collections].map(l => l.map(r => JSON.stringify(Object.entries(r).sort())).sort()))
const tests = {
  'later edit wins, whichever way the file travels'() {
    const a = data([mark('1', 5, { title: 'new' })]), b = data([mark('1', 3, { title: 'old' })])
    assert.equal(apply(a, b).bookmarks[0].title, 'new')
    assert.equal(apply(b, a).bookmarks[0].title, 'new')
  },
  'an old file cannot bring back a permanent delete, a later edit can'() {
    const gone = data([bury('1', 5)])
    assert.equal(alive(apply(gone, data([mark('1', 3)]))).length, 0)
    assert.equal(alive(apply(data([mark('1', 3)]), gone)).length, 0)
    assert.equal(alive(apply(gone, data([mark('1', 9)]))).length, 1)
  },
  'same page and folder made on two devices converge'() {
    const a = data([mark('a', 2, { url: 'https://p.test/', collectionId: 'ca' })], [col('ca', 'Work'), col('ka', 'Sub', 'ca')])
    const b = data([mark('b', 4, { url: 'https://p.test', title: 'mine', collectionId: 'kb' })], [col('cb', 'work'), col('kb', 'Sub', 'cb')])
    let x = apply(a, b), y = apply(b, x)
    x = apply(x, y)
    for (const d of [x, y]) {
      assert.deepEqual(alive(d).map(m => [m.id, m.title, m.collectionId]), [['a', 'mine', 'ka']])
      assert.deepEqual(d.collections.filter(c => !c.purged).map(c => c.id).sort(), ['ca', 'ka'])
    }
    assert.equal(sorted(x), sorted(y))
  },
  'importing the same file twice changes nothing'() {
    const a = data([mark('z', 1)], [col('c', 'One')])
    const file = data([mark('a', 2, { url: 'https://x.test/z', collectionId: 'b' }), bury('q', 1)], [col('b', 'one'), col('d', 'Two', 'b')])
    assert.deepEqual(merge(apply(a, file), file, false).changes, data([], []))
  },
  'foreign files only add'() {
    const a = data([mark('1', 1, { url: 'https://x.test/p', title: 'mine' })])
    const r = merge(a, data([mark('0', 99, { url: 'https://x.test/p/', title: 'theirs' }), mark('2', 1)]), true)
    assert.deepEqual([r.added, r.updated, r.same], [1, 0, 1])
  },
  'damaged files: parent loops, missing collections, wrong types'() {
    const loop = apply(data([]), data([mark('1', 1, { collectionId: 'nope' })], [col('a', 'A', 'b'), col('b', 'B', 'a')]))
    assert.equal(flatten(loop.collections).length, 2)
    assert.equal(loop.bookmarks[0].collectionId, null)
    const p = parse(JSON.stringify({ format: 'pebble', version: 1, collections: [null, {}], bookmarks: [{ id: 'x', url: 'javascript:alert(1)' }, { id: 'y', url: 'https://ok.test', tags: 'no', extra: 1 }] }))
    assert.equal(p.skipped, 3)
    assert.deepEqual(p.data.bookmarks[0].tags, [])
    assert.throws(() => parse('{"format":"pebble","version":2,"bookmarks":[],"collections":[]}'), /newer/)
    assert.throws(() => parse('hello'), /unknown/)
    assert.throws(() => parse('{broken'), /unknown/)
  },
  'export and parse give the same data back'() {
    const d = data([mark('1', 1, { tags: ['a,b', '中文'], note: 'x\n"y"' }), bury('2', 3)], [col('c', 'C')])
    assert.deepEqual(parse(serialize(d)).data, d)
  },
  'CSV: quotes, line breaks, nested folders, dates'() {
    const { data: d } = parse('\uFEFFid,title,note,excerpt,url,folder,tags,created,cover,highlights,favorite\r\n1,"A, ""b""","l1\nl2",,https://a.test/,Dev / Web,"x, y",2024-01-02T03:04:05.000Z,,,true\r\n2,B,,ex,https://b.test/,Unsorted,,1704164645,,,false\r\n')
    const [a, b] = d.bookmarks
    assert.deepEqual([a.title, a.note, a.tags, a.favorite], ['A, "b"', 'l1\nl2', ['x', 'y'], true])
    assert.deepEqual(d.collections.map(c => c.title), ['Dev', 'Web'])
    assert.equal(a.collectionId, d.collections[1].id)
    assert.deepEqual([b.collectionId, b.note, b.createdAt, a.createdAt], [null, 'ex', 1704164645000, 1704164645000])
  },
  'search and nesting'() {
    const m = mark('1', 1, { title: 'Hello World', tags: ['設計'] })
    assert.ok(matcher('world hello')(m) && matcher('#設')(m) && !matcher('hello zzz')(m))
    assert.deepEqual([...branch(flatten([col('a', 'A'), col('b', 'B', 'a'), col('c', 'C')]), 'a')], ['a', 'b'])
  }
}
let failed = 0
for (const [name, run] of Object.entries(tests))
  try { run(); console.log('ok    ' + name) } catch (e) { failed++; console.log(`FAIL  ${name}\n      ${e.message}`) }
process.exit(failed ? 1 : 0)
