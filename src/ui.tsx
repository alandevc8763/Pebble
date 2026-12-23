import { signal } from '@preact/signals'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { t } from './i18n'
import { allTags, picture, wantPicture } from './store'
import { cleanTag, host } from './tree'
import type { Children } from './virtual'

const paths = {
  chevron: 'M6 4l4 4-4 4',
  search: 'M7 12A5 5 0 107 2a5 5 0 000 10zM11 11l3 3',
  close: 'M4 4l8 8M12 4l-8 8',
  plus: 'M8 3v10M3 8h10',
  external: 'M9 3h4v4M13 3L7.500 8.500M11 9.500V13H3V5h3.500',
  check: 'M3.500 8.500l3 3 6-7',
  pencil: 'M3 13l.7-3L10.500 3.200l2.300 2.300L6 12.300z',
  settings: 'M2 5h6M12 5h2M10 3v4M2 11h2M8 11h6M6 9v4',
  sort: 'M3 4h10M3 8h7M3 12h4',
  star: 'M8 2l1.8 3.8 4.2.5-3.1 2.9.8 4.1L8 11.300l-3.700 2 .8-4.100L2 6.300l4.200-.5z',
  trash: 'M3 4.500h10M6.500 4.500V3h3v1.500M4.500 4.500l.5 8.500h6l.5-8.500',
  restore: 'M3 7h6.500a3 3 0 010 6H6M5.500 4.500L3 7l2.500 2.500',
  folder: 'M2 4.500a1 1 0 011-1h3.200l1.300 1.500H13a1 1 0 011 1v6a1 1 0 01-1 1H3a1 1 0 01-1-1z',
  tag: 'M2.500 3.500a1 1 0 011-1h4l6 6a1 1 0 010 1.400l-3.600 3.600a1 1 0 01-1.400 0l-6-6zM5.500 5.500h.01',
  inbox: 'M2 9.500l2-6h8l2 6v3a1 1 0 01-1 1H3a1 1 0 01-1-1zM2 9.500h3.500l1 1.500h3l1-1.500H14',
  date: 'M3 3.500h10a.5.5 0 01.5.5v9a.5.5 0 01-.5.5H3a.5.5 0 01-.5-.5V4a.5.5 0 01.5-.5zM2.500 6.500h11M5.500 2v2.500M10.500 2v2.500'
}
export type IconName = keyof typeof paths
export const Icon = ({ name, fill }: { name: IconName; fill?: boolean }) => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill={fill ? 'currentColor' : 'none'}
    stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d={paths[name]} /></svg>
)
export const IconButton = ({ name, label, onClick, on, tab }: { name: IconName; label: string; onClick: () => void; on?: boolean; tab?: number }) => (
  <button type="button" class={on ? 'icon on' : 'icon'} title={label} aria-label={label} aria-pressed={on} tabIndex={tab} onClick={onClick}><Icon name={name} fill={on} /></button>
)

/** Deletes only on the second press. */
export function Danger({ label, onClick, tab }: { label: string; onClick: () => void; tab?: number }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => { if (armed) { const id = setTimeout(() => setArmed(false), 4000); return () => clearTimeout(id) } }, [armed])
  return <button type="button" tabIndex={tab} class={armed ? 'danger armed' : 'danger'} onClick={() => armed ? onClick() : setArmed(true)}>{armed ? t('sure') : label}</button>
}

export function Sheet({ label, onClose, saved, actions, children }: { label: string; onClose: () => void; saved?: boolean; actions?: Children; children: Children }) {
  const box = useRef<HTMLDivElement>(null)
  //before the next paint, so that typing right away isn't lost
  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null
    ;(box.current!.querySelector<HTMLElement>('[data-first]') ?? box.current!).focus()
    return () => { requestAnimationFrame(() => { if (document.activeElement === document.body && before?.isConnected) before.focus() }) }
  }, [])
  return (
    <div class="sheet" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} ref={box}
      onKeyDown={e => { if (e.key === 'Escape' && !e.isComposing) { e.stopPropagation(); onClose() } }}>
      <div class="bar"><h1>{saved && <span class="done"><Icon name="check" /></span>}{label}</h1>{actions}<IconButton name="close" label={t('close')} onClick={onClose} /></div>
      {children}
    </div>
  )
}

/*
  Site icons come from the browser's own store: no request leaves the machine.
  Chrome answers with a grey globe for sites it hasn't seen, which makes imported lists look all alike.
  Those get a coloured initial instead.
*/
const icon = (url: string) => chrome.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(url)}&size=32`)
const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
canvas.canvas.width = canvas.canvas.height = 32
const pixels = (img: HTMLImageElement) => {
  canvas.clearRect(0, 0, 32, 32)
  canvas.drawImage(img, 0, 0, 32, 32)
  return canvas.getImageData(0, 0, 32, 32).data.join()
}
const globe = new Promise<string>(done => {
  const img = new Image()
  img.onload = () => done(pixels(img))
  img.onerror = () => done('')
  img.src = icon('https://pebble.invalid/')
})
const plain = signal<ReadonlySet<string>>(new Set())
const hue = (s: string) => { let h = 7; for (const c of s) h = (h * 31 + c.codePointAt(0)!) % 360; return h }

export function SiteIcon({ url }: { url: string }) {
  const h = host(url)
  if (plain.value.has(h)) return <span class="initial" aria-hidden="true" style={{ '--hue': String(hue(h)) }}>{[...h][0]?.toUpperCase()}</span>
  return <img src={icon(url)} width="16" height="16" alt="" draggable={false} onLoad={async e => {
    const img = e.currentTarget
    if (pixels(img) === await globe) plain.value = new Set(plain.value).add(h)
  }} />
}

/** The stored picture, or a plain card in the site's colour. */
export function CoverImage({ url }: { url: string }) {
  const data = picture(url)
  useEffect(() => { if (data === undefined) wantPicture(url) }, [url, data])
  return <span class="cover" style={{ '--hue': String(hue(host(url))) }}>{data ? <img class="photo" src={data} alt="" draggable={false} /> : data === null && <SiteIcon url={url} />}</span>
}

export function Mark({ text, words }: { text: string; words: string[] }) {
  const found = words.map(w => w.replace(/^#(?=.)/, '')).filter(Boolean)
  if (!found.length) return <>{text}</>
  const parts = text.split(new RegExp(`(${found.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi'))
  return <>{parts.map((p, i) => i % 2 ? <mark key={i}>{p}</mark> : p)}</>
}

const split = (raw: string) => raw.split(/[,，、]/).map(cleanTag).filter(Boolean)
/**
  The chosen tags plus a word still being typed when Save is pressed.
  Turning that word into a chip on blur could move Save from under the pointer, so it waits for the submit.
*/
export const withTyped = (tags: string[], form: HTMLFormElement): string[] => [...new Set([...tags, ...split(String(new FormData(form).get('tag') ?? ''))])]

export function TagInput({ value, onChange, first, likely }: { value: string[]; onChange: (tags: string[]) => void; first?: boolean; likely?: string[] }) {
  const [text, setText] = useState(''), typed = cleanTag(text).toLowerCase()
  const add = (raw: string) => {
    const tags = split(raw)
    if (tags.length) onChange([...new Set([...value, ...tags])])
    setText('')
  }
  //with nothing typed only good guesses are offered; typing looks through all of them
  const from = !likely ? allTags.value : typed ? [...new Set([...likely, ...allTags.value])] : likely
  const ideas = from.filter(x => !value.includes(x) && x.toLowerCase().includes(typed)).slice(0, likely && !typed ? 3 : 8)
  return (
    <div class="tagfield">
      <div class="chips">
        {value.map(x => <button type="button" class="chip" key={x} aria-label={t('removeTagNamed', x)} title={t('removeTagNamed', x)}
          onClick={() => onChange(value.filter(y => y !== x))}>#{x}<Icon name="close" /></button>)}
        <input name="tag" data-first={first} aria-label={t('tagsField')} placeholder={value.length ? '' : t('addTag')} value={text} autocomplete="off"
          onInput={e => { const v = e.currentTarget.value; !e.isComposing && /[,，、]$/.test(v) ? add(v) : setText(v) }}
          onKeyDown={e => {
            if (e.isComposing) return
            if (e.key === 'Enter' && typed) { e.preventDefault(); add(text) }
            if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1))
          }}
          onBlur={e => { if (!(e.relatedTarget as Element | null)?.matches('.primary')) add(text) }} />
      </div>
      {/* pressing must not blur the field first, or the half-typed word would be added too */}
      {ideas.length > 0 && <div class="ideas" onMouseDown={e => e.preventDefault()}>{ideas.map(x => <button type="button" class="chip" key={x} onClick={() => add(x)}>#{x}</button>)}</div>}
    </div>
  )
}
