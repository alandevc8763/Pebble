import { isCover, type Cover } from './covers'
import { isWeb, live, type Bookmark, type Collection, type Data, type Edits, type Tombstone } from './model'

export class FileError extends Error { constructor(readonly reason: 'unknown' | 'newer' | 'empty') { super(reason) } }
export interface Parsed { data: Data; covers: Cover[]; foreign: boolean; skipped: number }

const VERSION = 1

export const serialize = (data: Data, covers: Cover[] = []): string =>
  JSON.stringify({ format: 'pebble', version: VERSION, exportedAt: new Date().toISOString(), ...data, ...(covers.length && { covers }) })

export function parse(content: string): Parsed {
  const body = content.replace(/^\uFEFF/, '').trimStart()
  const parsed = body[0] === '{' ? fromPebble(body) : body[0] === '<' ? fromHtml(body) : fromCsv(body)
  if (!parsed.data.bookmarks.length && !parsed.data.collections.length) throw new FileError('empty')
  return parsed
}

/* Pebble */

const str = (v: unknown) => typeof v === 'string' ? v : ''
const num = (v: unknown, or = 0) => typeof v === 'number' && Number.isFinite(v) ? v : or

const edits = (v: unknown): { edits?: Edits } => {
  if (!v || typeof v !== 'object') return {}
  return { edits: Object.fromEntries(Object.entries(v).filter(([k, n]) => k !== '__proto__' && typeof n === 'number' && Number.isFinite(n))) }
}

function fromPebble(body: string): Parsed {
  let json: any
  try { json = JSON.parse(body) } catch { throw new FileError('unknown') }
  if (json.format !== 'pebble' || !Array.isArray(json.bookmarks) || !Array.isArray(json.collections)) throw new FileError('unknown')
  if (json.version > VERSION) throw new FileError('newer')
  let skipped = 0
  //files can be edited by hand: only known fields with the right types get in
  const clean = <T extends { id: string }>(list: any[], one: (r: any) => T | undefined): (T | Tombstone)[] => list.flatMap(r => {
    const ok = r && typeof r.id === 'string' && r.id
    const value = !ok ? undefined : r.purged === true ? { id: r.id, updatedAt: num(r.updatedAt), purged: true as const } : one(r)
    if (!value) skipped++
    return value ? [value] : []
  })
  return {
    foreign: false,
    covers: (Array.isArray(json.covers) ? json.covers as any[] : []).flatMap(c => c && str(c.key) && (c.data === '' || isCover(c.data)) ? [{ key: c.key, data: c.data, updatedAt: num(c.updatedAt) }] : []),
    data: {
      bookmarks: clean<Bookmark>(json.bookmarks, r => isWeb(r.url) ? {
        id: r.id, url: r.url, title: str(r.title) || r.url, note: str(r.note),
        tags: Array.isArray(r.tags) ? r.tags.filter((x: unknown) => typeof x === 'string' && x) : [],
        collectionId: str(r.collectionId) || null, favorite: r.favorite === true,
        createdAt: num(r.createdAt), updatedAt: num(r.updatedAt), trashedAt: num(r.trashedAt) || null, ...edits(r.edits)
      } : undefined),
      collections: clean<Collection>(json.collections, r => str(r.title) ? {
        id: r.id, title: r.title, parentId: str(r.parentId) || null, updatedAt: num(r.updatedAt), ...edits(r.edits)
      } : undefined)
    },
    get skipped() { return skipped }
  }
}

/* Raindrop.io and browsers */

function builder() {
  const data: Data = { bookmarks: [], collections: [] }, folders = new Map<string, string>()
  let skipped = 0
  return {
    folder(path: string[]): string | null {
      let parentId: string | null = null, key = ''
      for (const title of path) {
        key += '\n' + title
        let id = folders.get(key)
        if (!id) {
          folders.set(key, id = crypto.randomUUID())
          data.collections.push({ id, title, parentId, updatedAt: Date.now() })
        }
        parentId = id
      }
      return parentId
    },
    add(url: string, b: Partial<Bookmark>) {
      if (!isWeb(url)) { skipped++; return }
      const createdAt = b.createdAt || Date.now()
      data.bookmarks.push({
        id: crypto.randomUUID(), url, title: b.title?.trim() || url, note: b.note?.trim() || '', tags: b.tags || [],
        collectionId: b.collectionId ?? null, favorite: !!b.favorite, createdAt, updatedAt: createdAt, trashedAt: null
      })
    },
    done: (): Parsed => ({ data, covers: [], foreign: true, skipped })
  }
}
const tagList = (s: string | null | undefined) => [...new Set((s || '').split(',').map(x => x.trim()).filter(Boolean))]
const yes = (s: string | null | undefined) => /^(true|1|yes)$/i.test(s || '')
function date(s: string | null | undefined): number {
  if (!s) return 0
  if (/^\d+$/.test(s)) { const n = Number(s); return n > 1e14 ? n / 1000 : n > 1e11 ? n : n * 1000 }
  return Date.parse(s) || 0
}
//where Raindrop.io puts bookmarks that have no collection
const pathOf = (path: string[]) => path.length === 1 && path[0] === 'Unsorted' ? [] : path

function fromHtml(body: string): Parsed {
  const doc = new DOMParser().parseFromString(body, 'text/html'), out = builder(), path: string[] = []
  if (!doc.querySelector('dl, a[href]')) throw new FileError('unknown')
  const walk = (list: Element) => {
    let title = ''
    //parsers nest these unclosed tags differently, so follow document order instead of the exact shape
    const visit = (el: Element) => {
      if (el.matches('h3')) title = el.textContent?.trim() || ''
      else if (el.matches('dl')) {
        if (title) path.push(title)
        const pushed = !!title
        title = ''
        walk(el)
        if (pushed) path.pop()
      } else if (el.matches('a[href]')) {
        const attr = (n: string) => el.getAttribute(n), dd = el.closest('dt')?.nextElementSibling
        const note = dd?.matches('dd') ? [...dd.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('') : ''
        out.add(attr('href')!, {
          title: el.textContent || '', note, tags: tagList(attr('tags')), collectionId: out.folder(pathOf(path)),
          favorite: yes(attr('data-important')) || yes(attr('data-favorite')), createdAt: date(attr('add_date'))
        })
      } else for (const child of el.children) visit(child)
    }
    for (const child of list.children) visit(child)
  }
  walk(doc.body)
  return out.done()
}

function csvRows(s: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!
    if (quoted) {
      if (c !== '"') cell += c
      else if (s[i + 1] === '"') { cell += '"'; i++ }
      else quoted = false
    } else if (c === '"' && !cell) quoted = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = '' }
    else cell += c
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows
}

function fromCsv(body: string): Parsed {
  const [head = [], ...rows] = csvRows(body), names = head.map(h => h.trim().toLowerCase())
  const column = (...options: string[]) => names.findIndex(n => options.includes(n))
  const at = {
    url: column('url', 'link'), title: column('title'), note: column('note'), excerpt: column('excerpt', 'description'),
    folder: column('folder', 'collection'), tags: column('tags'), created: column('created'), favorite: column('favorite', 'important')
  }
  if (at.url < 0) throw new FileError('unknown')
  const out = builder()
  for (const row of rows) {
    if (row.length === 1 && !row[0]) continue
    const get = (i: number) => i < 0 ? '' : row[i] || ''
    out.add(get(at.url).trim(), {
      title: get(at.title), note: get(at.note) || get(at.excerpt), tags: tagList(get(at.tags)),
      collectionId: out.folder(pathOf(get(at.folder).split('/').map(x => x.trim()).filter(Boolean))),
      favorite: yes(get(at.favorite)), createdAt: date(get(at.created))
    })
  }
  return out.done()
}

export const contents = (d: Data) => d.bookmarks.filter(b => live<Bookmark>(b)).length
