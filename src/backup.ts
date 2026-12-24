import { computed, signal } from '@preact/signals'
import * as db from './db'

/*
  Writes a copy of everything to a folder the user picked, shortly after each change.
  Every device has files of its own, one a day, so a folder can be shared and a bad day can be undone.
*/

type Folder = FileSystemDirectoryHandle & {
  queryPermission(o: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission(o: { mode: 'readwrite' }): Promise<PermissionState>
  keys(): AsyncIterable<string>
}
const ACCESS = { mode: 'readwrite' } as const, KEEP = 14, WAIT = 1500

/** `paused`: Chrome wants to be asked again. `failed`: the folder is gone or can't be written to. */
const state = signal<'off' | 'on' | 'paused' | 'failed'>('off')
const folder = signal<Folder | undefined>(undefined)
const at = signal(Number(localStorage.getItem('backedUp')) || 0)
export const backup = computed(() => ({ state: state.value, folder: folder.value?.name ?? '', at: at.value }))

let device = localStorage.getItem('device')
if (!device) localStorage.setItem('device', device = crypto.randomUUID().slice(0, 6))

const windows = new BroadcastChannel('pebble-backup')
let read: () => string | undefined = () => undefined
let timer: ReturnType<typeof setTimeout>

const nameFor = (d: Date) => `pebble-backup-${device}-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`

async function write(): Promise<void> {
  clearTimeout(timer)
  await navigator.locks.request('backup', async () => {
    const to = folder.value, token = localStorage.getItem('unsaved'), text = to && read()
    //never write an empty library: right after losing everything, it would replace a good copy
    if (!to || !text) return
    try {
      if (await to.queryPermission(ACCESS) !== 'granted') { state.value = 'paused'; return }
      const file = await to.getFileHandle(nameFor(new Date()), { create: true }), out = await file.createWritable(), body = new Blob([text])
      //the old content stays in place until close() succeeds
      await out.write(body)
      await out.close()
      if ((await file.getFile()).size !== body.size) throw new Error('incomplete')
      if (localStorage.getItem('unsaved') === token) localStorage.removeItem('unsaved')
      await db.remember('unsaved', undefined)
      state.value = 'on'
      at.value = Date.now()
      localStorage.setItem('backedUp', String(at.value))
      windows.postMessage('written')
    } catch (e) {
      state.value = (e as DOMException).name === 'NotAllowedError' ? 'paused' : 'failed'
      return
    }
    await tidy(to).catch(() => {})
  })
}

/** Keeps the newest files of this device. Touches nothing else in the folder. */
async function tidy(to: Folder) {
  const mine: string[] = [], pattern = new RegExp(`^pebble-backup-${device}-\\d{4}-\\d\\d-\\d\\d\\.json$`)
  for await (const name of to.keys()) if (pattern.test(name)) mine.push(name)
  for (const name of mine.sort().slice(0, -KEEP)) await to.removeEntry(name)
}

/** Something is about to change. If the panel closes before the copy is made, the next one makes it. */
export function changed() {
  if (!folder.value) return
  localStorage.setItem('unsaved', crypto.randomUUID())
  clearTimeout(timer)
  timer = setTimeout(() => void write(), WAIT)
}

async function recall() {
  folder.value = await db.recall<Folder>('folder').catch(() => undefined)
  if (!folder.value) { state.value = 'off'; return }
  state.value = await folder.value.queryPermission(ACCESS).catch(() => 'prompt') === 'granted' ? 'on' : 'paused'
}

/** Call once the bookmarks are loaded. */
export async function startBackup(content: () => string | undefined) {
  read = content
  windows.onmessage = async ({ data }) => {
    if (data === 'folder') await recall()
    else if (folder.value) { state.value = 'on'; at.value = Number(localStorage.getItem('backedUp')) || 0 }
  }
  await recall()
  if (state.value === 'on' && (localStorage.getItem('unsaved') || await db.recall('unsaved'))) await write()
}

/** False when no folder was chosen, or Chrome didn't get to ask for access. */
export async function chooseFolder(): Promise<boolean> {
  const pick = (window as unknown as { showDirectoryPicker(o: object): Promise<Folder> }).showDirectoryPicker
  try {
    const to = await pick.call(window, { id: 'pebble-backup', mode: 'readwrite', startIn: 'documents' })
    if (await to.queryPermission(ACCESS) !== 'granted' && await to.requestPermission(ACCESS) !== 'granted') return false
    await db.remember('folder', to)
    folder.value = to
  } catch { return false }
  windows.postMessage('folder')
  await write()
  return true
}

/** After Chrome let the access lapse. False when it could not be renewed from here. */
export async function resume(): Promise<boolean> {
  if (await folder.value?.requestPermission(ACCESS).catch(() => 'denied') !== 'granted') return false
  await write()
  return state.value === 'on'
}

/** Files already written stay. */
export async function stopBackup() {
  clearTimeout(timer)
  await db.remember('folder', undefined)
  localStorage.removeItem('unsaved')
  folder.value = undefined
  state.value = 'off'
  windows.postMessage('folder')
}

/** A tab can show Chrome's permission question where the side panel can't. */
export const openInTab = () => chrome.tabs.create({ url: chrome.runtime.getURL('panel.html#backup') })
export const inTab = signal(false)
void chrome.tabs.getCurrent().then(tab => { inTab.value = !!tab }).catch(() => {})
