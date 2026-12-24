import type { Bookmark, Collection } from './model'
import { flatten } from './model'

export type By = 'folders' | 'tags' | 'sites' | 'dates'
export type Sort = 'newest' | 'oldest' | 'title' | 'site'
export type GroupType = 'best' | 'folder' | 'tag' | 'site' | 'date' | 'favorites' | 'unsorted' | 'untagged' | 'trash'

interface Node { key: string; type: GroupType; id: string; title: string; kids: Node[]; items: Bookmark[]; count: number }

export interface GroupRow { kind: 'group'; key: string; type: GroupType; id: string; title: string; depth: number; count: number; open: boolean; parent: number }
export interface ItemRow { kind: 'item'; key: string; b: Bookmark; depth: number; parent: number }
export interface EmptyRow { kind: 'empty'; key: string; depth: number; parent: number }
export type TreeRow = GroupRow | ItemRow | EmptyRow

export interface Labels { best: string; favorites: string; unsorted: string; untagged: string; trash: string; today: string; yesterday: string; week: string; month: string; locale: string }

export const host = (url: string): string => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url } }
/** `design / type` and `#design/type` are the same tag. The slash makes the levels. */
export const cleanTag = (tag: string): string => tag.trim().replace(/^#/, '').split('/').map(x => x.trim()).filter(Boolean).join('/')

export function sortMarks(list: Bookmark[], by: Sort): Bookmark[] {
  const text = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare
  const newest = (a: Bookmark, b: Bookmark) => b.createdAt - a.createdAt
  if (by === 'newest') return [...list].sort(newest)
  if (by === 'oldest') return [...list].sort((a, b) => -newest(a, b))
  if (by === 'title') return [...list].sort((a, b) => text(a.title, b.title) || newest(a, b))
  const sites = new Map(list.map(b => [b, host(b.url)]))
  return [...list].sort((a, b) => text(sites.get(a)!, sites.get(b)!) || text(a.title, b.title))
}

const node = (type: GroupType, id: string, title: string): Node => ({ key: `${type}:${id}`, type, id, title, kids: [], items: [], count: 0 })

function byFolder(marks: Bookmark[], folders: Collection[], keepEmpty: boolean, l: Labels): Node[] {
  const top: Node[] = [], all = new Map<string, Node>(), path: Node[] = []
  const parents = new Map<Node, Node>()
  for (const r of flatten(folders)) {
    const n = node('folder', r.id, r.title)
    path.length = r.depth
    const parent = path[r.depth - 1]
    parent ? (parent.kids.push(n), parents.set(n, parent)) : top.push(n)
    path[r.depth] = n
    all.set(r.id, n)
  }
  const favorites = node('favorites', '', l.favorites), unsorted = node('unsorted', '', l.unsorted), trash = node('trash', '', l.trash)
  for (const b of marks) {
    if (b.trashedAt) { trash.items.push(b); continue }
    if (b.favorite) favorites.items.push(b)
    const n = b.collectionId ? all.get(b.collectionId) ?? unsorted : unsorted
    n.items.push(b)
    for (let up: Node | undefined = n; up && up !== unsorted; up = parents.get(up)) up.count++
  }
  for (const n of [favorites, unsorted, trash]) n.count = n.items.length
  const prune = (list: Node[]): Node[] => keepEmpty ? list : list.filter(n => n.count).map(n => ({ ...n, kids: prune(n.kids) }))
  return [favorites, ...prune(top), unsorted, trash].filter(n => n.type === 'folder' || n.count)
}

function byTag(marks: Bookmark[], l: Labels): Node[] {
  const top: Node[] = [], all = new Map<string, Node>(), none = node('untagged', '', l.untagged)
  const at = (path: string): Node => {
    let n = all.get(path)
    if (!n) {
      const cut = path.lastIndexOf('/')
      all.set(path, n = node('tag', path, path.slice(cut + 1)))
      ;(cut < 0 ? top : at(path.slice(0, cut)).kids).push(n)
    }
    return n
  }
  for (const b of marks) {
    if (b.trashedAt) continue
    const within = new Set<string>()
    for (const tag of new Set(b.tags.map(cleanTag).filter(Boolean))) {
      at(tag).items.push(b)
      for (let p = tag; ; p = p.slice(0, p.lastIndexOf('/'))) { within.add(p); if (!p.includes('/')) break }
    }
    //counted once per level, even when it carries several tags below it
    for (const p of within) at(p).count++
    if (!within.size) { none.items.push(b); none.count++ }
  }
  const text = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare
  const order = (list: Node[]) => { list.sort((a, b) => text(a.title, b.title)); for (const n of list) order(n.kids) }
  order(top)
  return none.count ? [...top, none] : top
}

function bySite(marks: Bookmark[]): Node[] {
  const all = new Map<string, Node>()
  for (const b of marks) {
    if (b.trashedAt) continue
    const h = host(b.url)
    let n = all.get(h)
    if (!n) all.set(h, n = node('site', h, h))
    n.items.push(b); n.count++
  }
  return [...all.values()].sort((a, b) => b.count - a.count || a.title.localeCompare(b.title))
}

function byDate(marks: Bookmark[], now: number, oldestFirst: boolean, l: Labels): Node[] {
  const day = (back: number) => { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - back); return +d }
  const recent: [string, string, number][] = [['today', l.today, day(0)], ['yesterday', l.yesterday, day(1)], ['week', l.week, day(7)], ['month', l.month, day(30)]]
  const nodes = new Map<string, Node>(), at = new Map<Node, number>(), top: Node[] = []
  const year = new Intl.DateTimeFormat(l.locale, { year: 'numeric' }), month = new Intl.DateTimeFormat(l.locale, { month: 'long' })
  const get = (id: string, title: string, when: number, into: Node[]) => {
    let n = nodes.get(id)
    if (!n) { nodes.set(id, n = node('date', id, title)); into.push(n); at.set(n, when) }
    return n
  }
  for (const b of marks) {
    if (b.trashedAt) continue
    const hit = recent.find(r => b.createdAt >= r[2])
    if (hit) { const n = get(hit[0], hit[1], hit[2], top); n.items.push(b); n.count++; continue }
    const d = new Date(b.createdAt), y = d.getFullYear(), m = d.getMonth()
    const outer = get(String(y), year.format(d), +new Date(y, 0), top), inner = get(`${y}-${m}`, month.format(d), +new Date(y, m), outer.kids)
    outer.count++; inner.count++; inner.items.push(b)
  }
  const order = (list: Node[]) => { list.sort((a, b) => (at.get(b)! - at.get(a)!) * (oldestFirst ? -1 : 1)); for (const n of list) order(n.kids) }
  order(top)
  return top
}

export interface Arrange {
  /** the likeliest matches of a search, shown above the tree */
  best?: Bookmark[]
  marks: Bookmark[]; folders: Collection[]; by: By; sort: Sort; labels: Labels; now: number
  searching: boolean
  /** Bookmarks above nested groups. Cards aren't indented, so they must directly follow their own heading. */
  itemsFirst?: boolean
  /** groups whose open state differs from the default */
  flipped: ReadonlySet<string>
}

/** What a group does until someone clicks it. */
export const opensByDefault = (type: GroupType, id: string, searching: boolean): boolean =>
  searching ? type !== 'trash' : type === 'unsorted' || type === 'untagged' || (type === 'date' && !/^\d+$/.test(id))

export function arrange({ best, marks, folders, by, sort, labels, now, searching, itemsFirst, flipped }: Arrange): TreeRow[] {
  const top = by === 'folders' ? byFolder(marks, folders, !searching, labels)
    : by === 'tags' ? byTag(marks, labels) : by === 'sites' ? bySite(marks) : byDate(marks, now, sort === 'oldest', labels)
  if (best?.length) top.unshift({ ...node('best', '', labels.best), items: best, count: best.length })
  const rows: TreeRow[] = []
  const emit = (n: Node, depth: number, parent: number) => {
    const open = opensByDefault(n.type, n.id, searching) !== flipped.has(n.key), me = rows.length
    rows.push({ kind: 'group', key: n.key, type: n.type, id: n.id, title: n.title, depth, count: n.count, open, parent })
    if (!open) return
    const nested = () => { for (const k of n.kids) emit(k, depth + 1, me) }
    if (!itemsFirst) nested()
    for (const b of n.items) rows.push({ kind: 'item', key: `${n.key}/${b.id}`, b, depth: depth + 1, parent: me })
    if (itemsFirst) nested()
    if (!n.kids.length && !n.items.length) rows.push({ kind: 'empty', key: `${n.key}/empty`, depth: depth + 1, parent: me })
  }
  for (const n of top) emit(n, 0, -1)
  return rows
}

/** Every group in this arrangement, open or not. */
export function groupKeys(a: Arrange): { key: string; type: GroupType; id: string }[] {
  const all = new Set<string>()
  let found: GroupRow[] = []
  //opening one level reveals the next, so repeat until nothing new appears
  for (;;) {
    const flipped = new Set(found.filter(g => !opensByDefault(g.type, g.id, a.searching)).map(g => g.key))
    found = arrange({ ...a, flipped }).filter(r => r.kind === 'group')
    if (found.length === all.size) return found
    for (const g of found) all.add(g.key)
  }
}
