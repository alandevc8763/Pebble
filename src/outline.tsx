import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { t } from './i18n'
import { isWeb, words, type Bookmark } from './model'
import {
  canDrop, clearSelection, drop, edit, folderName, openEditor, pageMark, purge, query, restore, revealed, select, selection,
  toggle, top, trash, trashed, tree, view, visit, type Dragged
} from './store'
import { cleanTag, host, type GroupRow, type GroupType, type TreeRow } from './tree'
import { Danger, Icon, IconButton, CoverImage, Mark, SiteIcon, type IconName } from './ui'
import { place, scrollToRow, useWidth, useWindow } from './virtual'

const GROUP = 32, PINNED = 3
const CARD = 150, GAP = 8, EDGE = 10
const icons: Record<GroupType, IconName> = { best: 'search', folder: 'folder', tag: 'tag', site: 'folder', date: 'date', favorites: 'star', unsorted: 'inbox', untagged: 'inbox', trash: 'trash' }
const inset = (depth: number) => ({ paddingInlineStart: `${8 + Math.min(depth, 8) * 16}px` })

export type Edit = { sheet: 'folder'; id?: string; parent?: string } | { sheet: 'tag'; id: string }

let dragging: Dragged | undefined
const LINK = 'text/uri-list'

/** A link dragged in from a web page. */
function dropped(data: DataTransfer): Dragged | undefined {
  const url = data.getData(LINK).split(/\r?\n/).find(x => x && x[0] !== '#')
  if (!isWeb(url)) return
  const link = new DOMParser().parseFromString(data.getData('text/html'), 'text/html').querySelector('a')
  return { url, title: link?.textContent?.trim() || url }
}

export function Outline({ onEdit }: { onEdit: (what: Edit) => void }) {
  const rows = tree.value, compact = view.value.rows === 'compact', height = compact ? 30 : 46
  const box = useRef<HTMLDivElement>(null)
  const cards = view.value.rows === 'cards', wide = useWidth(box) - 2 * EDGE
  const columns = Math.max(1, Math.min(6, Math.floor((wide + GAP) / (CARD + GAP)))), cardWidth = Math.floor((wide - GAP * (columns - 1)) / columns)
  const cardHeight = Math.round(cardWidth * 0.625) + 60
  //cards of one line share a top: only the last of them takes up height
  const { heights, column } = useMemo(() => {
    const column: number[] = []
    const heights = rows.map((r, i) => {
      if (r.kind !== 'item') { column.push(0); return GROUP }
      if (!cards) { column.push(0); return height }
      const before = rows[i - 1], next = rows[i + 1]
      column.push(before?.kind === 'item' ? (column[i - 1]! + 1) % columns : 0)
      return column[i] === columns - 1 || next?.kind !== 'item' ? cardHeight + GAP : 0
    })
    return { heights, column }
  }, [rows, height, cards, columns, cardHeight])
  const w = useWindow(box, heights)
  const [active, setActive] = useState<string>()
  const [over, setOver] = useState<string>()
  const linger = useRef<ReturnType<typeof setTimeout>>()
  const index = rows.findIndex(r => r.key === active)

  useLayoutEffect(() => { box.current!.scrollTop = 0 }, [view.value.by, view.value.sort, query.value])
  //the arrow keys start from the best match
  useLayoutEffect(() => { if (top.value) setActive(rows.find(r => r.kind === 'item' && r.b.id === top.value!.id)?.key) }, [query.value])
  useEffect(() => {
    const at = rows.findIndex(r => r.key === revealed.value)
    if (at < 0) return
    box.current!.scrollTop = w.tops[at]! - w.size / 2
    setActive(revealed.value)
    revealed.value = undefined
  }, [revealed.value, rows])

  const group = (r: TreeRow | undefined) => r?.kind === 'group' ? r : r && rows[r.parent] as GroupRow | undefined
  const go = (to: number) => {
    const next = Math.max(0, Math.min(rows.length - 1, to)), r = rows[next]
    if (!r) return
    setActive(r.key)
    scrollToRow(box.current!, w.tops[next]!, cards && r.kind === 'item' ? cardHeight : heights[next]!, Math.min(r.depth, PINNED) * GROUP)
  }
  /** To the line above or below, keeping the column. */
  const line = (by: 1 | -1) => {
    if (index < 0) return go(0)
    let i = index
    while (rows[i] && w.tops[i] === w.tops[index]) i += by
    if (!rows[i]) return
    let first = i, last = i
    while (first > 0 && w.tops[first - 1] === w.tops[i]) first--
    while (last < rows.length - 1 && w.tops[last + 1] === w.tops[i]) last++
    go(Math.min(first + column[index]!, last))
  }
  const onKeyDown = (e: KeyboardEvent) => {
    //buttons inside a row handle their own keys
    if (e.target !== box.current || e.metaKey || e.ctrlKey || e.altKey) return
    const r = rows[index]
    const act: Record<string, (() => void) | undefined> = {
      ArrowDown: () => line(1), ArrowUp: () => line(-1), Home: () => go(0), End: () => go(rows.length - 1),
      ArrowRight: r?.kind === 'group' ? () => r.open ? go(index + 1) : toggle(r) : cards && rows[index + 1]?.kind === 'item' ? () => go(index + 1) : undefined,
      ArrowLeft: r ? () => cards && rows[index - 1]?.kind === 'item' && r.kind === 'item' ? go(index - 1) : r.kind === 'group' && r.open ? toggle(r) : r.parent >= 0 && go(r.parent) : undefined,
      Enter: r?.kind === 'group' ? () => toggle(r) : r?.kind === 'item' ? () => void visit(r.b) : undefined,
      ' ': r?.kind === 'group' ? () => toggle(r) : r?.kind === 'item' && !r.b.trashedAt ? () => select(r.key, r.b.id, e.shiftKey) : undefined,
      e: r?.kind === 'item' && !r.b.trashedAt ? () => openEditor(r.b) : undefined,
      Delete: r?.kind === 'item' && !r.b.trashedAt ? () => { go(index + 1); void trash([r.b.id]) } : undefined,
      Escape: selection.value.size ? clearSelection : undefined
    }
    if (e.key === 'Backspace') act.Backspace = act.Delete
    const run = act[e.key]
    if (run) { e.preventDefault(); run() }
  }

  /* Dragging: a row stands for the group it belongs to */
  const hover = (e: DragEvent, r: TreeRow | undefined) => {
    const what = dragging ?? (e.dataTransfer?.types.includes(LINK) ? 'link' as const : undefined), on = group(r)
    if (!what || !canDrop(what, on)) { setOver(undefined); clearTimeout(linger.current); return }
    e.preventDefault()
    e.stopPropagation()
    const key = on?.key ?? 'top'
    if (key === over) return
    setOver(key)
    clearTimeout(linger.current)
    if (on && !on.open) linger.current = setTimeout(() => toggle(on), 700)
  }
  const land = (e: DragEvent, r: TreeRow | undefined) => {
    e.preventDefault()
    e.stopPropagation()
    clearTimeout(linger.current)
    setOver(undefined)
    const what = dragging ?? (e.dataTransfer && dropped(e.dataTransfer))
    dragging = undefined
    if (what) drop(what, group(r))
  }
  const lift = (e: DragEvent, what: Dragged) => {
    dragging = what
    e.dataTransfer!.effectAllowed = 'all'
    if ('folder' in what) e.dataTransfer!.setData('text/plain', what.folder)
  }
  const settle = () => { dragging = undefined; clearTimeout(linger.current); setOver(undefined) }

  /* The groups you are inside stay in view while their contents scroll by */
  const pinned: { row: GroupRow; index: number }[] = []
  if (w.top > 0) for (let level = 0; level < PINNED; level++) {
    //what shows just below this level decides, so a group lets go once its contents have passed
    let i = w.at(w.top + (level + 1) * GROUP - 1)
    while (i >= 0 && rows[i]!.depth > level) i = rows[i]!.parent
    const r = rows[i]
    if (r?.kind !== 'group' || r.depth !== level || !r.open || w.tops[i]! >= w.top + level * GROUP) break
    pinned.push({ row: r, index: i })
  }

  const hits = words(query.value), here = pageMark.value?.id, enter = top.value && rows.find(r => r.kind === 'item' && r.b.id === top.value!.id)?.key, picking = selection.value.size > 0

  const Group = ({ r, stuck }: { r: GroupRow; stuck?: boolean }) => {
    const tab = r.key === active && !stuck ? 0 : -1
    return <>
      <button type="button" class="fold" tabIndex={-1} title={r.type === 'tag' ? '#' + r.id : r.title} style={inset(r.depth)}>
        <span class="twist" data-open={r.open}><Icon name="chevron" /></span>
        {r.type === 'site' ? <SiteIcon url={`https://${r.id}/`} /> : <Icon name={icons[r.type]} fill={r.type === 'favorites'} />}
        <span class="title"><Mark text={r.title} words={r.type === 'folder' || r.type === 'tag' ? hits : []} /></span>
        <small>{r.count.toLocaleString()}</small>
      </button>
      {!stuck && <span class="actions" onClick={e => e.stopPropagation()}>
        {r.type === 'folder' && <>
          <IconButton name="plus" tab={tab} label={t('newSubfolder', r.title)} onClick={() => onEdit({ sheet: 'folder', parent: r.id })} />
          <IconButton name="pencil" tab={tab} label={`${t('edit')}: ${r.title}`} onClick={() => onEdit({ sheet: 'folder', id: r.id })} />
        </>}
        {r.type === 'tag' && <IconButton name="pencil" tab={tab} label={`${t('edit')}: ${r.id}`} onClick={() => onEdit({ sheet: 'tag', id: r.id })} />}
        {r.type === 'trash' && <Danger tab={tab} label={t('emptyTrash')} onClick={() => purge(trashed())} />}
      </span>}
    </>
  }

  const Item = ({ r, b }: { r: TreeRow; b: Bookmark }) => {
    const tab = r.key === active ? 0 : -1, by = view.value.by
    const extra = [
      (by !== 'folders' || r.key.startsWith('best:')) && b.collectionId ? folderName(b.collectionId) : '',
      ...b.tags.map(cleanTag).filter(x => x && rows[r.parent]?.key !== `tag:${x}`).map(x => '#' + x)
    ].filter(Boolean).join('  ')
    const site = by === 'sites' ? '' : host(b.url), brief = view.value.rows !== 'comfortable' && !!site
    const check = !b.trashedAt && <button type="button" class="check" role="checkbox" aria-checked={selection.value.has(b.id)} aria-label={t('select', b.title)} tabIndex={tab}
      onClick={e => { e.preventDefault(); e.stopPropagation(); select(r.key, b.id, e.shiftKey) }}><Icon name="check" /></button>
    return <>
      <a href={isWeb(b.url) ? b.url : undefined} target="_blank" rel="noreferrer" tabIndex={-1} title={`${b.title}\n${b.url}${b.note ? '\n\n' + b.note : ''}`} style={cards ? undefined : inset(r.depth)}
        onClick={e => {
          if (b.trashedAt) return e.preventDefault()
          if (e.shiftKey || (picking && !e.metaKey && !e.ctrlKey)) { e.preventDefault(); select(r.key, b.id, e.shiftKey) }
          else if (!e.metaKey && !e.ctrlKey) { e.preventDefault(); void visit(b) }
        }}>
        {cards ? <><CoverImage url={b.url} />{check && <span class="mark">{check}</span>}</>
          : <><span class="gap" /><span class="mark"><SiteIcon url={b.url} />{check}</span></>}
        <span class="text">
          <span class="title"><Mark text={b.title} words={hits} /></span>
          <span class="meta">{site}{!brief && <>{site && extra && ' · '}{extra}</>}</span>
        </span>
        {b.favorite && <span class="fav"><Icon name="star" fill /></span>}
      </a>
      <span class="actions">
        {b.trashedAt ? <>
          <IconButton name="restore" tab={tab} label={t('restore')} onClick={() => restore(b)} />
          <Danger tab={tab} label={t('purge')} onClick={() => purge([b])} />
        </> : <>
          <IconButton name="star" tab={tab} label={t(b.favorite ? 'unfavorite' : 'favorite')} on={b.favorite} onClick={() => edit(b, { favorite: !b.favorite })} />
          <IconButton name="pencil" tab={tab} label={t('edit')} onClick={() => openEditor(b)} />
          <IconButton name="trash" tab={tab} label={t('remove')} onClick={() => trash([b.id])} />
        </>}
      </span>
    </>
  }

  return (
    <div class="outline" data-rows={view.value.rows}>
      <div class="scroll" id="outline" ref={box} role="tree" tabIndex={0} aria-label={t('bookmarks')} aria-multiselectable="true"
        aria-activedescendant={index >= 0 ? `row-${index}` : undefined} data-over={over === 'top'} data-picking={picking}
        onScroll={w.onScroll} onKeyDown={onKeyDown} onFocus={e => { if (e.target === box.current && index < 0) setActive(rows[w.at(w.top)]?.key) }}
        onDragOver={e => hover(e, undefined)} onDrop={e => land(e, undefined)} onDragLeave={e => { if (!box.current!.contains(e.relatedTarget as Node)) setOver(undefined) }}>
        <div class="rows" role="presentation" style={{ height: `${w.total}px` }}>
          {rows.slice(w.from, w.to).map((r, n) => {
            const i = w.from + n, common = {
              key: r.key, id: `row-${i}`, role: 'treeitem' as const, 'aria-level': r.depth + 1, style: place(w.tops[i]!, heights[i]!),
              'data-active': r.key === active, 'data-over': !!over && over === group(r)?.key,
              onDragOver: (e: DragEvent) => hover(e, r), onDrop: (e: DragEvent) => land(e, r), onDragEnd: settle, onMouseDown: () => setActive(r.key)
            }
            if (r.kind === 'group') return <div {...common} class="row group" aria-expanded={r.open} aria-label={`${r.title}, ${r.count}`} draggable={r.type === 'folder'}
              onClick={() => toggle(r)} onDragStart={e => lift(e, { folder: r.id })}>{Group({ r })}</div>
            if (r.kind === 'empty') return <div {...common} class="row none"><span style={inset(r.depth)}>{t('emptyFolder')}</span></div>
            return <div {...common} class={cards ? 'row item card' : 'row item'} style={cards ? { ...place(w.tops[i]!, cardHeight), insetInlineStart: `${EDGE + column[i]! * (cardWidth + GAP)}px`, width: `${cardWidth}px` } : common.style} aria-label={r.b.title} aria-selected={selection.value.has(r.b.id)} data-here={r.b.id === here} data-enter={r.key === enter} data-trashed={!!r.b.trashedAt} draggable={!r.b.trashedAt}
              onDragStart={e => lift(e, { ids: selection.value.has(r.b.id) ? [...selection.value] : [r.b.id] })}>{Item({ r, b: r.b })}</div>
          })}
        </div>
      </div>
      {pinned.length > 0 && <div class="pinned" aria-hidden="true">
        {pinned.map(({ row, index: i }) => <div class="row group" key={row.key} onClick={() => { box.current!.scrollTop = w.tops[i]! - row.depth * GROUP; setActive(row.key) }}>{Group({ r: row, stuck: true })}</div>)}
      </div>}
    </div>
  )
}
