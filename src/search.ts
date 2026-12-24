import { words, type Bookmark } from './model'
import { host } from './tree'

/* Which match is most likely the one meant, and what to show when nothing matches. Pure functions. */

const plain = (w: string) => w.replace(/^#(?=.)/, '')
const letter = /[\p{L}\p{N}]/u, spaced = /[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u

/** 2 at the start of a word, 1 inside one, 0 nowhere. Chinese and Japanese have no gaps, so every place is a start. */
function place(text: string, w: string): number {
  let found = 0
  for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + 1)) {
    if (!i || !letter.test(text[i - 1]!) || !spaced.test(w[0]!)) return 2
    found = 1
  }
  return found
}

function score(b: Bookmark, all: string[], folder: string): number {
  const title = b.title.toLowerCase(), site = host(b.url).toLowerCase(), note = b.note.toLowerCase(), whole = all.join(' ')
  let sum = b.favorite ? 3 : 0
  sum += title === whole ? 60 : title.startsWith(whole) ? 30 : all.length > 1 && title.includes(whole) ? 15 : 0
  for (const w of all) {
    const p = place(site, w)
    let best = Math.max([0, 10, 20][place(title, w)]!, p && site.split('.').includes(w) ? 19 : [0, 7, 14][p]!)
    for (const tag of b.tags) best = Math.max(best, tag.toLowerCase().split('/').includes(w) ? 16 : [0, 5, 11][place(tag.toLowerCase(), w)]!)
    sum += best || (folder.includes(w) ? 4 : note.includes(w) ? 3 : 1)
  }
  return sum
}

/** The best matches first, newest first among equals. */
export function rank(found: Bookmark[], query: string, folder: (b: Bookmark) => string, limit: number): Bookmark[] {
  const all = words(query).map(plain)
  return found.map(b => ({ b, n: score(b, all, folder(b)) })).sort((x, y) => y.n - x.n || y.b.createdAt - x.b.createdAt).slice(0, limit).map(x => x.b)
}

/** Letters to add, drop, change or swap to get from one word to the other, given up on above `limit`. */
export function typos(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1
  let before: number[] = [], last = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1]
      row[j] = Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + (same ? 0 : 1))
      if (!same && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j]!, before[j - 2]! + 1)
    }
    if (Math.min(...row) > limit) return limit + 1
    before = last
    last = row
  }
  return last[b.length]!
}

const tokens = new WeakMap<Bookmark, string[]>()
const split = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/** Every word matches a word of the title, site, tags or folders, give or take a typo. Short words must be exact. */
export function nearly(query: string, folder: (b: Bookmark) => string): (b: Bookmark) => boolean {
  const all = words(query).map(plain).map(w => {
    const limit = w.length < 4 ? 0 : w.length < 8 ? 1 : 2, known = new Map<string, boolean>()
    return (token: string) => {
      let ok = known.get(token)
      //the start of a longer word counts too: the user may still be typing
      if (ok === undefined) known.set(token, ok = token.startsWith(w) || (limit > 0 && (typos(w, token, limit) <= limit || (token.length > w.length && [0, 1].some(more => typos(w, token.slice(0, w.length + more), limit) <= limit)))))
      return ok
    }
  })
  return b => {
    let own = tokens.get(b)
    if (!own) tokens.set(b, own = split(`${b.title} ${host(b.url)} ${b.tags.join(' ')}`))
    const list = [...own, ...split(folder(b))]
    return all.every(match => list.some(match))
  }
}
