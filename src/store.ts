import { batch, computed, signal } from '@preact/signals'
import * as db from './db'
import { FileError, parse, serialize, type Parsed } from './files'
import { branch, bury, flatten, isWeb, live, matcher, merge, urlKey, type Bookmark, type Collection, type Data, type Merge } from './model'

export const t = (key: string, ...args: string[]) => chrome.i18n.getMessage(key, args)

export type Place = 'all' | 'unsorted' | 'favorites' | 'trash' | (string & {})
export const SYSTEM = ['all', 'unsorted', 'favorites', 'trash'] as const

interface Toast { text: string; action?: { label: string; run: () => void } }

export const status = signal<'loading' | 'slow' | 'ready' | 'failed'>('loading')
export const place = signal<Place>(localStorage.getItem('place') || 'all')
export const query = signal('')
export const toast = signal<Toast | undefined>(undefined)
export const lastExport = signal(Number(localStorage.getItem('exported')) || 0)

const marks = signal(new Map<string, Data['bookmarks'][number]>())
const cols = signal(new Map<string, Data['collections'][number]>())

const bookmarks = computed(() => [...marks.value.values()].filter(b => live<Bookmark>(b)).sort((a, b) => b.createdAt - a.createdAt))
export const collections = computed(() => [...cols.value.values()].filter(c => live<Collection>(c)))
export const rows = computed(() => flatten(collections.value))
export const titles = computed(() => new Map(collections.value.map(c => [c.id, c.title])))

export const counts = computed(() => {
  const n = new Map<string, number>(), add = (k: string) => n.set(k, (n.get(k) || 0) + 1)
  for (const b of bookmarks.value) {
    if (b.trashedAt) { add('trash'); continue }
    add('all')
    if (b.favorite) add('favorites')
    add(b.collectionId ?? 'unsorted')
  }
  //nested bookmarks count towards their parents. Walking back up from the last row keeps this one pass
  const r = rows.value, path: number[] = []
  const parent = r.map((row, i) => { path.length = row.depth; path[row.depth] = i; return row.depth ? path[row.depth - 1]! : -1 })
  for (let i = r.length - 1; i >= 0; i--)
    if (parent[i]! >= 0) { const p = r[parent[i]!]!.id; n.set(p, (n.get(p) || 0) + (n.get(r[i]!.id) || 0)) }
  return n
})

export const shown = computed(() => {
  const at = place.value, inside = (SYSTEM as readonly string[]).includes(at) ? undefined : branch(rows.value, at)
  const match = query.value.trim() ? matcher(query.value) : undefined
  return bookmarks.value.filter(b =>
    (at === 'trash') === !!b.trashedAt &&
    (at !== 'favorites' || b.favorite) &&
    (at !== 'unsorted' || !b.collectionId) &&
    (!inside || (b.collectionId !== null && inside.has(b.collectionId))) &&
    (!match || match(b)))
})

export const titleOf = (id: Place | null): string =>
  id === null ? t('unsorted') : (SYSTEM as readonly string[]).includes(id) ? t(id) : titles.value.get(id) ?? ''

let toastTimer: ReturnType<typeof setTimeout>
export function notify(text: string, action?: Toast['action']) {
  toast.value = { text, action }
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toast.value = undefined }, action ? 7000 : 3500)
}

export function go(to: Place) {
  localStorage.setItem('place', to)
  batch(() => { place.value = to; query.value = '' })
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
  if (status.value === 'ready' && !titleOf(place.value)) go('all')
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
      if (!titleOf(place.value)) go('all')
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

export const edit = (b: Bookmark, set: Partial<Bookmark>) => {
  const now = marks.value.get(b.id)
  return commit({ bookmarks: [{ ...(live<Bookmark>(now) ? now : b), ...set, updatedAt: Date.now() }] })
}
export async function trash(b: Bookmark) {
  if (await edit(b, { trashedAt: Date.now() }))
    notify(t('removed'), { label: t('undo'), run: () => { toast.value = undefined; void restore(b) } })
}
export const restore = (b: Bookmark) => edit(b, { trashedAt: null })
export const purge = (list: Bookmark[]) => commit({ bookmarks: list.map(b => bury(b.id, Date.now())) })
export const trashed = () => bookmarks.value.filter(b => b.trashedAt)

export const editing = signal<Bookmark | undefined>(undefined)

export async function savePage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!isWeb(tab?.url)) return notify(t('cantSave'))
  const key = urlKey(tab.url), found = bookmarks.value.find(b => urlKey(b.url) === key)
  const change = (b: Bookmark) => ({ label: t('edit'), run: () => { toast.value = undefined; editing.value = b } })
  if (found && !found.trashedAt) return notify(t('already'), change(found))
  const at = titles.value.has(place.value) ? place.value : null, now = Date.now()
  const b: Bookmark = found
    ? { ...found, trashedAt: null, updatedAt: now }
    : { id: crypto.randomUUID(), url: tab.url, title: tab.title || tab.url, note: '', tags: [], collectionId: at, favorite: false, createdAt: now, updatedAt: now, trashedAt: null }
  if (await commit({ bookmarks: [b] })) notify(t('saved', titleOf(b.collectionId)), change(b))
}

/* Collections */

export async function saveCollection(id: string | undefined, title: string, parentId: string | null) {
  const c: Collection = { id: id ?? crypto.randomUUID(), title, parentId, updatedAt: Date.now() }
  return await commit({ collections: [c] }) ? c.id : undefined
}
/** Bookmarks inside are kept and become unsorted. */
export function removeCollection(id: string) {
  const ids = branch(rows.value, id), now = Date.now()
  return commit({
    collections: [...ids].map(x => bury(x, now)),
    bookmarks: bookmarks.value.filter(b => b.collectionId && ids.has(b.collectionId)).map(b => ({ ...b, collectionId: null, updatedAt: now }))
  })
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
    return t(e instanceof FileError ? `file_${e.reason}` : 'file_unknown')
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
}
