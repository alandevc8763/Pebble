import assert from 'node:assert/strict'
import { buildSync } from 'esbuild'

const load = file => import('data:text/javascript,' + encodeURIComponent(buildSync({ entryPoints: [file], bundle: true, format: 'esm', write: false }).outputFiles[0].text))
const { merge, flatten, branch, matcher, bury, revise, revert, pageId, cleanUrl, findPage } = await load('src/model.ts')
const { parse, serialize } = await load('src/files.ts')
const { arrange, groupKeys, sortMarks, cleanTag } = await load('src/tree.ts')
const { rank, typos, nearly } = await load('src/search.ts')
const labels = { best: 'Best', favorites: 'Favorites', unsorted: 'Unsorted', untagged: 'No tags', trash: 'Trash', today: 'Today', yesterday: 'Yesterday', week: 'Week', month: 'Month', locale: 'en' }
const setup = (marks, folders, by, more) => ({ marks, folders, by, sort: 'newest', labels, now: +new Date(2026, 5, 15, 12), searching: false, flipped: new Set(), ...more })
//everything open, one line per row: `title count` for groups, `title` for bookmarks, indented by depth
function outline(a) {
  const flipped = new Set(groupKeys(a).filter(g => !arrange({ ...a, flipped: new Set() }).some(r => r.key === g.key && r.open) && !['unsorted', 'untagged'].includes(g.type) && !(g.type === 'date' && !/^\d+$/.test(g.id))).map(g => g.key))
  return arrange({ ...a, flipped }).map(r => '-'.repeat(r.depth) + (r.kind === 'group' ? `${r.title} ${r.count}` : r.kind === 'item' ? r.b.title : 'empty'))
}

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
  'different changes to one bookmark are all kept, whichever way the file travels'() {
    const was = mark('1', 1, { tags: ['old', 'gone'] })
    const a = data([revise(revise(was, { tags: ['old', 'work'] }), { title: 'Named on A' })]), b = data([revise(was, { note: 'from B', tags: ['old', 'gone', 'read'], favorite: true })])
    for (const d of [apply(a, b), apply(b, a), apply(apply(a, b), b)]) {
      const [m] = d.bookmarks
      assert.deepEqual([m.title, m.note, m.favorite, [...m.tags].sort()], ['Named on A', 'from B', true, ['old', 'read', 'work']])
    }
  },
  'removing a tag, clearing a note and leaving a folder reach the other device, and an old file does not undo them'() {
    const was = mark('1', 1, { tags: ['a', 'b'], note: 'text', favorite: true, collectionId: 'c' }), old = data([was], [col('c', 'C')])
    const now = data([revise(was, { tags: ['a'], note: '', favorite: false, collectionId: null })], old.collections)
    for (const d of [apply(old, now), apply(now, old)]) {
      const [m] = d.bookmarks
      assert.deepEqual([m.tags, m.note, m.favorite, m.collectionId], [['a'], '', false, null])
    }
  },
  'copies from before changes were tracked keep the tags and notes of both'() {
    const [m] = apply(data([mark('1', 5, { tags: ['work'] })]), data([mark('1', 9, { note: 'later' })])).bookmarks
    assert.deepEqual([m.tags, m.note], [['work'], 'later'])
  },
  'the same page saved twice keeps the tags and notes of both, once'() {
    const url = 'https://p.test/', a = data([mark('a', 5, { url, tags: ['x'], note: 'one' })]), b = data([mark('b', 9, { url, tags: ['y'], note: 'two' })])
    let x = apply(a, b), y = apply(b, a)
    for (let i = 0; i < 2; i++) { x = apply(x, y); y = apply(y, x) }
    for (const d of [x, y]) assert.deepEqual(alive(d).map(m => [m.id, [...m.tags].sort(), m.note]), [['a', ['x', 'y'], 'one\n\ntwo']])
    //removed from the merged one: the file of the device that still has two must not bring it back
    const less = apply(x, data([revise(alive(x)[0], { tags: ['x'], note: 'one' })]))
    for (const d of [apply(less, b), apply(b, less)]) assert.deepEqual(alive(d).map(m => [m.id, m.tags, m.note]), [['a', ['x'], 'one']])
    //the same page twice in one Raindrop.io file, in two collections
    const r = apply(data([]), data([mark('q', 1, { url, tags: ['x'] }), mark('p', 1, { url, tags: ['y'] })]), true)
    assert.deepEqual(r.bookmarks.map(m => m.tags), [['x', 'y']])
  },
  'a folder renamed on one device and moved on the other is both'() {
    const c = col('c', 'C'), home = col('h', 'Home'), a = data([], [home, revise(c, { title: 'New' })]), b = data([], [home, revise(c, { parentId: 'h' })])
    for (const d of [apply(a, b), apply(b, a)]) assert.deepEqual(d.collections.filter(x => x.id === 'c').map(x => [x.title, x.parentId]), [['New', 'h']])
  },
  'a clock that is ahead cannot swallow the next edit'() {
    const ahead = mark('1', Date.now() + 1e9, { title: 'theirs' }), mine = revise(ahead, { title: 'mine' })
    assert.equal(apply(data([ahead]), data([mine])).bookmarks[0].title, 'mine')
  },
  'undo takes back one step and nothing that came after it'() {
    const was = mark('1', 1, { tags: ['a'], collectionId: 'c' }), done = revise(was, { collectionId: null, tags: ['b'] }), now = revise(done, { title: 'later', tags: ['b', 'new'] })
    const r = revert(was, done, now)
    assert.deepEqual([r.collectionId, r.title, [...r.tags].sort()], ['c', 'later', ['a', 'new']])
  },
  'random edits on three devices always end up the same'() {
    let seed = 7
    const rnd = n => (seed = (seed * 48271) % 2147483647) % n, content = d => JSON.stringify(alive(d).map(b => [b.id, b.url, b.title, b.note, b.favorite, b.collectionId, !!b.trashedAt, [...b.tags].sort()]).sort())
    for (let round = 0; round < 300; round++) {
      const start = data([0, 1, 2].map(i => mark(`s${i}`, 1, { tags: ['t0'] })), [col('c0', 'C0'), col('c1', 'C1')]), kept = new Set()
      const devices = [0, 1, 2].map(n => {
        let list = [...start.bookmarks]
        for (let i = 0; i < 4; i++) {
          const at = rnd(list.length), b = list[at]
          if (b.purged) continue
          list[at] = [() => revise(b, { title: `T${rnd(99)}` }), () => { const tag = `n${n}${i}`; kept.add(tag); return revise(b, { tags: [...b.tags, tag] }) }, () => revise(b, { tags: b.tags.filter(x => x !== 't0') }),
            () => revise(b, { collectionId: `c${rnd(2)}` }), () => revise(b, { note: rnd(2) ? `note${rnd(9)}` : '' }), () => revise(b, { favorite: !b.favorite })][rnd(6)]()
        }
        if (rnd(2)) { list.push(mark(`x${n}`, 2, { url: 'https://twin.test/', tags: [`twin${n}`] })); kept.add(`twin${n}`) }
        return data(list, start.collections)
      })
      for (let i = 0; i < 3; i++) for (const [to, from] of [[0, 1], [1, 2], [2, 0], [0, 2], [1, 0], [2, 1]]) devices[to] = apply(devices[to], devices[from])
      assert.equal(content(devices[1]), content(devices[0]), `round ${round}`)
      assert.equal(content(devices[2]), content(devices[0]), `round ${round}`)
      const tags = new Set(alive(devices[0]).flatMap(b => b.tags))
      for (const tag of kept) assert.ok(tags.has(tag), `round ${round} lost ${tag}`)
    }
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
  'covers: exported on request, checked on the way in'() {
    const d = data([mark('1', 1)]), ok = { key: 'https://x.test/1', data: 'data:image/webp;base64,AAAA', updatedAt: 3 }
    assert.deepEqual(parse(serialize(d, [ok])).covers, [ok])
    assert.ok(!serialize(d).includes('covers'))
    const bad = ['https://evil.test/x.png', 'data:image/svg+xml;base64,AAAA', 'data:image/png;base64,"><b>', 5].map(x => ({ ...ok, data: x }))
    assert.deepEqual(parse(serialize(d, [...bad, { ...ok, data: '' }])).covers.map(c => c.data), [''])
  },
  'CSV: quotes, line breaks, nested folders, dates'() {
    const { data: d } = parse('\uFEFFid,title,note,excerpt,url,folder,tags,created,cover,highlights,favorite\r\n1,"A, ""b""","l1\nl2",,https://a.test/,Dev / Web,"x, y",2024-01-02T03:04:05.000Z,,,true\r\n2,B,,ex,https://b.test/,Unsorted,,1704164645,,,false\r\n')
    const [a, b] = d.bookmarks
    assert.deepEqual([a.title, a.note, a.tags, a.favorite], ['A, "b"', 'l1\nl2', ['x', 'y'], true])
    assert.deepEqual(d.collections.map(c => c.title), ['Dev', 'Web'])
    assert.equal(a.collectionId, d.collections[1].id)
    assert.deepEqual([b.collectionId, b.note, b.createdAt, a.createdAt], [null, 'ex', 1704164645000, 1704164645000])
  },
  'folders: nested counts, favorites, empty folders, unsorted, trash'() {
    const folders = [col('a', 'A'), col('b', 'B', 'a'), col('e', 'E')]
    const marks = [mark('1', 1, { collectionId: 'a' }), mark('2', 1, { collectionId: 'b', favorite: true }), mark('3', 1), mark('4', 1, { collectionId: 'a', trashedAt: 5 })]
    assert.deepEqual(outline(setup(marks, folders, 'folders')), ['Favorites 1', '-2', 'A 2', '-B 1', '--2', '-1', 'E 0', '-empty', 'Unsorted 1', '-3', 'Trash 1', '-4'])
    //searching hides folders without a match
    assert.deepEqual(arrange(setup([marks[1]], folders, 'folders', { searching: true })).map(r => r.key), ['favorites:', 'favorites:/2', 'folder:a', 'folder:b', 'folder:b/2'])
  },
  'tags: slashes make levels, a bookmark counts once per level'() {
    const marks = [mark('1', 1, { tags: ['design/type', '#design/ color'] }), mark('2', 1, { tags: ['design'] }), mark('3', 1)]
    assert.deepEqual(outline(setup(marks, [], 'tags')), ['design 2', '-color 1', '--1', '-type 1', '--1', '-2', 'No tags 1', '-3'])
    assert.equal(cleanTag(' #a / / b/ '), 'a/b')
  },
  'sites and dates'() {
    const on = (y, m, d) => ({ createdAt: +new Date(y, m, d, 9) })
    const marks = [mark('1', 1, on(2026, 5, 15)), mark('2', 1, on(2026, 5, 14)), mark('3', 1, on(2026, 5, 9)), mark('4', 1, on(2026, 1, 1)), mark('5', 1, { ...on(2024, 10, 1), url: 'https://www.y.test' })]
    assert.deepEqual(outline(setup(marks, [], 'dates')), ['Today 1', '-1', 'Yesterday 1', '-2', 'Week 1', '-3', '2026 1', '-February 1', '--4', '2024 1', '-November 1', '--5'])
    assert.equal(outline(setup(marks, [], 'dates', { sort: 'oldest' }))[0], '2024 1')
    assert.deepEqual(arrange(setup(marks, [], 'sites')).map(r => [r.title, r.count]), [['x.test', 4], ['y.test', 1]])
    assert.deepEqual(sortMarks([mark('b10', 1), mark('B2', 1)], 'title').map(b => b.title), ['B2', 'b10'])
  },
  'the same page is recognised through tracking, https, www and anchors, and other pages are not'() {
    const same = ['http://a.test/x', 'https://www.a.test/x/', 'https://a.test/x?utm_source=fb&fbclid=1', 'https://a.test/x#part-2', 'https://a.test/x#:~:text=hello,world']
    for (const u of same) assert.equal(pageId(u), pageId('https://a.test/x'), u)
    for (const u of ['https://a.test/y', 'https://b.a.test/x', 'https://a.test/x?id=1', 'https://a.test/x#/inbox', 'https://a.test/x#id=5', 'https://a.test:81/x']) assert.notEqual(pageId(u), pageId('https://a.test/x'), u)
    assert.equal(cleanUrl('https://a.test/x?q=a%20b+c&utm_source=x&empty=#top'), 'https://a.test/x?q=a%20b+c&empty=#top')
    assert.equal(cleanUrl('https://a.test/?gclid=1'), 'https://a.test/')
    assert.equal(cleanUrl('https://a.test/x?'), 'https://a.test/x?')
    const part = mark('p', 1, { url: 'https://a.test/x#part' }), whole = mark('w', 1, { url: 'https://a.test/x' }), gone = mark('g', 1, { url: 'https://a.test/x#gone', trashedAt: 5 })
    assert.deepEqual(['https://a.test/x#part', 'https://a.test/x', 'https://a.test/x#gone'].map(u => findPage([gone, part, whole], u).id), ['p', 'w', 'p'])
    //two saved on purpose are never merged into one
    assert.equal(alive(apply(data([whole]), data([part]))).length, 2)
  },
  'the best match comes first'() {
    const m = (id, title, more) => mark(id, 1, { title, url: `https://${id}.test/`, ...more })
    const list = [m('note', 'Other', { note: 'react' }), m('inside', 'Preact guide'), m('word', 'Learn React'), m('start', 'React docs'), m('exact', 'React'), m('tag', 'Hooks', { tags: ['dev/react'] }), m('中', '前端設計筆記')]
    const order = q => rank(list.filter(matcher(q)), q, () => '', 9).map(b => b.id)
    assert.deepEqual(order('react'), ['exact', 'start', 'word', 'tag', 'inside', 'note'])
    assert.deepEqual(order('#react')[0], 'tag')
    assert.deepEqual(order('設計'), ['中'])
  },
  'typos are forgiven in longer words only'() {
    assert.deepEqual([typos('raect', 'react', 2), typos('react', 'react', 2), typos('javascrpt', 'javascript', 2), typos('abcd', 'wxyz', 2)], [1, 0, 1, 3])
    const list = [mark('1', 1, { title: 'JavaScript reference' }), mark('2', 1, { title: 'CSS tricks' })], find = q => list.filter(nearly(q, () => '')).map(b => b.id)
    assert.deepEqual([find('javasript'), find('refrence javscr'), find('tirkcs'), find('cxs'), find('zzzzzz')], [['1'], ['1'], [], [], []])
  },
  'search looks at tag levels and folder names'() {
    const m = mark('1', 1, { title: 'Hello World', tags: ['設計/字體'] })
    assert.ok(matcher('world hello')(m) && matcher('#設')(m) && matcher('#字體')(m) && !matcher('#計')(m) && !matcher('hello zzz')(m))
    assert.ok(matcher('hello work', () => 'work')(m))
    assert.deepEqual([...branch(flatten([col('a', 'A'), col('b', 'B', 'a'), col('c', 'C')]), 'a')], ['a', 'b'])
  }
}
let failed = 0
for (const [name, run] of Object.entries(tests))
  try { run(); console.log('ok    ' + name) } catch (e) { failed++; console.log(`FAIL  ${name}\n      ${e.message}`) }
process.exit(failed ? 1 : 0)
