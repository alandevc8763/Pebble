import { signal } from '@preact/signals'
import { render } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { backup, openInTab, resume } from './backup'
import { t } from './i18n'
import { Outline, type Edit } from './outline'
import { AddTagsSheet, BookmarkSheet, FolderPicker, FolderSheet, SettingsSheet, TagSheet } from './sheets'
import {
  autoCovers, clearSelection, editing, foldAll, folderName, found, load, move, notify, openEditor, page, pageMark, query, reveal, savePage, selection, setTarget, setView, start, status,
  targetFolder, toast, top, total, trash, tree, undo, view, visit, type View
} from './store'
import { Icon, IconButton } from './ui'

const modes = ['folders', 'tags', 'sites', 'dates'] as const

function Choices<K extends 'sort' | 'rows' | 'open'>({ name, title, options }: { name: K; title: string; options: [View[K], string][] }) {
  return <fieldset><legend>{title}</legend>{options.map(([value, label]) =>
    <label key={value}><input type="radio" name={name} checked={view.value[name] === value} onChange={() => setView({ [name]: value })} />{label}</label>)}</fieldset>
}

const ViewMenu = ({ onCovers }: { onCovers: () => void }) => (
  <div id="view" popover="auto" role="dialog" aria-label={t('view')}>
    <Choices name="sort" title={t('sort')} options={[['newest', t('newest')], ['oldest', t('oldest')], ['title', t('byTitle')], ['site', t('bySite')]]} />
    <Choices name="rows" title={t('rows')} options={[['comfortable', t('comfortable')], ['compact', t('compact')], ['cards', t('cards')]]} />
    {view.value.rows === 'cards' && !autoCovers.value && <button type="button" class="hint" onClick={onCovers}>{t('coversHint')}</button>}
    <Choices name="open" title={t('openIn')} options={[['new', t('newTab')], ['current', t('thisTab')]]} />
    <div class="pair">
      <button type="button" class="plain" onClick={() => foldAll(true)}>{t('expandAll')}</button>
      <button type="button" class="plain" onClick={() => foldAll(false)}>{t('collapseAll')}</button>
    </div>
  </div>
)

function Main({ onSettings, onEdit }: { onSettings: () => void; onEdit: (e: Edit) => void }) {
  if (status.value === 'failed') return <div class="problem" role="alert"><span>{t('failed')}</span><button onClick={load}>{t('retry')}</button></div>
  if (status.value !== 'ready') return <>
    {status.value === 'slow' && <p class="empty" role="status">{t('slow')}</p>}
    <div class="skeleton" aria-label={t('loading')}>{Array.from({ length: 7 }, (_, i) => <div key={i}><i /><b style={{ width: `${70 - (i * 17) % 40}%` }} /></div>)}</div>
  </>
  if (tree.value.length && !(view.value.by === 'tags' && !query.value.trim() && !tree.value.some(r => r.kind === 'group' && r.type === 'tag'))) return <>{found.value?.near && <p class="near" role="status">{t('near')}</p>}<Outline onEdit={onEdit} /></>
  if (query.value.trim()) return <p class="empty">{t('noResults')}</p>
  if (total.value) return <><p class="empty">{t(view.value.by === 'tags' ? 'noTagsYet' : 'empty')}</p>{tree.value.length > 0 && <Outline onEdit={onEdit} />}</>
  return <div class="empty"><p>{t('empty')}</p><p>{t('start')}</p><button class="plain" onClick={onSettings}>{t('files')}</button></div>
}

/** Always answers "is this page saved, and where?" */
function PageBar({ onTarget }: { onTarget: () => void }) {
  const at = page.value, mark = pageMark.value, ready = status.value === 'ready'
  return <>
    <div class="now">
      <span class="title">{at ? mark?.title ?? at.title : t('cantSave')}</span>
      {at && (mark
        ? <button class="where" onClick={() => reveal(mark)}><Icon name="check" /><span>{t('savedIn', folderName(mark.collectionId))}</span></button>
        : <button class="where" disabled={!ready} aria-haspopup="dialog" onClick={onTarget}><Icon name="folder" /><span>{t('saveTo', folderName(targetFolder.value))}</span></button>)}
    </div>
    {mark ? <button class="plain" onClick={() => openEditor(mark)}><Icon name="pencil" />{t('edit')}</button>
      : <button class="primary" disabled={!ready || !at} onClick={() => savePage().catch(() => notify(t('cantSave')))}><Icon name="plus" />{t('savePage')}</button>}
  </>
}

const dismissed = signal(localStorage.getItem('backupHint') === 'no')
/** Speaks up when backups have stopped, and once when there are none. */
function BackupNotice({ onSettings }: { onSettings: () => void }) {
  const { state } = backup.value, trouble = state === 'paused' || state === 'failed'
  if (status.value !== 'ready' || (!trouble && (state !== 'off' || dismissed.value || total.value < 10))) return null
  return <aside class="notice" data-trouble={trouble} role={trouble ? 'alert' : undefined}>
    <span>{t(state === 'paused' ? 'backupPaused' : state === 'failed' ? 'backupFailed' : 'backupHint')}</span>
    {state === 'paused' ? <button onClick={async () => { if (!await resume()) void openInTab() }}>{t('resumeBackup')}</button> : <button onClick={onSettings}>{t(trouble ? 'settings' : 'setUp')}</button>}
    {!trouble && <IconButton name="close" label={t('dismiss')} onClick={() => { dismissed.value = true; localStorage.setItem('backupHint', 'no') }} />}
  </aside>
}

type Open = Edit | { sheet: 'settings' | 'target' | 'move' | 'addTags' }

function App() {
  const [open, setOpen] = useState<Open | undefined>(() => location.hash === '#backup' ? { sheet: 'settings' } : undefined)
  const close = () => setOpen(undefined)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'z' && (e.metaKey || e.ctrlKey) && !e.shiftKey && !(e.target as Element).matches('input:not([type=radio]), textarea') && !document.querySelector('.sheet')) {
        e.preventDefault()
        return undo()
      }
      //with nothing focused, as when the panel has just opened, typing searches right away
      const typing = e.target === document.body && e.key.length === 1 && e.key !== ' ' && !e.metaKey && !e.ctrlKey && !e.altKey
      if ((e.key !== '/' && !typing) || (e.target as Element).matches('input, textarea, select') || document.querySelector('.sheet')) return
      if (e.key === '/') e.preventDefault()
      document.getElementById('search')?.focus()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])
  const ready = status.value === 'ready', busy = !!open || !!editing.value, n = selection.value.size
  return (
    <>
      <header class="top" inert={busy}>
        <div class="line">
          <div class="search" role="search">
            <Icon name="search" />
            <input id="search" value={query.value} placeholder={t('search')} aria-label={t('search')} autocomplete="off"
              onInput={e => { query.value = e.currentTarget.value }}
              onKeyDown={e => {
                if (e.isComposing) return
                if (e.key === 'Escape') query.value = ''
                if (e.key === 'Enter' && top.value) { e.preventDefault(); void visit(top.value) }
                if (e.key === 'ArrowDown') { e.preventDefault(); document.getElementById('outline')?.focus() }
              }} />
            {query.value && <IconButton name="close" label={t('clear')} onClick={() => { query.value = '' }} />}
          </div>
          <button class="icon" disabled={!ready} title={t('settings')} aria-label={t('settings')} onClick={() => setOpen({ sheet: 'settings' })}><Icon name="settings" /></button>
        </div>
        <div class="line">
          <div class="modes" role="radiogroup" aria-label={t('groupBy')}>
            {modes.map(m => <label key={m}><input type="radio" name="by" checked={view.value.by === m} onChange={() => setView({ by: m })} /><span>{t(m)}</span></label>)}
          </div>
          <button class="icon" disabled={!ready} title={t('newFolder')} aria-label={t('newFolder')} onClick={() => setOpen({ sheet: 'folder' })}><Icon name="plus" /></button>
          <button class="icon" popovertarget="view" title={t('view')} aria-label={t('view')}><Icon name="sort" /></button>
        </div>
        <ViewMenu onCovers={() => { document.getElementById('view')?.hidePopover(); setOpen({ sheet: 'settings' }) }} />
      </header>
      {!busy && <BackupNotice onSettings={() => setOpen({ sheet: 'settings' })} />}
      <main inert={busy}><Main onSettings={() => setOpen({ sheet: 'settings' })} onEdit={setOpen} /></main>
      <footer inert={busy} data-picking={n > 0}>
        {n > 0 ? <>
          <strong>{t('selected', n.toLocaleString())}</strong>
          <button class="plain" onClick={() => setOpen({ sheet: 'move' })} title={t('moveTo')} aria-label={t('moveTo')}><Icon name="folder" /></button>
          <button class="plain" onClick={() => setOpen({ sheet: 'addTags' })} title={t('addTags')} aria-label={t('addTags')}><Icon name="tag" /></button>
          <button class="plain" onClick={() => { void trash([...selection.value]); clearSelection() }} title={t('remove')} aria-label={t('remove')}><Icon name="trash" /></button>
          <IconButton name="close" label={t('clearSelection')} onClick={clearSelection} />
        </> : <PageBar onTarget={() => setOpen({ sheet: 'target' })} />}
      </footer>
      {open?.sheet === 'settings' && <SettingsSheet onClose={close} />}
      {open?.sheet === 'folder' && <FolderSheet id={open.id} parent={open.parent} onClose={close} />}
      {open?.sheet === 'tag' && <TagSheet id={open.id} onClose={close} />}
      {open?.sheet === 'target' && <FolderPicker label={t('folder')} value={targetFolder.value} onPick={setTarget} onClose={close} />}
      {open?.sheet === 'move' && <FolderPicker label={t('moveTo')} onPick={to => { void move([...selection.value], to); clearSelection() }} onClose={close} />}
      {open?.sheet === 'addTags' && <AddTagsSheet onClose={close} />}
      {editing.value && <BookmarkSheet key={editing.value.id} onClose={() => { editing.value = undefined }} />}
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
