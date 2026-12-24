import { batch, computed, effect, signal } from '@preact/signals'
import { changed, startBackup } from './backup'
import { askPermission, dropPermission, fromFile, permitted, photograph, type Cover } from './covers'
import * as db from './db'
import { FileError, parse, serialize, type Parsed } from './files'
import { choice, locale, t } from './i18n'
import { after, branch, bury, findPage, flatten, isWeb, live, matcher, merge, pageId, placed, revert, revise, urlKey, type Bookmark, type Collection, type Data, type Merge, type Tombstone } from './model'
import { nearly, rank } from './search'
import { arrange, cleanTag, groupKeys, host, opensByDefault, sortMarks, type Arrange, type By, type GroupRow, type Sort } from './tree'

interface Toast { text: string; action?: { label: string; run: () => void } }

export const status = signal<'loading' | 'slow' | 'ready' | 'failed'>('loading')
export const query = signal('')
export const toast = signal<Toast | undefined>(undefined)
export const lastExport = signal(Number(localStorage.getItem('exported')) || 0)

/* How things are shown. Remembered on this device, never exported. */

export interface View { by: By; sort: Sort; rows: 'compact' | 'comfortable' | 'cards'; open: 'new' | 'current' }
const initial: View = { by: 'folders', sort: 'newest', rows: 'comfortable', open: 'new' }
const allowed: { [K in keyof View]: readonly View[K][] } = {
  by: ['folders', 'tags', 'sites', 'dates'], sort: ['newest', 'oldest', 'title', 'site'], rows: ['compact', 'comfortable', 'cards'], open: ['new', 'current']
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
/** `Work / Docs`, as the user wrote it. */
export function folderPath(id: string | null): string {
  const up = new Map(folders.value.map(c => [c.id, c])), out: string[] = [], seen = new Set<string>()
  for (let c = id ? up.get(id) : undefined; c && !seen.has(c.id); c = c.parentId ? up.get(c.parentId) : undefined) { seen.add(c.id); out.unshift(c.title) }
  return out.join(' / ') || t('unsorted')
}
export const allTags = computed(() => {
  const n = new Map<string, number>()
  for (const b of bookmarks.value) if (!b.trashedAt) for (const x of b.tags) { const tag = cleanTag(x); if (tag) n.set(tag, (n.get(tag) || 0) + 1) }
  return [...n].sort((a, b) => b[1] - a[1]).map(([tag]) => tag)
})

const sorted = computed(() => sortMarks(bookmarks.value, view.value.sort))
/** What the search finds: exact matches, or if there are none, near ones. */
export const found = computed(() => {
  const q = query.value.trim(), where = (b: Bookmark) => b.collectionId ? paths.value.get(b.collectionId) ?? '' : ''
  if (!q) return undefined
  let marks = sorted.value.filter(matcher(q, where))
  const near = !marks.length
  if (near) marks = sorted.value.filter(b => !b.trashedAt).filter(nearly(q, where))
  return { marks, near: near && marks.length > 0, best: rank(marks.filter(b => !b.trashedAt), q, where, 5) }
})
/** The bookmark Enter opens. */
export const top = computed(() => found.value?.best[0])

const layout = computed<Arrange>(() => {
  const hit = found.value, q = !!hit
  return {
    //with only a few matches, the best one is easy to see where it is
    marks: hit ? hit.marks : sorted.value, best: hit && hit.marks.length > 3 ? hit.best : undefined, folders: folders.value, by: view.value.by, sort: view.value.sort, now: Date.now(), searching: q, itemsFirst: view.value.rows === 'cards',
    flipped: q ? searchFlipped.value : flipped.value,
    labels: {
      best: t('best'), favorites: t('favorites'), unsorted: t('unsorted'), untagged: t('untagged'), trash: t('trash'),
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
export const setTarget = (id: string | null) => { target.value = id; localStorage.setItem('target', id ?? ''); keepTarget() }
//saving without the panel happens in the worker, which can't read localStorage
const keepTarget = () => void db.remember('target', target.peek() || undefined).catch(() => {})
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
others.onmessage = ({ data }: MessageEvent<Data & { covers: Cover[]; saved?: string }>) => {
  apply(data)
  showCovers(data.covers)
  if (!data.saved) return
  //saved by the right-click menu or the shortcut, which leave the backup and the message to the panel
  if (data.bookmarks.length) changed()
  const b = marks.value.get(data.saved)
  if (live<Bookmark>(b)) notify(t(data.bookmarks.length ? 'savedTo' : 'savedIn', folderName(b.collectionId)), { label: t('edit'), run: () => { toast.value = undefined; openEditor(b) } })
}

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
async function commit(changes: Partial<Data>, covers: Cover[] = []): Promise<boolean> {
  const full: Data = { bookmarks: [], collections: [], ...changes }
  apply(full)
  showCovers(covers)
  const slow = setTimeout(() => notify(t('notStoredYet')), 4000)
  if (full.bookmarks.length || full.collections.length) changed()
  try {
    await db.save(full, covers)
    others.postMessage({ ...full, covers })
    return true
  } catch {
    pictures.value = new Map()
    await load()
    notify(t('notStored'))
    return false
  } finally { clearTimeout(slow) }
}

/* Covers */

//only what has been on screen lately is kept in memory; null means there is none
const pictures = signal<ReadonlyMap<string, string | null>>(new Map())
const KEEP = 240
let wanted = new Set<string>()

function showCovers(list: Cover[]) {
  if (!list.length) return
  const next = new Map(pictures.value)
  for (const c of list) { next.delete(c.key); next.set(c.key, c.data || null) }
  for (const old of next.keys()) { if (next.size <= KEEP) break; next.delete(old) }
  pictures.value = next
}
export const picture = (url: string) => pictures.value.get(urlKey(url))
/** Cards on screen ask for theirs; the requests of one frame become one read. */
export function wantPicture(url: string) {
  const key = urlKey(url)
  if (pictures.value.has(key)) return
  if (!wanted.size) requestAnimationFrame(async () => {
    const keys = [...wanted]
    wanted = new Set()
    const found = await db.covers(keys).catch(() => [])
    showCovers(keys.map((k, i) => found[i] ?? { key: k, data: '', updatedAt: 0 }))
  })
  wanted.add(key)
}

const setCover = (url: string, data: string) => commit({}, [{ key: urlKey(url), data, updatedAt: Date.now() }])
export const removeCover = (b: Bookmark) => setCover(b.url, '')
export const chooseCover = (b: Bookmark, file: File) => fromFile(file).then(data => setCover(b.url, data)).catch(() => notify(t('badPicture')))

export const autoCovers = signal(false)
const readAuto = async () => { autoCovers.value = localStorage.getItem('covers') === '1' && await permitted() }
export async function setAutoCovers(on: boolean) {
  //asking comes first: Chrome only allows it directly after a click
  const ok = on && await askPermission().catch(() => false)
  localStorage.setItem('covers', ok ? '1' : '')
  if (!on) await dropPermission().catch(() => false)
  await readAuto()
  if (ok) void fillCover()
}

/** Photographs the page in front if it is saved. Unless told to, leaves covers that exist or were removed on purpose. */
export async function fillCover(replace = false): Promise<void> {
  const b = pageMark.value
  if (!autoCovers.value || !b) return
  const key = urlKey(b.url)
  if (!replace && (await db.covers([key]))[0]) return
  const data = await photograph(url => pageId(url) === pageId(b.url)).catch(() => undefined)
  if (data) await setCover(b.url, data)
  else if (replace) notify(t('noPhoto'))
}

/* Undo */

let lastStep: (() => void) | undefined
/** Takes back the last change that offered it. Works after the message is gone, too. */
export const undo = () => lastStep?.()

type Steps<T> = [before: T[], done: (T | Tombstone)[], now: Map<string, T | Tombstone>]
function back<T extends Bookmark | Collection>(...[before, done, now]: Steps<T>): T[] {
  return before.flatMap((was, i) => {
    const did = done[i], is = now.get(was.id)
    if (live<T>(did)) return live<T>(is) ? [revert(was, did, is)] : []
    return is && !live<T>(is) ? [{ ...was, updatedAt: after(is) }] : []
  })
}
function offerUndo(message: string, before: { bookmarks: Bookmark[]; collections: Collection[] }, done: Data) {
  const run = () => {
    lastStep = undefined
    toast.value = undefined
    void commit({ bookmarks: back(before.bookmarks, done.bookmarks, marks.value), collections: back(before.collections, done.collections, cols.value) })
  }
  lastStep = run
  notify(message, { label: t('undo'), run })
}

/* Bookmarks */

const latest = (ids: Iterable<string>): Bookmark[] => [...ids].map(id => marks.value.get(id)).filter(b => live<Bookmark>(b))

/** Changes several bookmarks at once. With a message, offers to undo all of it. */
async function change(ids: Iterable<string>, set: (b: Bookmark) => Partial<Bookmark>, message?: string): Promise<boolean> {
  const before = latest(ids)
  if (!before.length) return false
  const done = before.map(b => revise(b, set(b))), ok = await commit({ bookmarks: done })
  if (ok && message) offerUndo(message, { bookmarks: before, collections: [] }, { bookmarks: done, collections: [] })
  return ok
}

export async function edit(b: Bookmark, set: Partial<Bookmark>) {
  const ok = await change([b.id], () => set)
  if (ok && set.url && urlKey(set.url) !== urlKey(b.url)) {
    const [old] = await db.covers([urlKey(b.url)])
    if (old?.data) await setCover(set.url, old.data)
  }
}
export const trash = (ids: string[]) => change(ids, () => ({ trashedAt: Date.now() }), ids.length > 1 ? t('removedMany', String(ids.length)) : t('removed'))
export const restore = (b: Bookmark) => edit(b, { trashedAt: null })
export const purge = (list: Bookmark[]) => commit({ bookmarks: list.map(b => bury(b.id, after(b))) }, list.map(b => ({ key: urlKey(b.url), data: '', updatedAt: Date.now() })))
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
export const pageMark = computed(() => {
  const b = page.value && findPage(bookmarks.value, page.value.url)
  return b && !b.trashedAt ? b : undefined
})

/** The open bookmark as it is now, or nothing once it is deleted here or in another window. */
export const current = computed(() => {
  const b = editing.value && marks.value.get(editing.value.id)
  return live<Bookmark>(b) && !b.trashedAt ? b : undefined
})
/** Set while the panel shows a page that was saved a moment ago. */
export const fresh = signal(false)
export const openEditor = (b: Bookmark, justSaved = false) => batch(() => { fresh.value = justSaved; editing.value = b })

/** Folders and tags the user is likely to want: first those used for the same site, then recent ones. */
export function suggest(b: Bookmark): { folders: string[]; tags: string[] } {
  const site = host(b.url), folderScore = new Map<string, number>(), tagScore = new Map<string, number>()
  const others = bookmarks.value.filter(x => x.id !== b.id && !x.trashedAt).sort((x, y) => y.createdAt - x.createdAt)
  others.forEach((x, i) => {
    const near = host(x.url) === site ? 100 : 0, points = near + (i < 30 ? 30 - i : 0)
    const add = (m: Map<string, number>, k: string, n: number) => { if (n) m.set(k, (m.get(k) || 0) + n) }
    if (x.collectionId && folderTitles.value.has(x.collectionId)) add(folderScore, x.collectionId, points)
    for (const tag of x.tags.map(cleanTag)) if (tag) add(tagScore, tag, points + (x.collectionId && x.collectionId === b.collectionId ? 50 : 0))
  })
  const best = (m: Map<string, number>) => [...m].sort((x, y) => y[1] - x[1]).map(([k]) => k)
  return { folders: best(folderScore).filter(id => id !== b.collectionId).slice(0, 3), tags: best(tagScore) }
}

async function readPage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  page.value = isWeb(tab?.url) ? { url: tab.url, title: tab.title || tab.url } : undefined
  //a link saved from the menu has no title until its page is opened
  const b = pageMark.value
  if (b && b.title === b.url && !editing.value && tab?.title && tab.status !== 'loading' && !b.url.includes(tab.title)) void edit(b, { title: tab.title })
}

export async function add(url: string, title: string, to: { folder?: string | null; tag?: string }): Promise<Bookmark | undefined> {
  const saved = placed(findPage(bookmarks.value, url), url, title, to)
  return await commit({ bookmarks: [saved] }) ? saved : undefined
}
export async function savePage() {
  await readPage()
  if (!page.value) return
  if (pageMark.value) return openEditor(pageMark.value)
  const saved = await add(page.value.url, page.value.title, { folder: targetFolder.value })
  if (!saved) return
  openEditor(saved, true)
  if (autoCovers.value) await fillCover(true)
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
  const old = folders.value.find(c => c.id === id)
  if (old && old.title === title && old.parentId === parentId) return old.id
  const c: Collection = old ? revise(old, { title, parentId }) : { id: crypto.randomUUID(), title, parentId, updatedAt: Date.now() }
  if (!await commit({ collections: [c] })) return undefined
  if (old) offerUndo(old.parentId === parentId ? t('folderRenamed', title) : t('folderMoved', title, parentId ? folderName(parentId) : t('topLevel')),
    { bookmarks: [], collections: [old] }, { bookmarks: [], collections: [c] })
  if (parentId && !flipped.value.has(`folder:${parentId}`)) toggle({ key: `folder:${parentId}` })
  return c.id
}
export const canNest = (id: string, into: string | null) => !into || !branch(folderRows.value, id).has(into)
export function nestFolder(id: string, into: string | null) {
  const c = folders.value.find(x => x.id === id)
  if (c && c.parentId !== into && canNest(id, into)) void saveFolder(id, c.title, into)
}
/** Bookmarks inside are kept and become unsorted. */
export async function removeFolder(id: string) {
  const ids = branch(folderRows.value, id), name = folderName(id)
  const before = { collections: folders.value.filter(c => ids.has(c.id)), bookmarks: bookmarks.value.filter(b => b.collectionId && ids.has(b.collectionId)) }
  const done: Data = { collections: before.collections.map(c => bury(c.id, after(c))), bookmarks: before.bookmarks.map(b => revise(b, { collectionId: null })) }
  if (await commit(done)) offerUndo(t('folderRemoved', name), before, done)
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

export async function exportFile(withCovers: boolean) {
  const covers = withCovers ? await db.allCovers() : []
  const now = new Date(), day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([serialize(everything(), covers)], { type: 'application/json' }))
  link.download = `pebble-${day}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  lastExport.value = +now
  localStorage.setItem('exported', String(+now))
}

export interface Preview { name: string; parsed: Parsed; result: Merge; covers: Cover[] }

/** Covers in the file that are newer than ours and belong to a bookmark we will have. */
async function newerCovers({ covers }: Parsed, { changes }: Merge): Promise<Cover[]> {
  if (!covers.length) return []
  const all = new Map([...everything().bookmarks, ...changes.bookmarks].map(b => [b.id, b]))
  const keys = new Set([...all.values()].filter(b => live<Bookmark>(b)).map(b => urlKey(b.url)))
  const ours = await db.covers(covers.map(c => c.key))
  return covers.filter((c, i) => (c.data ? keys.has(c.key) : !!ours[i]) && c.updatedAt > (ours[i]?.updatedAt ?? -1))
}

export async function readFile(file: File): Promise<Preview | string> {
  try {
    const parsed = parse(await file.text())
    const result = merge(everything(), parsed.data, parsed.foreign)
    return { name: file.name, parsed, result, covers: await newerCovers(parsed, result) }
  } catch (e) {
    return t(e instanceof FileError ? `file_${e.reason}` as const : 'file_unknown')
  }
}
export async function importFile({ parsed }: Preview) {
  //worked out again: something may have changed while the preview was open
  const result = merge(everything(), parsed.data, parsed.foreign), { changes, added, updated, removed } = result
  if (await commit(changes, await newerCovers(parsed, result))) notify(t('imported', String(added), String(updated + removed)))
}

export function start() {
  void load().then(() => startBackup(() => {
    const all = everything()
    return status.value === 'ready' && (all.bookmarks.length || all.collections.length) ? serialize(all) : undefined
  }))
  void navigator.storage?.persist?.()
  keepTarget()
  //the menu starts out in the system language
  effect(() => {
    choice.value
    for (const [id, title] of [['save-page', t('menuPage')], ['save-link', t('menuLink')]] as const) chrome.contextMenus.update(id, { title }, () => void chrome.runtime.lastError)
  })
  void readAuto()
  chrome.permissions.onRemoved.addListener(readAuto)
  let settle: ReturnType<typeof setTimeout>
  const look = () => {
    readPage().catch(() => { page.value = undefined })
    //gives the page a moment to paint
    clearTimeout(settle)
    settle = setTimeout(() => void fillCover().catch(() => {}), 900)
  }
  look()
  addEventListener('focus', look)
  chrome.tabs.onActivated.addListener(look)
  chrome.tabs.onUpdated.addListener((_, info, tab) => { if (tab.active && (info.url || info.title || info.status === 'complete')) look() })
}
