import type { ComponentChildren, JSX, RefObject } from 'preact'
import { useLayoutEffect, useMemo, useState } from 'preact/hooks'

const OVERSCAN = 6

/** Which rows are on screen, for rows of different heights. */
export function useWindow(box: RefObject<HTMLElement>, heights: number[]) {
  const tops = useMemo(() => { const at = [0]; for (const h of heights) at.push(at[at.length - 1]! + h); return at }, [heights])
  const [top, setTop] = useState(0), [size, setSize] = useState(800)
  useLayoutEffect(() => {
    const el = box.current!, observer = new ResizeObserver(() => setSize(el.clientHeight))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const at = (y: number) => {
    let low = 0, high = heights.length - 1
    while (low < high) { const mid = (low + high + 1) >> 1; tops[mid]! <= y ? low = mid : high = mid - 1 }
    return low
  }
  const total = tops[heights.length]!, y = Math.max(0, Math.min(top, total - size))
  return { tops, total, at, top: y, size, from: Math.max(0, at(y) - OVERSCAN), to: Math.min(heights.length, at(y + size) + 1 + OVERSCAN), onScroll: (e: JSX.TargetedEvent<HTMLElement>) => setTop(e.currentTarget.scrollTop) }
}

export function useWidth(box: RefObject<HTMLElement>): number {
  const [width, setWidth] = useState(360)
  useLayoutEffect(() => {
    const el = box.current!, read = () => setWidth(el.clientWidth), observer = new ResizeObserver(read)
    read()
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return width
}

/** Keeps a row fully in view, below anything pinned to the top. */
export function scrollToRow(el: HTMLElement, top: number, height: number, pinned = 0) {
  if (top < el.scrollTop + pinned) el.scrollTop = top - pinned
  else if (top + height > el.scrollTop + el.clientHeight) el.scrollTop = top + height - el.clientHeight
}

export const place = (top: number, height: number) => ({ height: `${height}px`, transform: `translateY(${top}px)` })
export type Children = ComponentChildren
