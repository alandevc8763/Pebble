export interface Bookmark {
  id: string
  url: string
  title: string
  note: string
  tags: string[]
  collectionId: string | null
  favorite: boolean
  createdAt: number
  updatedAt: number
  trashedAt: number | null
  edits?: Edits
}
export interface Collection {
  id: string
  title: string
  parentId: string | null
  updatedAt: number
  edits?: Edits
}
/**
  When each field was last changed, so two devices can change different fields of one record.
  `tag:x` is when tag x was added or removed. `base` stands for every field that isn't listed.
*/
export type Edits = Record<string, number>
/** Left behind by a permanent delete, so an older file can't bring the record back. Holds no content. */
export interface Tombstone { id: string; updatedAt: number; purged: true }

export interface Data {
  bookmarks: (Bookmark | Tombstone)[]
  collections: (Collection | Tombstone)[]
}
export interface Merge { changes: Data; added: number; updated: number; removed: number; same: number; collections: number }

export const live = <T extends { id: string }>(r: T | Tombstone | undefined): r is T => !!r && !('purged' in r)
export const bury = (id: string, updatedAt: number): Tombstone => ({ id, updatedAt, purged: true })
/** Now, but always after the change it builds on, even if that came from a device whose clock is ahead. */
export const after = (r: { updatedAt: number }): number => Math.max(Date.now(), r.updatedAt + 1)

type Item = Bookmark | Collection
const fieldsOf = (r: Item) => 'url' in r ? ['title', 'url', 'note', 'collectionId', 'favorite'] : ['title', 'parentId']
const get = (r: Item, field: string) => (r as unknown as Record<string, unknown>)[field]
const tagsOf = (r: Item) => 'tags' in r ? r.tags : []

/** The record with `change` made to it, remembering when each field changed. */
export function revise<T extends Item>(old: T, change: Partial<T>): T {
  const at = after(old), next = { ...old, ...change }, edits: Edits = { base: old.updatedAt, ...old.edits }
  for (const f of fieldsOf(old)) if (get(next, f) !== get(old, f)) edits[f] = at
  const had = new Set(tagsOf(old)), has = new Set(tagsOf(next))
  for (const tag of new Set([...had, ...has])) if (had.has(tag) !== has.has(tag)) edits[`tag:${tag}`] = at
  return { ...next, updatedAt: at, edits }
}

/** Takes back the step from `before` to `done`, and leaves alone what was changed since. */
export function revert<T extends Item>(before: T, done: T, now: T): T {
  const change: Record<string, unknown> = {}
  for (const f of [...fieldsOf(before), 'trashedAt']) if (get(before, f) !== get(done, f) && get(now, f) === get(done, f)) change[f] = get(before, f)
  if ('tags' in before) {
    const had = tagsOf(before), added = tagsOf(done).filter(x => !had.includes(x)), removed = had.filter(x => !tagsOf(done).includes(x))
    if (added.length || removed.length) change.tags = [...new Set([...tagsOf(now).filter(x => !added.includes(x)), ...removed])]
  }
  return revise(now, change as Partial<T>)
}

const sameContent = (a: Item, b: Item) => [...fieldsOf(a), 'trashedAt'].every(f => get(a, f) === get(b, f))
  && tagsOf(a).length === tagsOf(b).length && tagsOf(a).every(x => tagsOf(b).includes(x))

/**
  One record out of two copies: per field and per tag, the later change wins.
  `separate` copies were saved on their own, so neither says anything about what the other one has: nothing is dropped.
*/
export function combine<T extends Item>(a: T, b: T, separate = false): T {
  const ea = a.edits ?? {}, eb = b.edits ?? {}, baseA = ea.base ?? a.updatedAt, baseB = eb.base ?? b.updatedAt
  const out: Record<string, unknown> = { ...a, updatedAt: Math.max(a.updatedAt, b.updatedAt) }, edits: Edits = {}
  const stamp = (key: string, ...times: (number | undefined)[]) => { const known = times.filter(x => x !== undefined); if (known.length) edits[key] = Math.max(...known) }
  for (const f of fieldsOf(a)) {
    const x = get(a, f), y = get(b, f)
    if (x === y) { stamp(f, ea[f], eb[f]); continue }
    //a blank that nobody chose is no reason to drop what the other copy has
    const blank = (v: unknown, at: number | undefined) => f !== 'parentId' && !v && (separate || at === undefined)
    const atA = ea[f] ?? baseA, atB = eb[f] ?? baseB
    if (separate && f === 'note' && x && y) {
      const [one, two] = (a.id < b.id ? [x, y] : [y, x]) as [string, string]
      out[f] = one.includes(two) ? one : two.includes(one) ? two : `${one}\n\n${two}`
      stamp(f, ea[f], eb[f])
    } else {
      const first = blank(x, ea[f]) ? false : blank(y, eb[f]) ? true : atA !== atB ? atA > atB : String(x) > String(y)
      out[f] = first ? x : y
      stamp(f, first ? ea[f] : eb[f])
    }
  }
  if ('url' in a && 'url' in b) {
    const inA = new Set(a.tags), inB = new Set(b.tags), tags: string[] = []
    const keys = new Set([...a.tags, ...b.tags, ...[...Object.keys(ea), ...Object.keys(eb)].filter(k => k.startsWith('tag:')).map(k => k.slice(4))])
    for (const tag of keys) {
      const k = `tag:${tag}`, x = inA.has(tag), y = inB.has(tag)
      //only a removal that was really made counts, not a tag the other copy never had
      const dropped = x !== y && !separate && (x ? (eb[k] ?? -1) > (ea[k] ?? baseA) : (ea[k] ?? -1) > (eb[k] ?? baseB))
      if ((x || y) && !dropped) tags.push(tag)
      stamp(k, ea[k], eb[k])
    }
    out.tags = tags
    out.createdAt = Math.min(a.createdAt, b.createdAt)
    out.trashedAt = a.updatedAt === b.updatedAt ? a.trashedAt && b.trashedAt && Math.min(a.trashedAt, b.trashedAt) : a.updatedAt > b.updatedAt ? a.trashedAt : b.trashedAt
  }
  delete out.edits
  return { ...out, ...((a.edits || b.edits) && { edits: { base: Math.max(baseA, baseB), ...edits } }) } as T
}

export function urlKey(url: string): string {
  try {
    const u = new URL(url)
    return u.search || u.hash ? u.href : u.href.replace(/\/+$/, '')
  } catch { return url }
}
/* Added to links to follow people around. They never change what a page shows. */
const TRACKING = /^(utm_\w+|fbclid|gclid|gbraid|wbraid|dclid|msclkid|yclid|ttclid|twclid|igshid|mc_cid|mc_eid|_hsenc|_hsmi|mkt_tok)$/i
/** The address without tracking. Everything else stays exactly as it was. */
export function cleanUrl(url: string): string {
  const [, start = url, search = '', hash = ''] = /^([^?#]*)(?:\?([^#]*))?(#.*)?$/.exec(url) ?? []
  const kept = search.split('&').filter(x => !TRACKING.test(x.split('=')[0]!)).join('&')
  return kept === search ? url : start + (kept && `?${kept}`) + hash
}

/**
  The same for addresses that lead to the same page: ignores http or https, `www.`, tracking and a place within the page.
  Only for finding a bookmark. Merging compares with `urlKey`, so it never joins two that were saved on purpose.
*/
export function pageId(url: string): string {
  try {
    const u = new URL(cleanUrl(url))
    //`#/inbox` and `#id=5` are pages of their own in many web apps
    const hash = /^#(:~:.*|[^/=?!&]*)$/.test(u.hash) ? '' : u.hash
    return u.host.replace(/^www\./, '') + u.pathname.replace(/\/+$/, '') + u.search + hash
  } catch { return url }
}

const pageKeys = new WeakMap<Bookmark, [exact: string, similar: string]>()
/** The bookmark for a page. An exact address beats a similar one, and a kept bookmark beats one in the trash. */
export function findPage(list: Bookmark[], url: string): Bookmark | undefined {
  const key = urlKey(url), id = pageId(url)
  let best: Bookmark | undefined, most = 0
  for (const b of list) {
    let known = pageKeys.get(b)
    if (!known) pageKeys.set(b, known = [urlKey(b.url), pageId(b.url)])
    const match = known[0] === key ? 2 : known[1] === id ? 1 : 0, n = match && match + (b.trashedAt ? 0 : 2)
    if (n > most) { best = b; most = n }
  }
  return best
}

/** A new bookmark, or the one already there, put where the user wants it. */
export function placed(found: Bookmark | undefined, url: string, title: string, to: { folder?: string | null; tag?: string }): Bookmark {
  const now = Date.now()
  const b: Bookmark = found ?? { id: crypto.randomUUID(), url: cleanUrl(url), title, note: '', tags: [], collectionId: null, favorite: false, createdAt: now, updatedAt: now, trashedAt: null }
  const set = {
    collectionId: to.folder !== undefined ? to.folder : b.collectionId,
    tags: to.tag && !b.tags.includes(to.tag) ? [...b.tags, to.tag] : b.tags, trashedAt: null
  }
  return found ? revise(found, set) : { ...b, ...set }
}

export const isWeb = (url: unknown): url is string => typeof url === 'string' && /^https?:\/\/./i.test(url)

/**
  Works out what has to change locally to take in `incoming`. Nothing is written here.
  - same id: the later edit of each field and tag wins. A permanent delete beats every earlier edit
  - same address under different ids (saved separately on two devices): becomes one record with the tags and notes
    of both. The smaller id is kept, so every device settles on the same one
  - `foreign` files (Raindrop.io, browsers) only ever add, they never overwrite
*/
export function merge(local: Data, incoming: Data, foreign: boolean): Merge {
  const out: Merge = { changes: { bookmarks: [], collections: [] }, added: 0, updated: 0, removed: 0, same: 0, collections: 0 }

  /* Collections */
  const cols = new Map(local.collections.map(c => [c.id, c]))
  const changedCols = new Set<string>()
  const setCol = (c: Collection | Tombstone) => { cols.set(c.id, c); changedCols.add(c.id) }
  const pathKey = (parent: string | null, title: string) => `${parent ?? ''}\n${title.trim().toLowerCase()}`
  let byPath: Map<string, string>
  const index = () => {
    byPath = new Map()
    for (const c of cols.values()) if (live<Collection>(c)) byPath.set(pathKey(c.parentId, c.title), c.id)
  }
  index()
  const moved = new Map<string, string>()
  /** The same folder made separately on two devices: settle on the smaller id everywhere, as with bookmarks. */
  const unite = (twin: string, c: Collection, parentId: string | null): string => {
    if (foreign) return twin
    if (twin < c.id) { if (!cols.has(c.id)) setCol(bury(c.id, c.updatedAt)); return twin }
    const old = cols.get(twin)!
    setCol({ ...c, parentId })
    setCol(bury(twin, old.updatedAt))
    for (const x of cols.values()) if (live<Collection>(x) && x.parentId === twin) setCol({ ...x, parentId: c.id })
    moved.set(twin, c.id)
    index()
    return c.id
  }

  const source = new Map(incoming.collections.map(c => [c.id, c]))
  const mapped = new Map<string, string | null>()
  const take = (id: string | null): string | null => {
    if (id == null) return null
    if (mapped.has(id)) return mapped.get(id)!
    const c = source.get(id), mine = cols.get(id)
    mapped.set(id, null) //breaks parent loops in damaged files
    let result: string | null
    if (!live<Collection>(c)) {
      if (c && c.updatedAt > (mine?.updatedAt ?? -1)) setCol(c)
      result = live<Collection>(cols.get(id)) ? id : null
    } else if (live<Collection>(mine)) {
      const both = combine(mine, { ...c, parentId: take(c.parentId) })
      if (!sameContent(mine, both)) { setCol(both); byPath.set(pathKey(both.parentId, both.title), id) }
      result = id
    } else {
      const parentId = take(c.parentId)
      const twin = byPath.get(pathKey(parentId, c.title))
      if (twin) result = unite(twin, c, parentId)
      else if (mine && mine.updatedAt >= c.updatedAt) result = null
      else {
        if (!mine) out.collections++
        setCol({ ...c, parentId })
        byPath.set(pathKey(parentId, c.title), id)
        result = id
      }
    }
    mapped.set(id, result)
    return result
  }
  for (const c of incoming.collections) take(c.id)

  /* Bookmarks */
  const marks = new Map(local.bookmarks.map(b => [b.id, b]))
  const changed = new Set<string>()
  const set = (b: Bookmark | Tombstone) => { marks.set(b.id, b); changed.add(b.id) }
  const byUrl = new Map<string, string>()
  for (const b of marks.values()) if (live<Bookmark>(b)) byUrl.set(urlKey(b.url), b.id)

  const known = new Map(byUrl)

  //deletes first: a record merged into another one must not be taken for a separate copy
  for (const b of incoming.bookmarks) {
    const mine = marks.get(b.id)
    if (live<Bookmark>(b) || (mine && (live<Bookmark>(mine) ? mine.updatedAt > b.updatedAt : mine.updatedAt >= b.updatedAt))) continue
    if (live<Bookmark>(mine) && byUrl.get(urlKey(mine.url)) === b.id) byUrl.delete(urlKey(mine.url))
    set(b)
  }
  for (const b of incoming.bookmarks) {
    const mine = marks.get(b.id)
    if (!live<Bookmark>(b) || (mine && !live<Bookmark>(mine) && mine.updatedAt >= b.updatedAt)) continue
    const theirs = { ...b, collectionId: take(b.collectionId) }, next = live<Bookmark>(mine) ? combine(mine, theirs) : theirs
    const key = urlKey(next.url), twin = byUrl.get(key) === b.id ? undefined : marks.get(byUrl.get(key) ?? '')
    if (live<Bookmark>(twin)) {
      if (foreign && known.has(key)) continue
      const both = combine(twin, next, true), [keep, drop] = foreign || twin.id < b.id ? [twin, next] : [next, twin]
      if (keep !== twin || !sameContent(twin, both)) set({ ...both, id: keep.id })
      if (!foreign) set(bury(drop.id, drop.updatedAt))
      byUrl.set(key, keep.id)
    } else if (!live<Bookmark>(mine) || !sameContent(mine, next)) {
      set(next)
      byUrl.set(key, b.id)
    }
    if (live<Bookmark>(mine) && urlKey(mine.url) !== key && byUrl.get(urlKey(mine.url)) === b.id) byUrl.delete(urlKey(mine.url))
  }

  const mineBefore = new Map(local.bookmarks.map(b => [b.id, b]))
  for (const id of changed) {
    const was = mineBefore.get(id), is = marks.get(id)
    if (live<Bookmark>(is)) live<Bookmark>(was) || known.has(urlKey(is.url)) ? out.updated++ : out.added++
    else if (live<Bookmark>(was) && !byUrl.has(urlKey(was.url))) out.removed++
  }
  out.same = Math.max(0, incoming.bookmarks.filter(b => live<Bookmark>(b)).length - out.added - out.updated)

  //nothing may point at a collection that is gone
  for (const b of marks.values()) {
    const to = live<Bookmark>(b) && b.collectionId && moved.get(b.collectionId)
    if (to) set({ ...(b as Bookmark), collectionId: to })
  }
  for (const b of marks.values())
    if (live<Bookmark>(b) && b.collectionId && !live<Collection>(cols.get(b.collectionId))) set({ ...b, collectionId: null })
  for (const c of cols.values())
    if (live<Collection>(c) && c.parentId && !live<Collection>(cols.get(c.parentId))) setCol({ ...c, parentId: null })

  out.changes.bookmarks = [...changed].map(id => marks.get(id)!)
  out.changes.collections = [...changedCols].map(id => cols.get(id)!)
  return out
}

export interface Row { id: string; title: string; depth: number }

/** One pass over a parent index. Loops, possible after two devices move collections, surface at the top level. */
export function flatten(collections: Collection[]): Row[] {
  const byId = new Set(collections.map(c => c.id)), children = new Map<string | null, Collection[]>()
  for (const c of [...collections].sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }))) {
    const parent = c.parentId && byId.has(c.parentId) ? c.parentId : null
    const list = children.get(parent)
    list ? list.push(c) : children.set(parent, [c])
  }
  const rows: Row[] = [], seen = new Set<string>()
  const visit = (c: Collection, depth: number) => {
    if (seen.has(c.id)) return
    seen.add(c.id)
    rows.push({ id: c.id, title: c.title, depth })
    for (const child of children.get(c.id) || []) visit(child, depth + 1)
  }
  for (const c of children.get(null) || []) visit(c, 0)
  for (const c of collections) visit(c, 0)
  return rows
}

/** A collection and everything nested in it. Rows are depth-first, so a branch is one contiguous run. */
export function branch(rows: Row[], id: string): Set<string> {
  const start = rows.findIndex(r => r.id === id), ids = new Set([id])
  if (start >= 0) for (let i = start + 1; i < rows.length && rows[i]!.depth > rows[start]!.depth; i++) ids.add(rows[i]!.id)
  return ids
}

const text = new WeakMap<Bookmark, string>()
export const words = (query: string): string[] => query.toLowerCase().split(/\s+/).filter(Boolean)
/** Every word must appear in the bookmark or the folders it is in. `#word` matches the start of any tag level. */
export function matcher(query: string, folder: (b: Bookmark) => string = () => ''): (b: Bookmark) => boolean {
  const all = words(query)
  return b => {
    let hay = text.get(b)
    if (hay === undefined) text.set(b, hay = `${b.title}\n${b.url}\n${b.note}\n${b.tags.join('\n')}`.toLowerCase())
    const where = folder(b)
    return all.every(w => w.length > 1 && w[0] === '#'
      ? b.tags.some(tag => `/${tag.toLowerCase()}`.includes(`/${w.slice(1)}`)) || hay.includes(w)
      : hay.includes(w) || where.includes(w))
  }
}
