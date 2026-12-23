import { useMemo, useRef, useState } from 'preact/hooks'
import { choice, choose, locale, names, t } from './i18n'
import { branch, isWeb, urlKey, type Bookmark } from './model'
import {
  addTags, autoCovers, chooseCover, clearSelection, fillCover, pageKey, picture, removeCover, setAutoCovers, edit, exportFile, folderRows, folders, importFile, lastExport, readFile, removeFolder, removeTag, renameTag, saveFolder,
  selection, type Preview
} from './store'
import { cleanTag } from './tree'
import { CoverImage, Danger, Icon, Sheet, TagInput, withTyped } from './ui'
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

export function BookmarkSheet({ b, onClose }: Close & { b: Bookmark }) {
  const [draft, setDraft] = useState({ title: b.title, url: b.url, collectionId: b.collectionId ?? '', note: b.note })
  const [tags, setTags] = useState(b.tags.map(cleanTag).filter(Boolean)), [bad, setBad] = useState(false), cover = picture(b.url)
  const field = (key: keyof typeof draft) => ({ value: draft[key], onInput: (e: { currentTarget: { value: string } }) => setDraft({ ...draft, [key]: e.currentTarget.value }) })
  return (
    <Sheet label={t('editBookmark')} onClose={onClose}>
      <form class="fields" noValidate onSubmit={e => {
        e.preventDefault()
        const url = draft.url.trim()
        if (!isWeb(url)) return setBad(true)
        void edit(b, { url, title: draft.title.trim() || url, note: draft.note.trim(), collectionId: draft.collectionId || null, tags: withTyped(tags, e.currentTarget) })
        onClose()
      }}>
        <div class="picture">
          <CoverImage url={b.url} />
          <div>
            <label class="plain file">{t('choosePicture')}<input type="file" accept="image/*" onChange={e => {
              const input = e.currentTarget, file = input.files?.[0]
              if (file) void chooseCover(b, file)
              input.value = ''
            }} /></label>
            {autoCovers.value && pageKey.value === urlKey(b.url) && <button type="button" class="link" onClick={() => fillCover(true)}>{t('photograph')}</button>}
            {cover && <button type="button" class="link" onClick={() => removeCover(b)}>{t('removePicture')}</button>}
          </div>
        </div>
        <label>{t('title')}<input data-first {...field('title')} /></label>
        <label>{t('folder')}<select {...field('collectionId')}><option value="">{t('unsorted')}</option><Options /></select></label>
        <div class="field"><span>{t('tagsField')}</span><TagInput value={tags} onChange={setTags} /></div>
        <label>{t('note')}<textarea rows={4} {...field('note')} /></label>
        <label>{t('address')}<input type="url" aria-invalid={bad} {...field('url')} />{bad && <em role="alert">{t('badAddress')}</em>}</label>
        <button class="primary">{t('save')}</button>
      </form>
    </Sheet>
  )
}

export function SettingsSheet({ onClose }: Close) {
  const [preview, setPreview] = useState<Preview | string>(), [withCovers, setWithCovers] = useState(true)
  const p = typeof preview === 'object' ? preview : undefined, r = p?.result
  const lines = r ? [['added', r.added], ['updated', r.updated], ['deleted', r.removed], ['newCollections', r.collections], ['covers', p!.covers.length], ['same', r.same], ['skipped', p!.parsed.skipped]] as const : []
  const nothing = r && !r.changes.bookmarks.length && !r.changes.collections.length && !p!.covers.length
  return (
    <Sheet label={t('settings')} onClose={onClose}>
      <div class="fields">
        <section>
          <h2>{t('export')}</h2>
          <p>{t('exportNote')}</p>
          <button class="primary" data-first onClick={() => exportFile(withCovers)}>{t('export')}</button>
          <label class="tick"><input type="checkbox" checked={withCovers} onChange={e => setWithCovers(e.currentTarget.checked)} />{t('withCovers')}</label>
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
