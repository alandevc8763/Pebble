import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { backup, chooseFolder, inTab, openInTab, resume, stopBackup } from './backup'
import { choice, choose, locale, names, t } from './i18n'
import { branch, isWeb } from './model'
import {
  addTags, autoCovers, chooseCover, clearSelection, fillCover, pageMark, picture, current, folderName, folderPath, fresh, removeCover, setAutoCovers, edit, exportFile, folderRows, folders, importFile, lastExport, readFile, removeFolder, removeTag, renameTag, saveFolder,
  selection, suggest, targetFolder, trash, visit, type Preview
} from './store'
import { cleanTag, host } from './tree'
import { CoverImage, Danger, Icon, IconButton, Sheet, SiteIcon, TagInput, withTyped } from './ui'
import { place, scrollToRow, useWindow } from './virtual'

type Close = { onClose: () => void }

const Options = ({ without }: { without?: Set<string> }) => <>{folderRows.value.filter(r => !without?.has(r.id)).map(r =>
  <option key={r.id} value={r.id}>{'\u2003'.repeat(Math.min(r.depth, 6)) + r.title}</option>)}</>

/** Picks a folder, or makes one on the spot. */
export function FolderPicker({ label, value, onPick, onClose }: Close & { label: string; value?: string | null; onPick: (id: string | null) => void }) {
  const [text, setText] = useState(''), [at, setAt] = useState(0), box = useRef<HTMLDivElement>(null)
  const q = text.trim(), all = folderRows.value
  const list = useMemo(() => {
    const up: string[] = [], every = all.map(r => { up.length = r.depth; const path = up.join(' / '); up[r.depth] = r.title; return { ...r, path } })
    const found = q ? every.filter(r => r.title.toLowerCase().includes(q.toLowerCase())).map(r => ({ ...r, depth: 0 })) : [{ id: '', title: t('unsorted'), depth: 0, path: '' }, ...every]
    const exact = every.some(r => r.title.toLowerCase() === q.toLowerCase())
    return q && !exact ? [...found, { id: 'new', title: t('createFolder', q), depth: 0, path: '' }] : found
  }, [q, all])
  const heights = useMemo(() => list.map(() => 34), [list]), w = useWindow(box, heights)
  const pick = async (id: string) => {
    const to = id === 'new' ? await saveFolder(undefined, q, null) : id || null
    if (to === undefined) return
    onClose()
    onPick(to)
  }
  const step = (n: number) => { const to = Math.max(0, Math.min(list.length - 1, at + n)); setAt(to); scrollToRow(box.current!, w.tops[to]!, 34) }
  return (
    <Sheet label={label} onClose={onClose}>
      <div class="search">
        <Icon name="search" />
        <input data-first value={text} placeholder={t('findFolder')} aria-label={t('findFolder')} role="combobox" aria-expanded="true" aria-controls="folders" aria-activedescendant={`folder-${at}`} autocomplete="off"
          onInput={e => { setText(e.currentTarget.value); setAt(0) }}
          onKeyDown={e => {
            if (e.isComposing) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); step(e.key === 'ArrowDown' ? 1 : -1) }
            if (e.key === 'Enter' && list[at]) { e.preventDefault(); void pick(list[at]!.id) }
          }} />
      </div>
      <div class="scroll" ref={box} onScroll={w.onScroll}>
        <div class="rows" id="folders" role="listbox" aria-label={label} style={{ height: `${w.total}px` }}>
          {list.slice(w.from, w.to).map((r, n) => {
            const i = w.from + n
            return <div key={r.id} id={`folder-${i}`} class="row choice" role="option" aria-selected={(value ?? '') === r.id && r.id !== 'new'} data-active={i === at}
              style={{ ...place(w.tops[i]!, 34), paddingInlineStart: `${16 + Math.min(r.depth, 8) * 16}px` }} onClick={() => pick(r.id)}>
              <Icon name={r.id === 'new' ? 'plus' : r.id ? 'folder' : 'inbox'} /><span class="title">{r.title}</span>{q && r.path && <small>{r.path}</small>}
              {(value ?? '') === r.id && r.id !== 'new' && <Icon name="check" />}
            </div>
          })}
        </div>
      </div>
    </Sheet>
  )
}

export function FolderSheet({ id, parent: inside, onClose }: Close & { id?: string; parent?: string }) {
  const now = folders.value.find(c => c.id === id)
  const [title, setTitle] = useState(now?.title ?? ''), [parent, setParent] = useState(now?.parentId ?? inside ?? '')
  const own = useMemo(() => id ? branch(folderRows.value, id) : undefined, [id])
  return (
    <Sheet label={t(id ? 'editFolder' : 'newFolder')} onClose={onClose}>
      <form class="fields" onSubmit={e => {
        e.preventDefault()
        if (!title.trim()) return
        void saveFolder(id, title.trim(), parent || null)
        onClose()
      }}>
        <label>{t('name')}<input data-first required value={title} onInput={e => setTitle(e.currentTarget.value)} /></label>
        <label>{t('inside')}<select value={parent} onChange={e => setParent(e.currentTarget.value)}><option value="">{t('topLevel')}</option><Options without={own} /></select></label>
        <button class="primary">{t('save')}</button>
        {id && <div class="apart"><p>{t('removeFolderNote')}</p><Danger label={t('removeFolder')} onClick={() => { void removeFolder(id); onClose() }} /></div>}
      </form>
    </Sheet>
  )
}

export function TagSheet({ id, onClose }: Close & { id: string }) {
  const [name, setName] = useState(id)
  return (
    <Sheet label={t('editTag')} onClose={onClose}>
      <form class="fields" onSubmit={e => {
        e.preventDefault()
        const to = cleanTag(name)
        if (!to) return
        if (to !== id) void renameTag(id, to)
        onClose()
      }}>
        <label>{t('name')}<input data-first required value={name} onInput={e => setName(e.currentTarget.value)} /></label>
        <p>{t('tagRenameNote')}</p>
        <button class="primary">{t('save')}</button>
        <div class="apart"><p>{t('removeTagNote')}</p><Danger label={t('removeTag')} onClick={() => { void removeTag(id); onClose() }} /></div>
      </form>
    </Sheet>
  )
}

export function AddTagsSheet({ onClose }: Close) {
  const [tags, setTags] = useState<string[]>([])
  return (
    <Sheet label={t('addTags')} onClose={onClose}>
      <form class="fields" onSubmit={e => {
        e.preventDefault()
        const all = withTyped(tags, e.currentTarget)
        if (all.length) { void addTags([...selection.value], all); clearSelection() }
        onClose()
      }}>
        <TagInput first value={tags} onChange={setTags} />
        <button class="primary">{t('save')}</button>
      </form>
    </Sheet>
  )
}

/**
  Opens right after saving, and for editing later. The bookmark is already stored, so every change is kept
  as it is made and there is nothing to confirm: closing in any way is safe.
*/
export function BookmarkSheet({ onClose }: Close) {
  const b = current.value, first = useRef(b).current!
  const [title, setTitle] = useState(first.title), [note, setNote] = useState(first.note), [url, setUrl] = useState(first.url)
  const [bad, setBad] = useState(false), [picking, setPicking] = useState(false)
  const form = useRef<HTMLFormElement>(null), menu = useRef<HTMLDivElement>(null), justSaved = useRef(fresh.value).current
  const likely = useMemo(() => suggest(first), []), tags = b?.tags.map(cleanTag).filter(Boolean) ?? []

  //typing is stored after a short pause, and at once when the panel goes away
  const typed = useRef({ title, note })
  typed.current = { title, note }
  const keep = () => {
    const now = current.value
    if (!now) return
    const next = { title: typed.current.title.replace(/\s+/g, ' ').trim() || now.url, note: typed.current.note.trim() }
    if (next.title !== now.title || next.note !== now.note) void edit(now, next)
  }
  useEffect(() => { const id = setTimeout(keep, 500); return () => clearTimeout(id) }, [title, note])
  useEffect(() => { addEventListener('pagehide', keep); return () => removeEventListener('pagehide', keep) }, [])
  useEffect(() => { if (!b) onClose() }, [!b])

  const setTags = (next: string[]) => { if (b && next.join('\n') !== b.tags.join('\n')) void edit(b, { tags: next }) }
  const setFolder = (id: string | null) => { if (b && id !== b.collectionId) void edit(b, { collectionId: id }) }
  const keepUrl = () => {
    const next = url.trim(), ok = isWeb(next)
    setBad(!ok)
    if (ok && b && next !== b.url) void edit(b, { url: next })
    return ok
  }
  const finish = () => {
    if (!keepUrl()) return
    keep()
    if (form.current) setTags(withTyped(tags, form.current))
    onClose()
  }
  const act = (run: () => void) => () => { menu.current?.hidePopover(); run() }
  if (!b) return null
  const cover = picture(b.url), site = host(b.url)
  return (
    <Sheet label={t(justSaved ? 'savedNow' : 'editBookmark')} saved={justSaved} onClose={finish} actions={<>
      <IconButton name="star" label={t(b.favorite ? 'unfavorite' : 'favorite')} on={b.favorite} onClick={() => edit(b, { favorite: !b.favorite })} />
      {pageMark.value?.id !== b.id && <IconButton name="external" label={t('openPage')} onClick={() => visit(b)} />}
    </>}>
      <form class="editor" noValidate ref={form} onSubmit={e => { e.preventDefault(); finish() }}>
        <div class="scroll">
          <div class="hero">
            <button type="button" class="thumb" popovertarget="cover-menu" aria-label={t('changeCover')} title={t('changeCover')}><CoverImage url={b.url} /><span><Icon name="pencil" /></span></button>
            <div>
              <textarea class="name" data-first rows={2} aria-label={t('title')} placeholder={t('title')} value={title} onInput={e => setTitle(e.currentTarget.value)}
                onKeyDown={e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); finish() } }} />
              <small class="site"><SiteIcon url={b.url} /><span>{site}</span></small>
            </div>
          </div>
          <div id="cover-menu" class="menu" popover="auto" ref={menu}>
            <label class="file">{t('choosePicture')}<input type="file" accept="image/*" onChange={e => {
              const input = e.currentTarget, file = input.files?.[0]
              menu.current?.hidePopover()
              if (file) void chooseCover(b, file)
              input.value = ''
            }} /></label>
            {autoCovers.value && pageMark.value?.id === b.id && <button type="button" onClick={act(() => void fillCover(true))}>{t('photograph')}</button>}
            {cover && <button type="button" onClick={act(() => void removeCover(b))}>{t('removePicture')}</button>}
          </div>
          <div class="grid">
            <span id="l-folder">{t('folder')}</span>
            <div>
              <button type="button" class="pick" aria-haspopup="dialog" aria-labelledby="l-folder v-folder" onClick={() => setPicking(true)}>
                <Icon name={b.collectionId ? 'folder' : 'inbox'} /><span class="title" id="v-folder">{folderPath(b.collectionId)}</span><Icon name="chevron" />
              </button>
              {!b.collectionId && likely.folders.length > 0 && <div class="ideas">{likely.folders.map(id =>
                <button type="button" class="chip" key={id} title={folderPath(id)} onClick={() => setFolder(id)}><Icon name="folder" />{folderName(id)}</button>)}</div>}
            </div>
            <span>{t('tagsField')}</span>
            <TagInput value={tags} onChange={setTags} likely={likely.tags} />
            <label for="f-note">{t('note')}</label>
            <textarea id="f-note" rows={3} placeholder={t('addNote')} value={note} onInput={e => setNote(e.currentTarget.value)} />
            <label for="f-url">{t('address')}</label>
            <div><input id="f-url" type="url" aria-invalid={bad} value={url} onInput={e => { setUrl(e.currentTarget.value); setBad(false) }} onBlur={keepUrl} />
              {bad && <em role="alert">{t('badAddress')}</em>}</div>
          </div>
          <p class="when">{t('savedOn', new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(b.createdAt))}</p>
        </div>
        <div class="foot">
          <button type="button" class="plain delete" onClick={() => { void trash([b.id]); onClose() }}><Icon name="trash" />{t('delete')}</button>
          <small>{t('autosaved')}</small>
          <button class="primary">{t('done')}</button>
        </div>
      </form>
      {picking && <FolderPicker label={t('moveTo')} value={b.collectionId} onPick={setFolder} onClose={() => setPicking(false)} />}
    </Sheet>
  )
}

function BackupSection() {
  const [refused, setRefused] = useState(false), { state, folder, at } = backup.value
  const run = async (act: () => Promise<boolean>) => { setRefused(false); setRefused(!await act()) }
  return <section>
    <h2>{t('backup')}</h2>
    <p>{t('backupNote')}</p>
    {state === 'off' ? <button class="primary" onClick={() => run(chooseFolder)}>{t('chooseFolder')}</button> : <>
      <p class="folder"><Icon name="folder" /><strong>{folder}</strong></p>
      {state === 'on' ? <p>{at ? t('backedUp', new Date(at).toLocaleString(locale.value)) : t('backupSoon')}</p>
        : <p class="warn" role="alert">{t(state === 'paused' ? 'backupPaused' : 'backupFailed')}</p>}
      <div class="pair">
        {state === 'paused' && <button class="primary" onClick={() => run(resume)}>{t('resumeBackup')}</button>}
        <button class="plain" onClick={() => run(chooseFolder)}>{t('changeFolder')}</button>
        <button class="plain" onClick={() => { setRefused(false); void stopBackup() }}>{t('stopBackup')}</button>
      </div>
    </>}
    {refused && <p class="warn" role="alert">{t('backupRefused')}</p>}
    {refused && !inTab.value && <button class="link" onClick={openInTab}>{t('openInTab')}</button>}
  </section>
}

function QuickSaveSection() {
  const [key, setKey] = useState<string>()
  useEffect(() => {
    //the shortcut can be changed in another tab while this is open
    const read = () => void chrome.commands.getAll().then(all => setKey(all.find(c => c.name === 'save-page')?.shortcut ?? ''))
    read()
    addEventListener('focus', read)
    return () => removeEventListener('focus', read)
  }, [])
  return <section>
    <h2>{t('quickSave')}</h2>
    <p>{t('quickSaveNote', folderName(targetFolder.value))}</p>
    {key !== undefined && <p>{key ? <>{t('shortcut')} <kbd>{key}</kbd></> : t('noShortcut')}</p>}
    <button class="link" onClick={() => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })}>{t('changeShortcut')}</button>
  </section>
}

export function SettingsSheet({ onClose }: Close) {
  const [preview, setPreview] = useState<Preview | string>(), [withCovers, setWithCovers] = useState(true)
  const p = typeof preview === 'object' ? preview : undefined, r = p?.result
  const lines = r ? [['added', r.added], ['updated', r.updated], ['deleted', r.removed], ['newCollections', r.collections], ['covers', p!.covers.length], ['same', r.same], ['skipped', p!.parsed.skipped]] as const : []
  const nothing = r && !r.changes.bookmarks.length && !r.changes.collections.length && !p!.covers.length
  return (
    <Sheet label={t('settings')} onClose={onClose}>
      <div class="fields">
        <BackupSection />
        <QuickSaveSection />
        <section>
          <h2>{t('export')}</h2>
          <p>{t('exportNote')}</p>
          <button class="primary" data-first onClick={() => exportFile(withCovers)}>{t('export')}</button>
          <label class="tick"><input type="checkbox" checked={withCovers} onChange={e => setWithCovers(e.currentTarget.checked)} />{t('withCovers')}</label>
          <p class={lastExport.value || backup.value.state === 'on' ? '' : 'warn'}>{lastExport.value ? t('lastExport', new Date(lastExport.value).toLocaleString(locale.value)) : t('neverExported')}</p>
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
          <h2>{t('covers')}</h2>
          <label class="tick"><input type="checkbox" checked={autoCovers.value} onChange={e => { const box = e.currentTarget; void setAutoCovers(box.checked).then(() => { box.checked = autoCovers.value }) }} />{t('autoCovers')}</label>
          <p>{t('coversNote')}</p>
        </section>
        <section>
          <h2 id="language">{t('language')}</h2>
          <select aria-labelledby="language" value={choice.value} onChange={e => choose(e.currentTarget.value)}>
            <option value="">{t('followSystem')}</option>
            {Object.entries(names).map(([id, name]) => <option key={id} value={id} lang={id}>{name}</option>)}
          </select>
        </section>
      </div>
    </Sheet>
  )
}
