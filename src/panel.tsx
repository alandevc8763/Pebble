import { render, type ComponentChildren } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { choice, choose as chooseLanguage, locale, names, t } from './i18n'
import { branch, isWeb, type Bookmark } from './model'
import {
  SYSTEM, collections, counts, edit, editing, exportFile, go, importFile, lastExport, load, notify, place, purge, query,
  readFile, removeCollection, restore, rows, saveCollection, savePage, shown, start, status, titleOf, toast, trash, trashed,
  type Preview
} from './store'
import { Virtual } from './virtual'

const paths = {
  chevron: 'M4 6l4 4 4-4',
  search: 'M7 12A5 5 0 107 2a5 5 0 000 10zM11 11l3 3',
  close: 'M4 4l8 8M12 4l-8 8',
  plus: 'M8 3v10M3 8h10',
  pencil: 'M3 13l.7-3L10.500 3.200l2.300 2.300L6 12.300z',
  settings: 'M2 5h6M12 5h2M10 3v4M2 11h2M8 11h6M6 9v4',
  star: 'M8 2l1.8 3.8 4.2.5-3.1 2.9.8 4.1L8 11.300l-3.700 2 .8-4.100L2 6.300l4.200-.5z',
  trash: 'M3 4.500h10M6.500 4.500V3h3v1.500M4.500 4.500l.5 8.500h6l.5-8.500',
  restore: 'M3 7h6.500a3 3 0 010 6H6M5.500 4.500L3 7l2.500 2.500'
}
const Icon = ({ name, fill }: { name: keyof typeof paths; fill?: boolean }) => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill={fill ? 'currentColor' : 'none'}
    stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d={paths[name]} /></svg>
)
const IconButton = ({ name, label, onClick, on }: { name: keyof typeof paths; label: string; onClick: () => void; on?: boolean }) => (
  <button type="button" class={on ? 'icon on' : 'icon'} title={label} aria-label={label} aria-pressed={on} onClick={onClick}><Icon name={name} fill={on} /></button>
)

/** Deletes only on the second press. */
function Danger({ label, onClick }: { label: string; onClick: () => void }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => { if (armed) { const id = setTimeout(() => setArmed(false), 4000); return () => clearTimeout(id) } }, [armed])
  return <button type="button" class={armed ? 'danger armed' : 'danger'} onClick={() => armed ? onClick() : setArmed(true)}>{armed ? t('sure') : label}</button>
}

function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: ComponentChildren }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    ;(box.current!.querySelector<HTMLElement>('[data-first]') ?? box.current!).focus()
    return () => { requestAnimationFrame(() => before?.isConnected && before.focus()) }
  }, [])
  return (
    <div class="sheet" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} ref={box}
      onKeyDown={e => { if (e.key === 'Escape' && !e.isComposing) { e.stopPropagation(); onClose() } }}>
      <div class="bar"><h1>{label}</h1><IconButton name="close" label={t('close')} onClick={onClose} /></div>
      {children}
    </div>
  )
}

//served by the browser from its own store: no request leaves the machine
const favicon = (link: string) => chrome.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(link)}&size=32`)
const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url } }

function BookmarkRow({ b }: { b: Bookmark }) {
  const where = b.collectionId && b.collectionId !== place.value ? titleOf(b.collectionId) : ''
  return (
    <div class="row">
      <a href={isWeb(b.url) ? b.url : undefined} target="_blank" rel="noreferrer" title={b.title}>
        <img src={favicon(b.url)} width="16" height="16" alt="" loading="lazy" />
        <span class="text">
          <span class="title">{b.title}</span>
          <span class="meta">{[host(b.url), where, ...b.tags.map(x => '#' + x)].filter(Boolean).join(' · ')}</span>
        </span>
      </a>
      <span class="actions">
        {b.trashedAt ? <>
          <IconButton name="restore" label={t('restore')} onClick={() => restore(b)} />
          <Danger label={t('purge')} onClick={() => purge([b])} />
        </> : <>
          <IconButton name="star" label={t(b.favorite ? 'unfavorite' : 'favorite')} on={b.favorite} onClick={() => edit(b, { favorite: !b.favorite })} />
          <IconButton name="pencil" label={t('edit')} onClick={() => { editing.value = b }} />
          <IconButton name="trash" label={t('remove')} onClick={() => trash(b)} />
        </>}
      </span>
    </div>
  )
}

const Problem = ({ text }: { text: string }) =>
  <div class="problem" role="alert"><span>{text}</span><button onClick={load}>{t('retry')}</button></div>

function List({ onFiles }: { onFiles: () => void }) {
  if (status.value === 'failed') return <Problem text={t('failed')} />
  if (status.value !== 'ready') return <>
    {status.value === 'slow' && <p class="empty" role="status">{t('slow')}</p>}
    <div class="skeleton" aria-label={t('loading')}>
      {Array.from({ length: 6 }, (_, i) => <div key={i}><i /><span><b style={{ width: `${80 - (i * 17) % 40}%` }} /><b style={{ width: '35%' }} /></span></div>)}
    </div>
  </>
  const items = shown.value
  if (!items.length) {
    if (query.value.trim()) return <p class="empty">{t('noResults')}</p>
    const fresh = place.value === 'all'
    return <div class="empty"><p>{t('empty')}</p>{fresh && <><p>{t('start')}</p><button class="plain" onClick={onFiles}>{t('files')}</button></>}</div>
  }
  return <>
    {place.value === 'trash' && !query.value.trim() && <div class="strip"><Danger label={t('emptyTrash')} onClick={() => purge(trashed())} /></div>}
    <Virtual items={items} height={54} id={b => b.id} render={b => <BookmarkRow b={b} />} scope={`${place.value}/${query.value}`} label={titleOf(place.value)} />
  </>
}

function Places({ onClose, onEdit }: { onClose: () => void; onEdit: (id?: string) => void }) {
  const [filter, setFilter] = useState('')
  const q = filter.trim().toLowerCase(), all = rows.value
  const list = useMemo(() => {
    const every = [...SYSTEM.map(id => ({ id: id as string, title: t(id), depth: 0 })), ...all]
    return q ? every.filter(r => r.title.toLowerCase().includes(q)).map(r => ({ ...r, depth: 0 })) : every
  }, [q, all])
  const choose = (id: string) => { go(id); onClose() }
  return (
    <Sheet label={t('collections')} onClose={onClose}>
      <form class="search" onSubmit={e => { e.preventDefault(); const hit = q && list[0]; if (hit) choose(hit.id) }}>
        <Icon name="search" />
        <input data-first value={filter} placeholder={t('findCollection')} aria-label={t('findCollection')} onInput={e => setFilter(e.currentTarget.value)} />
      </form>
      {!list.length ? <p class="empty grow">{t('noCollections')}</p> :
        <Virtual items={list} height={34} id={r => r.id} scope={q} label={t('collections')} render={r => {
          const n = counts.value.get(r.id) || 0
          return <div class="place">
            <button class="choice" aria-current={r.id === place.value} style={{ paddingInlineStart: `${16 + Math.min(r.depth, 6) * 16}px` }} onClick={() => choose(r.id)}>
              <span>{r.title}</span>{n > 0 && <small>{n.toLocaleString(locale.value)}</small>}
            </button>
            {!(SYSTEM as readonly string[]).includes(r.id) && <IconButton name="pencil" label={`${t('edit')}: ${r.title}`} onClick={() => onEdit(r.id)} />}
          </div>
        }} />}
      <div class="foot"><button class="plain" onClick={() => onEdit()}><Icon name="plus" />{t('newCollection')}</button></div>
    </Sheet>
  )
}

const Options = ({ without }: { without?: Set<string> }) => <>{rows.value.filter(r => !without?.has(r.id)).map(r =>
  <option key={r.id} value={r.id}>{'\u2003'.repeat(Math.min(r.depth, 6)) + r.title}</option>)}</>

function CollectionSheet({ id, onClose }: { id?: string; onClose: () => void }) {
  const now = collections.value.find(c => c.id === id)
  const [title, setTitle] = useState(now?.title ?? '')
  const [parent, setParent] = useState(now ? now.parentId ?? '' : '')
  const own = useMemo(() => id ? branch(rows.value, id) : undefined, [id])
  return (
    <Sheet label={t(id ? 'editCollection' : 'newCollection')} onClose={onClose}>
      <form class="fields" onSubmit={async e => {
        e.preventDefault()
        if (!title.trim()) return
        const saved = await saveCollection(id, title.trim(), parent || null)
        if (saved && !id) go(saved)
        onClose()
      }}>
        <label>{t('name')}<input data-first required value={title} onInput={e => setTitle(e.currentTarget.value)} /></label>
        <label>{t('inside')}<select value={parent} onChange={e => setParent(e.currentTarget.value)}><option value="">{t('topLevel')}</option><Options without={own} /></select></label>
        <button class="primary">{t('save')}</button>
        {id && <div class="apart"><p>{t('removeCollectionNote')}</p><Danger label={t('removeCollection')} onClick={() => { void removeCollection(id); onClose() }} /></div>}
      </form>
    </Sheet>
  )
}

function BookmarkSheet({ b, onClose }: { b: Bookmark; onClose: () => void }) {
  const [draft, setDraft] = useState({ title: b.title, url: b.url, collectionId: b.collectionId ?? '', tags: b.tags.join(', '), note: b.note })
  const [bad, setBad] = useState(false)
  const field = (key: keyof typeof draft) => ({ value: draft[key], onInput: (e: { currentTarget: { value: string } }) => setDraft({ ...draft, [key]: e.currentTarget.value }) })
  return (
    <Sheet label={t('editBookmark')} onClose={onClose}>
      <form class="fields" noValidate onSubmit={e => {
        e.preventDefault()
        const url = draft.url.trim()
        if (!isWeb(url)) return setBad(true)
        void edit(b, {
          url, title: draft.title.trim() || url, note: draft.note.trim(), collectionId: draft.collectionId || null,
          tags: [...new Set(draft.tags.split(/[,，、]/).map(x => x.trim().replace(/^#/, '')).filter(Boolean))]
        })
        onClose()
      }}>
        <label>{t('title')}<input data-first {...field('title')} /></label>
        <label>{t('address')}<input type="url" aria-invalid={bad} {...field('url')} />{bad && <em role="alert">{t('badAddress')}</em>}</label>
        <label>{t('collection')}<select {...field('collectionId')}><option value="">{t('unsorted')}</option><Options /></select></label>
        <label>{t('tags')}<input {...field('tags')} /></label>
        <label>{t('note')}<textarea rows={4} {...field('note')} /></label>
        <button class="primary">{t('save')}</button>
      </form>
    </Sheet>
  )
}

function SettingsSheet({ onClose }: { onClose: () => void }) {
  const [preview, setPreview] = useState<Preview | string>()
  const p = typeof preview === 'object' ? preview : undefined, r = p?.result
  const lines = r ? [['added', r.added], ['updated', r.updated], ['deleted', r.removed], ['newCollections', r.collections], ['same', r.same], ['skipped', p!.parsed.skipped]] as const : []
  const nothing = r && !r.changes.bookmarks.length && !r.changes.collections.length
  return (
    <Sheet label={t('settings')} onClose={onClose}>
      <div class="fields">
        <section>
          <h2>{t('export')}</h2>
          <p>{t('exportNote')}</p>
          <button class="primary" data-first onClick={exportFile}>{t('export')}</button>
          <p class={lastExport.value ? '' : 'warn'}>{lastExport.value ? t('lastExport', new Date(lastExport.value).toLocaleString(locale.value)) : t('neverExported')}</p>
        </section>
        <section>
          <h2>{t('importTitle')}</h2>
          <p>{t('importNote')}</p>
          <label class="plain file">{t('import')}
            <input type="file" accept=".json,.html,.htm,.csv" onChange={async e => {
              const input = e.currentTarget, file = input.files?.[0]
              if (file) setPreview(await readFile(file))
              input.value = '' //lets the same file be chosen again
            }} />
          </label>
          {typeof preview === 'string' && <p class="warn" role="alert">{preview}</p>}
          {p && <div class="preview" role="status">
            <strong>{p.name}</strong>
            <dl>{lines.filter(([, n]) => n > 0).map(([k, n]) => <div key={k}><dt>{t(k)}</dt><dd>{n.toLocaleString(locale.value)}</dd></div>)}</dl>
            {nothing ? <p>{t('nothingNew')}</p> : <div class="pair">
              <button class="primary" onClick={() => { void importFile(p); onClose() }}>{t('importNow')}</button>
              <button class="plain" onClick={() => setPreview(undefined)}>{t('cancel')}</button>
            </div>}
          </div>}
        </section>
        <section>
          <h2 id="language">{t('language')}</h2>
          <select aria-labelledby="language" value={choice.value} onChange={e => chooseLanguage(e.currentTarget.value)}>
            <option value="">{t('followSystem')}</option>
            {Object.entries(names).map(([id, name]) => <option key={id} value={id} lang={id}>{name}</option>)}
          </select>
        </section>
      </div>
    </Sheet>
  )
}

type Open = { sheet: 'places' | 'settings' } | { sheet: 'collection'; id?: string }

function App() {
  const [open, setOpen] = useState<Open>()
  const close = () => setOpen(undefined)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || (e.target as Element).matches('input, textarea, select') || document.querySelector('.sheet')) return
      e.preventDefault()
      document.getElementById('search')?.focus()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])
  const ready = status.value === 'ready', busy = !!open || !!editing.value, n = shown.value.length
  return (
    <>
      <header class="top" inert={busy}>
        <div class="bar">
          <button class="picker" aria-haspopup="dialog" disabled={!ready} onClick={() => setOpen({ sheet: 'places' })}>
            <span>{titleOf(place.value) || t('collections')}</span><Icon name="chevron" />
          </button>
          {n > 0 && <small>{n.toLocaleString(locale.value)}</small>}
          <button class="icon" disabled={!ready} title={t('settings')} aria-label={t('settings')} onClick={() => setOpen({ sheet: 'settings' })}><Icon name="settings" /></button>
        </div>
        <div class="search" role="search">
          <Icon name="search" />
          <input id="search" value={query.value} placeholder={t('search')} aria-label={t('search')} autocomplete="off"
            onInput={e => { query.value = e.currentTarget.value }} onKeyDown={e => { if (e.key === 'Escape' && !e.isComposing) query.value = '' }} />
          {query.value && <IconButton name="close" label={t('clear')} onClick={() => { query.value = '' }} />}
        </div>
      </header>
      <main class="list" inert={busy}><List onFiles={() => setOpen({ sheet: 'settings' })} /></main>
      <footer inert={busy}>
        <button class="primary" disabled={!ready} onClick={() => savePage().catch(() => notify(t('cantSave')))}><Icon name="plus" />{t('savePage')}</button>
      </footer>
      {open?.sheet === 'places' && <Places onClose={close} onEdit={id => setOpen({ sheet: 'collection', id })} />}
      {open?.sheet === 'collection' && <CollectionSheet id={open.id} onClose={close} />}
      {open?.sheet === 'settings' && <SettingsSheet onClose={close} />}
      {editing.value && <BookmarkSheet key={editing.value.id} b={editing.value} onClose={() => { editing.value = undefined }} />}
      <div class="toast" role="status" data-show={!!toast.value}>
        {toast.value && <><span>{toast.value.text}</span>{toast.value.action && <button onClick={toast.value.action.run}>{toast.value.action.label}</button>}</>}
      </div>
    </>
  )
}

const root = document.getElementById('app')!
root.replaceChildren()
render(<App />, root)
start()
