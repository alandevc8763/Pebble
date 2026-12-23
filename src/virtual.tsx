import type { ComponentChildren } from 'preact'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'

interface Props<T> {
  items: T[]
  height: number
  id: (item: T) => string
  render: (item: T) => ComponentChildren
  /** changes when the list shows something else, which scrolls back to the top */
  scope: string
  label: string
}

const OVERSCAN = 6

/** Fixed-height rows: only what is on screen exists in the DOM. */
export function Virtual<T>({ items, height, id, render, scope, label }: Props<T>) {
  const box = useRef<HTMLDivElement>(null)
  const [first, setFirst] = useState(0)
  const [visible, setVisible] = useState(20)

  useLayoutEffect(() => {
    const el = box.current!
    const observer = new ResizeObserver(() => setVisible(Math.ceil(el.clientHeight / height) + 1))
    observer.observe(el)
    return () => observer.disconnect()
  }, [height])

  useLayoutEffect(() => { box.current!.scrollTop = 0; setFirst(0) }, [scope])

  const from = Math.max(0, Math.min(first, items.length - visible) - OVERSCAN)
  const to = Math.min(items.length, first + visible + OVERSCAN)

  return (
    <div class="scroll" ref={box} onScroll={e => setFirst(Math.floor(e.currentTarget.scrollTop / height))}>
      <ul aria-label={label} style={{ height: `${items.length * height}px` }}>
        {items.slice(from, to).map((item, i) => (
          <li key={id(item)} style={{ height: `${height}px`, transform: `translateY(${(from + i) * height}px)` }}
            aria-setsize={items.length} aria-posinset={from + i + 1}>{render(item)}</li>
        ))}
      </ul>
    </div>
  )
}
