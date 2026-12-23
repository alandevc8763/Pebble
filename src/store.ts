import { batch, computed, effect, signal } from '@preact/signals'
import * as db from './db'
import { FileError, parse, serialize, type Parsed } from './files'
import { locale, t } from './i18n'
import { branch, bury, flatten, isWeb, live, matcher, merge, urlKey, type Bookmark, type Collection, type Data, type Merge } from './model'
import { arrange, cleanTag, groupKeys, opensByDefault, sortMarks, type Arrange, type By, type GroupRow, type Sort } from './tree'

interface Toast { text: string; action?: { label: string; run: () => void } }

export const status = signal<'loading' | 'slow' | 'ready' | 'failed'>('loading')
export const query = signal('')
export const toast = signal<Toast | undefined>(undefined)
export const lastExport = signal(Number(localStorage.getItem('exported')) || 0)

/* How things are shown. Remembered on this device, never exported. */

export interface View { by: By; sort: Sort; rows: 'compact' | 'comfortable'; open: 'new' | 'current' }
const initial: View = { by: 'folders', sort: 'newest', rows: 'comfortable', open: 'new' }
const allowed: { [K in keyof View]: readonly View[K][] } = {
  by: ['folders', 'tags', 'sites', 'dates'], sort: ['newest', 'oldest', 'title', 'site'], rows: ['compact', 'comfortable'], open: ['new', 'current']
}
const stored = <T,>(key: string, or: T): T => { try { return JSON.parse(localStorage.getItem(key)!) ?? or } catch { return or } }
function readView(): View {
  const saved = stored<Partial<View>>('view', {}), view: Record<string, string> = { ...initial }
  for (const k of Object.keys(initial) as (keyof View)[]) if ((allowed[k] as readonly unknown[]).includes(saved[k])) view[k] = saved[k]!
  return view as unknown as View
}
export const view = signal(readView())
export const setView = (change: Partial<View>) => { view.value = { ...view.value, ...change }; localStorage.setItem('view', JSON.stringify(view.value)) }

const flipped = signal<ReadonlySet<string>>(new Set(stored<string[]>('flipped', [])))
//folding while searching is temporary: it must not disturb the real layout
const searchFlipped = signal<ReadonlySet<string>>(new Set())
effect(() => { query.value; searchFlipped.value = new Set() })
const setFlipped = (next: ReadonlySet<string>) => {
  if (query.peek().trim()) { searchFlipped.value = next; return }
  flipped.value = next
  localStorage.setItem('flipped', JSON.stringify([...next]))
}

/* Data */

const marks = signal(new Map<string, Data['bookmarks'][number]>())
const cols = signal(new Map<string, Data['collections'][number]>())

const bookmarks = computed(() => [...marks.value.values()].filter(b => live<Bookmark>(b)))
export const total = computed(() => bookmarks.value.length)
export const folders = computed(() => [...cols.value.values()].filter(c => live<Collection>(c)))
export const folderRows = computed(() => flatten(folders.value))
const folderTitles = computed(() => new Map(folders.value.map(c => [c.id, c.title])))
export const folderName = (id: string | null): string => (id && folderTitles.value.get(id)) || t('unsorted')

const paths = computed(() => {
  const out = new Map<string, string>(), at: string[] = []
  for (const r of folderRows.value) { at.length = r.depth; at[r.depth] = r.title.toLowerCase(); out.set(r.id, at.join('\n')) }
  return out
})
export const allTags = computed(() => {
  const n = new Map<string, number>()
  for (const b of bookmarks.value) if (!b.trashedAt) for (const x of b.tags) { const tag = cleanTag(x); if (tag) n.set(tag, (n.get(tag) || 0) + 1) }
  return [...n].sort((a, b) => b[1] - a[1]).map(([tag]) => tag)
})

const sorted = computed(() => sortMarks(bookmarks.value, view.value.sort))
const layout = computed<Arrange>(() => {
  const q = query.value.trim(), match = q ? matcher(q, b => b.collectionId ? paths.value.get(b.collectionId) ?? '' : '') : undefined
  return {
    marks: match ? sorted.value.filter(match) : sorted.value, folders: folders.value, by: view.value.by, sort: view.value.sort, now: Date.now(), searching: !!q,
    flipped: q ? searchFlipped.value : flipped.value,
    labels: {
      favorites: t('favorites'), unsorted: t('unsorted'), untagged: t('untagged'), trash: t('trash'),
      today: t('today'), yesterday: t('yesterday'), week: t('week'), month: t('month'), locale: locale.value
    }
  }
})
export const tree = computed(() => arrange(layout.value))

export function toggle(g: { key: string }) {
  const next = new Set(layout.value.flipped)
  next.has(g.key) ? next.delete(g.key) : next.add(g.key)
  setFlipped(next)
}
export function foldAll(open: boolean) {
  const { searching, flipped: now } = layout.value, groups = groupKeys(layout.value), here = new Set(groups.map(g => g.key))
  //groups of the other arrangements keep their state
  setFlipped(new Set([...[...now].filter(k => !here.has(k)), ...groups.filter(g => opensByDefault(g.type, g.id, searching) !== open).map(g => g.key)]))
}

export const target = signal<string | null>(localStorage.getItem('target') || null)
export const setTarget = (id: string | null) => { target.value = id; localStorage.setItem('target', id ?? '') }
export const targetFolder = computed(() => target.value && folderTitles.value.has(target.value) ? target.value : null)

/** A row the list should scroll to. */
export const revealed = signal<string | undefined>(undefined)
export function reveal(b: Bookmark) {
  const open = new Set(flipped.value), up = new Map(folders.value.map(c => [c.id, c.parentId])), seen = new Set<string>()
  const show = (key: string, byDefault: boolean) => { byDefault ? open.delete(key) : open.add(key) }
  const inFolder = b.collectionId && up.has(b.collectionId) ? b.collectionId : null
  if (!inFolder) show('unsorted:', true)
  for (let id: string | null | undefined = inFolder; id && !seen.has(id); id = up.get(id)) { seen.add(id); show(`folder:${id}`, false) }
  batch(() => {
    query.value = ''
    setView({ by: 'folders' })
    setFlipped(open)
    revealed.value = `${inFolder ? `folder:${inFolder}` : 'unsorted:'}/${b.id}`
  })
}

let toastTimer: ReturnType<typeof setTimeout>
export function notify(text: string, action?: Toast['action']) {
  toast.value = { text, action }
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toast.value = undefined }, action ? 7000 : 3500)
}

/* Reading and writing */

//panels in other windows hold the same data in memory
const others = new BroadcastChannel('pebble')
others.onmessage = ({ data }: MessageEvent<Data>) => apply(data)

function apply(changes: Data) {
  batch(() => {
    if (changes.bookmarks.length) { const m = new Map(marks.value); for (const b of changes.bookmarks) m.set(b.id, b); marks.value = m }
    if (changes.collections.length) { const c = new Map(cols.value); for (const x of changes.collections) c.set(x.id, x); cols.value = c }
  })
}

export async function load() {
  status.value = 'loading'
  const slow = setTimeout(() => { status.value = 'slow' }, 1200)
  try {
    const data = await db.load()
    batch(() => {
      marks.value = new Map(data.bookmarks.map(b => [b.id, b]))
      cols.value = new Map(data.collections.map(c => [c.id, c]))
      status.value = 'ready'
    })
  } catch { status.value = 'failed' }
  finally { clearTimeout(slow) }
}

/** Shows the change at once. If it can't be stored, says so and goes back to what is really on disk. */
async function commit(changes: Partial<Data>): Promise<boolean> {
  const full: Data = { bookmarks: [], collections: [], ...changes }
  apply(full)
  const slow = setTimeout(() => notify(t('notStoredYet')), 4000)
  try {
    await db.save(full)
    others.postMessage(full)
    return true
  } catch {
    await load()
    notify(t('notStored'))
    return false
  } finally { clearTimeout(slow) }
}

/* Bookmarks */

const latest = (ids: Iterable<string>): Bookmark[] => [...ids].map(id => marks.value.get(id)).filter(b => live<Bookmark>(b))

/** Changes several bookmarks at once. With a message, offers to undo all of it. */
async function change(ids: Iterable<string>, set: (b: Bookmark) => Partial<Bookmark>, message?: string): Promise<boolean> {
  const before = latest(ids), now = Date.now()
  if (!before.length) return false
  const ok = await commit({ bookmarks: before.map(b => ({ ...b, ...set(b), updatedAt: now })) })
  if (ok && message) notify(message, {
    label: t('undo'),
    run: () => { toast.value = undefined; void commit({ bookmarks: before.map(b => ({ ...b, updatedAt: Date.now() })) }) }
  })
  return ok
}

export const edit = (b: Bookmark, set: Partial<Bookmark>) => change([b.id], () => set)
export const trash = (ids: string[]) => change(ids, () => ({ trashedAt: Date.now() }), ids.length > 1 ? t('removedMany', String(ids.length)) : t('removed'))
export const restore = (b: Bookmark) => edit(b, { trashedAt: null })
export const purge = (list: Bookmark[]) => commit({ bookmarks: list.map(b => bury(b.id, Date.now())) })
export const trashed = () => bookmarks.value.filter(b => b.trashedAt)
export const move = (ids: string[], to: string | null) => change(ids, () => ({ collectionId: to, trashedAt: null }), t('moved', folderName(to)))
export const addTags = (ids: string[], tags: string[]) =>
  change(ids, b => ({ tags: [...new Set([...b.tags, ...tags])], trashedAt: null }), t('tagged', tags.map(x => '#' + x).join(' ')))
export const favorite = (ids: string[]) => change(ids, () => ({ favorite: true, trashedAt: null }), t('favorited'))

const under = (tag: string, root: string) => tag === root || tag.startsWith(root + '/')
const tagged = (root: string) => bookmarks.value.filter(b => b.tags.some(x => under(cleanTag(x), root))).map(b => b.id)
export const renameTag = (from: string, to: string) =>
  change(tagged(from), b => ({ tags: [...new Set(b.tags.map(x => under(cleanTag(x), from) ? to + cleanTag(x).slice(from.length) : x))] }), t('tagged', '#' + to))
export const removeTag = (root: string) => change(tagged(root), b => ({ tags: b.tags.filter(x => !under(cleanTag(x), root)) }), t('removeTagNamed', root))

/* Selection */

export const selection = signal<ReadonlySet<string>>(new Set())
let anchor: string | undefined
export const clearSelection = () => { selection.value = new Set(); anchor = undefined }
export function select(key: string, id: string, range: boolean) {
  const next = new Set(selection.value), rows = tree.value, from = rows.findIndex(r => r.key === anchor), to = rows.findIndex(r => r.key === key)
  if (range && from >= 0 && to >= 0) { for (const r of rows.slice(Math.min(from, to), Math.max(from, to) + 1)) if (r.kind === 'item' && !r.b.trashedAt) next.add(r.b.id) }
  else next.has(id) ? next.delete(id) : next.add(id)
  anchor = key
  selection.value = next
}
//a selected bookmark can disappear, here or in another window
effect(() => {
  const gone = [...selection.value].filter(id => { const b = marks.value.get(id); return !live<Bookmark>(b) || b.trashedAt })
  if (gone.length) selection.value = new Set([...selection.value].filter(id => !gone.includes(id)))
})

/* The page in front of the user */

export const editing = signal<Bookmark | undefined>(undefined)
export const page = signal<{ url: string; title: string } | undefined>(undefined)
const byUrl = computed(() => new Map(bookmarks.value.filter(b => !b.trashedAt).map(b => [urlKey(b.url), b])))
export const pageKey = computed(() => page.value && urlKey(page.value.url))
export const pageMark = computed(() => pageKey.value ? byUrl.value.get(pageKey.value) : undefined)

async function readPage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  page.value = isWeb(tab?.url) ? { url: tab.url, title: tab.title || tab.url } : undefined
}

export async function add(url: string, title: string, to: { folder?: string | null; tag?: string }): Promise<void> {
  const key = urlKey(url), found = bookmarks.value.find(b => urlKey(b.url) === key), now = Date.now()
  const b: Bookmark = found ? { ...found } : { id: crypto.randomUUID(), url, title, note: '', tags: [], collectionId: null, favorite: false, createdAt: now, updatedAt: now, trashedAt: null }
  if (to.folder !== undefined) b.collectionId = to.folder
  if (to.tag && !b.tags.includes(to.tag)) b.tags = [...b.tags, to.tag]
  await commit({ bookmarks: [{ ...b, trashedAt: null, updatedAt: now }] })
}
export async function savePage() {
  await readPage()
  if (page.value && !pageMark.value) await add(page.value.url, page.value.title, { folder: targetFolder.value })
}

export async function visit(b: Bookmark) {
  if (!isWeb(b.url)) return
  if (view.value.open === 'current') return void await chrome.tabs.update({ url: b.url })
  //going back to a page that is already open beats opening it twice
  const key = urlKey(b.url), open = (await chrome.tabs.query({ currentWindow: true })).find(x => x.url && urlKey(x.url) === key)
  await (open?.id !== undefined ? chrome.tabs.update(open.id, { active: true }) : chrome.tabs.create({ url: b.url }))
}

/* Folders */

export async function saveFolder(id: string | undefined, title: string, parentId: string | null) {
  const c: Collection = { id: id ?? crypto.randomUUID(), title, parentId, updatedAt: Date.now() }
  if (!await commit({ collections: [c] })) return undefined
  if (parentId && !flipped.value.has(`folder:${parentId}`)) toggle({ key: `folder:${parentId}` })
  return c.id
}
export const canNest = (id: string, into: string | null) => !into || !branch(folderRows.value, id).has(into)
export function nestFolder(id: string, into: string | null) {
  const c = folders.value.find(x => x.id === id)
  if (c && c.parentId !== into && canNest(id, into)) void saveFolder(id, c.title, into)
}
/** Bookmarks inside are kept and become unsorted. */
export function removeFolder(id: string) {
  const ids = branch(folderRows.value, id), now = Date.now()
  return commit({
    collections: [...ids].map(x => bury(x, now)),
    bookmarks: bookmarks.value.filter(b => b.collectionId && ids.has(b.collectionId)).map(b => ({ ...b, collectionId: null, updatedAt: now }))
  })
}

/* Dragging */

export type Dragged = { ids: string[] } | { folder: string } | { url: string; title: string }
const accepts: Partial<Record<GroupRow['type'], true>> = { folder: true, unsorted: true, tag: true, favorites: true, trash: true }
export function canDrop(what: Dragged | 'link', on: GroupRow | undefined): boolean {
  if (what !== 'link' && 'folder' in what) return !on || (on.type === 'folder' && on.id !== what.folder && canNest(what.folder, on.id))
  return !!on && !!accepts[on.type] && !(on.type === 'trash' && (what === 'link' || !('ids' in what)))
}
export function drop(what: Dragged, on: GroupRow | undefined) {
  if (!canDrop(what, on)) return
  if ('folder' in what) return nestFolder(what.folder, on ? on.id : null)
  if (!on) return
  const folder = on.type === 'folder' ? on.id : on.type === 'unsorted' ? null : undefined
  if ('url' in what) return void add(what.url, what.title, { folder, tag: on.type === 'tag' ? on.id : undefined })
  if (folder !== undefined) void move(what.ids, folder)
  else if (on.type === 'tag') void addTags(what.ids, [on.id])
  else if (on.type === 'favorites') void favorite(what.ids)
  else void trash(what.ids)
  clearSelection()
}

/* Files */

const everything = (): Data => ({ bookmarks: [...marks.value.values()], collections: [...cols.value.values()] })

export function exportFile() {
  const now = new Date(), day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([serialize(everything())], { type: 'application/json' }))
  link.download = `pebble-${day}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  lastExport.value = +now
  localStorage.setItem('exported', String(+now))
}

export interface Preview { name: string; parsed: Parsed; result: Merge }

export async function readFile(file: File): Promise<Preview | string> {
  try {
    const parsed = parse(await file.text())
    return { name: file.name, parsed, result: merge(everything(), parsed.data, parsed.foreign) }
  } catch (e) {
    return t(e instanceof FileError ? `file_${e.reason}` as const : 'file_unknown')
  }
}
export async function importFile({ parsed }: Preview) {
  //worked out again: something may have changed while the preview was open
  const { changes, added, updated, removed } = merge(everything(), parsed.data, parsed.foreign)
  if (await commit(changes)) notify(t('imported', String(added), String(updated + removed)))
}

export function start() {
  void load()
  void navigator.storage?.persist?.()
  const look = () => { readPage().catch(() => { page.value = undefined }) }
  look()
  addEventListener('focus', look)
  chrome.tabs.onActivated.addListener(look)
  chrome.tabs.onUpdated.addListener((_, info, tab) => { if (tab.active && (info.url || info.title || info.status === 'complete')) look() })
}
