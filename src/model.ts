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
}
export interface Collection {
  id: string
  title: string
  parentId: string | null
  updatedAt: number
}
/** Left behind by a permanent delete, so an older file can't bring the record back. Holds no content. */
export interface Tombstone { id: string; updatedAt: number; purged: true }

export interface Data {
  bookmarks: (Bookmark | Tombstone)[]
  collections: (Collection | Tombstone)[]
}
export interface Merge { changes: Data; added: number; updated: number; removed: number; same: number; collections: number }

export const live = <T extends { id: string }>(r: T | Tombstone | undefined): r is T => !!r && !('purged' in r)
export const bury = (id: string, updatedAt: number): Tombstone => ({ id, updatedAt, purged: true })

export function urlKey(url: string): string {
  try {
    const u = new URL(url)
    return u.search || u.hash ? u.href : u.href.replace(/\/+$/, '')
  } catch { return url }
}
export const isWeb = (url: unknown): url is string => typeof url === 'string' && /^https?:\/\/./i.test(url)

/**
  Works out what has to change locally to take in `incoming`. Nothing is written here.
  - same id: the later edit wins, permanent deletes included
  - same address under different ids (saved separately on two devices): becomes one record.
    The smaller id is kept, so every device settles on the same one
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
    } else if (live<Collection>(mine) && mine.updatedAt >= c.updatedAt) result = id
    else {
      const parentId = take(c.parentId)
      const twin = live<Collection>(mine) ? undefined : byPath.get(pathKey(parentId, c.title))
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

  for (const b of incoming.bookmarks) {
    const mine = marks.get(b.id)
    if (!live<Bookmark>(b)) {
      if (b.updatedAt <= (mine?.updatedAt ?? -1)) { continue }
      if (live<Bookmark>(mine)) { out.removed++; byUrl.delete(urlKey(mine.url)) }
      set(b)
      continue
    }
    if (mine && mine.updatedAt >= b.updatedAt) { out.same++; continue }
    const next = { ...b, collectionId: take(b.collectionId) }
    const key = urlKey(b.url), twinId = byUrl.get(key)
    const twin = twinId && twinId !== b.id ? marks.get(twinId) : undefined
    if (live<Bookmark>(twin)) {
      if (foreign) { out.same++; continue }
      const [keep, drop] = twin.id < b.id ? [twin.id, b.id] : [b.id, twin.id]
      const newer = b.updatedAt > twin.updatedAt
      set({ ...(newer ? next : twin), id: keep })
      set(bury(drop, drop === b.id ? b.updatedAt : twin.updatedAt))
      byUrl.set(key, keep)
      newer ? out.updated++ : out.same++
      continue
    }
    if (live<Bookmark>(mine)) { byUrl.delete(urlKey(mine.url)); out.updated++ } else out.added++
    set(next)
    byUrl.set(key, b.id)
  }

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
