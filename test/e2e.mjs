import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'

//Google Chrome no longer accepts --load-extension, so this needs a Chromium build
function findChromium() {
  if (process.env.CHROMIUM) return process.env.CHROMIUM
  const root = join(homedir(), 'Library/Caches/ms-playwright')
  for (const dir of existsSync(root) ? readdirSync(root).filter(d => /^chromium-\d+$/.test(d)).sort().reverse() : [])
    for (const arch of ['chrome-mac-arm64', 'chrome-mac-x64', 'chrome-mac']) {
      const app = existsSync(join(root, dir, arch)) && readdirSync(join(root, dir, arch)).find(f => f.endsWith('.app'))
      if (app) return join(root, dir, arch, app, 'Contents/MacOS', app.slice(0, -4))
    }
  throw new Error('No Chromium found. Run `npx playwright-core install chromium` or set CHROMIUM.')
}

const shots = process.env.SHOTS
const tests = []
let failed = 0

async function browser(extension, profile) {
  const ctx = await chromium.launchPersistentContext(profile, {
    executablePath: findChromium(), headless: false, viewport: { width: 380, height: 760 }, locale: 'en-US',
    args: ['--headless=new', '--lang=en-US', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  })
  const requests = []
  ctx.on('request', r => { if (/^(https?|wss?):/.test(r.url())) requests.push(r.url()) })
  ctx.setDefaultTimeout(5000)
  //the panel follows the system language, which differs between machines
  await ctx.addInitScript(() => { if (localStorage.getItem('language') === null) localStorage.setItem('language', 'en') })
  await ctx.addInitScript(() => {
    window.longTasks = []
    new PerformanceObserver(l => longTasks.push(...l.getEntries().map(e => Math.round(e.duration)))).observe({ type: 'longtask', buffered: true })
  })
  const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker')
  const origin = `chrome-extension://${worker.url().split('/')[2]}`
  const open = async (cpu = 1) => {
    const page = await ctx.newPage()
    page.errors = []
    page.on('pageerror', e => page.errors.push(e.message))
    if (cpu > 1) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: cpu })
    const from = Date.now()
    await page.goto(`${origin}/panel.html`, { waitUntil: 'commit' })
    page.since = () => Date.now() - from
    return page
  }
  return { ctx, origin, open, worker, requests }
}

const test = (name, run) => tests.push({ name, run })

async function execute({ name, run }) {
  const used = []
  //each call is a separate device: its own browser profile and database
  const device = async () => {
    const profile = mkdtempSync(join(tmpdir(), 'pebble-'))
    const d = { profile, ...await browser(resolve('dist-test'), profile) }
    used.push(d)
    return d
  }
  try {
    const note = await run({ ...await device(), device })
    assert.deepEqual(used.flatMap(d => d.requests), [], 'must not use the network')
    console.log(`ok    ${name}${note ? `  (${note})` : ''}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}\n      ${e.message.split('\n').slice(0, 6).join('\n      ')}`)
  } finally {
    for (const d of used) { await d.ctx.close(); rmSync(d.profile, { recursive: true, force: true }) }
  }
}
const row = (page, text) => page.locator('.row', { hasText: text })
const shot = (page, name) => shots && page.screenshot({ path: join(shots, name + '.png') })
const click = (at, name) => at.getByRole('button', { name, exact: true }).click()
const file = (name, content) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(typeof content === 'string' ? content : JSON.stringify(content)) })
async function bring(page, f, confirm = true) {
  await click(page.locator('header'), 'Settings')
  await page.locator('input[type=file]').setInputFiles(f)
  if (confirm) { await click(page.locator('.preview'), 'Import'); await page.getByText('Imported:').waitFor() }
}
async function take(page) {
  await click(page.locator('header'), 'Settings')
  const [d] = await Promise.all([page.waitForEvent('download'), click(page.locator('.sheet'), 'Export file')])
  await click(page.locator('.sheet'), 'Close')
  const chunks = []
  for await (const c of await d.createReadStream()) chunks.push(c)
  return { name: d.suggestedFilename(), mimeType: 'application/json', buffer: Buffer.concat(chunks) }
}
const library = n => ({
  format: 'pebble', version: 1,
  collections: Array.from({ length: 600 }, (_, i) => ({ id: `c${i}`, title: `Collection ${i}`, parentId: i % 10 ? `c${i - i % 10}` : null, updatedAt: 1 })),
  bookmarks: Array.from({ length: n }, (_, i) => ({ id: `b${i}`, url: `https://site${i % 400}.example.com/${i}`, title: `Bookmark #${i} with a reasonably long title`, note: '', tags: [`tag${i % 50}`], collectionId: `c${i % 600}`, favorite: false, createdAt: 1e12 - i, updatedAt: 1, trashedAt: null }))
})

test('10,000 bookmarks: import, reopen, search and scroll stay responsive', async ({ open }) => {
  let page = await open()
  const from = Date.now()
  await bring(page, file('big.json', library(10000)))
  const imported = Date.now() - from
  await page.close()
  const measure = async cpu => {
    page = await open(cpu)
    await row(page, 'Bookmark #0 with').waitFor()
    const ready = page.since()
    await page.waitForTimeout(500)
    const opening = Math.max(0, ...await page.evaluate(() => longTasks.splice(0)))
    await page.getByRole('textbox').pressSequentially('#1234', { delay: 60 })
    await row(page, 'Bookmark #1234 with').waitFor()
    assert.equal(await page.locator('.row').count(), 1)
    await page.getByRole('textbox').press('Escape')
    await page.locator('.scroll').evaluate(async el => { for (let i = 1; i <= 20; i++) { el.scrollTop = el.scrollHeight * i / 20; await new Promise(r => setTimeout(r, 30)) } })
    await row(page, 'Bookmark #9999 with').waitFor()
    assert.ok(await page.locator('.row').count() < 50, 'rows must be virtual')
    const using = Math.max(0, ...await page.evaluate(() => longTasks))
    assert.deepEqual(page.errors, [])
    await page.close()
    return { ready, opening, using }
  }
  const fast = await measure(1), slow = await measure(6)
  assert.ok(fast.opening < 200 && fast.using < 100, JSON.stringify(fast))
  return `import ${imported}ms; open/longest task/longest while using: ${Object.values(fast)}ms, at 6x slowdown ${Object.values(slow)}ms`
})

test('two devices exchange files and end up the same', async ({ open, device }) => {
  const a = await open(), b = await (await device()).open()
  await bring(a, file('a.json', library(5)))
  const sent = await take(a)
  assert.match(sent.name, /^pebble-\d{4}-\d\d-\d\d\.json$/)
  await bring(b, sent)
  //edit on one, delete on the other
  await row(b, '#1 ').hover()
  await click(row(b, '#1 '), 'Edit')
  await b.getByLabel('Title', { exact: true }).fill('Renamed on B')
  await b.getByLabel('Tags, separated by commas').fill('one，#two')
  await shot(b, 'edit')
  await click(b.locator('.sheet'), 'Save')
  await row(b, 'Renamed on B').getByText('#one · #two').waitFor()
  await row(a, '#2 ').hover()
  await click(row(a, '#2 '), 'Move to Trash')
  await row(a, '#2 ').waitFor({ state: 'detached' })
  await bring(a, await take(b))
  await row(a, 'Renamed on B').waitFor()
  assert.equal(await row(a, '#2 ').count(), 0)
  //permanent delete travels too, and the old file can't undo it
  await click(a.locator('header'), 'All bookmarks')
  await a.locator('.choice', { hasText: 'Trash' }).click()
  await click(a, 'Empty Trash')
  await click(a, 'Click again to delete')
  await row(a, '#2 ').waitFor({ state: 'detached' })
  await bring(b, await take(a))
  await row(b, '#2 ').waitFor({ state: 'detached' })
  await bring(b, sent, false)
  await b.getByText('Everything in this file is already here.').waitFor()
})

test('Raindrop.io HTML: folders, tags, notes, favorites; second import adds nothing', async ({ open }) => {
  const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>Raindrop.io Bookmarks</TITLE>\n<H1>Raindrop.io Bookmarks</H1>\n<DL><p>
<DT><H3>Dev</H3>\n<DL><p>\n<DT><A HREF="https://one.test/" ADD_DATE="1704164645" TAGS="css,設計" DATA-IMPORTANT="true">One &amp; only</A>\n<DD>A note
<DT><H3>Web</H3>\n<DL><p>\n<DT><A HREF="https://two.test/" ADD_DATE="1704164644">Two</A>\n</DL><p>\n</DL><p>
<DT><H3>Unsorted</H3>\n<DL><p>\n<DT><A HREF="https://three.test/">Three</A>\n<DT><A HREF="javascript:alert(1)">Bad</A>\n</DL><p>\n</DL><p>`
  const page = await open()
  await click(page.locator('main'), 'Import and export')
  await page.locator('input[type=file]').setInputFiles(file('export.html', html))
  await page.locator('.preview').waitFor()
  await shot(page, 'import')
  assert.deepEqual((await page.locator('.preview dl > div').allInnerTexts()).map(x => x.replace(/\s+/g, ' ')), ['New 3', 'New collections 2', 'Not a web address, skipped 1'])
  await click(page.locator('.preview'), 'Import')
  await row(page, 'One & only').getByText('one.test · Dev · #css · #設計').waitFor()
  await click(page.locator('header'), 'All bookmarks')
  await shot(page, 'places')
  await page.locator('.choice', { hasText: 'Dev' }).click()
  assert.equal(await page.locator('.row').count(), 2) //includes the nested one
  await row(page, 'One').hover()
  await click(row(page, 'One'), 'Edit')
  assert.equal(await page.getByLabel('Note', { exact: true }).inputValue(), 'A note')
  await click(page.locator('.sheet'), 'Close')
  await bring(page, file('export.html', html), false)
  await page.getByText('Everything in this file is already here.').waitFor()
  await page.locator('input[type=file]').setInputFiles(file('x.csv', 'not bookmarks'))
  await page.getByText("Pebble can't read this file").waitFor()
})

test('save, duplicates, restore, collections, and it all survives reopening', async ({ open }) => {
  let page = await open()
  await click(page, 'Save page')
  await page.getByText("can't be saved").waitFor()
  //in a real side panel the active tab is the website; here the panel is itself a tab
  await page.evaluate(() => { chrome.tabs.query = async () => [{ url: 'https://new.example.com/a', title: 'Fresh page' }] })
  await click(page.locator('header'), 'All bookmarks')
  await click(page.locator('.sheet'), 'New collection')
  await page.getByLabel('Name', { exact: true }).fill('Reading')
  await click(page.locator('.sheet'), 'Save')
  await click(page.locator('footer'), 'Save page')
  await page.getByText('Saved to Reading').waitFor()
  await click(page.locator('footer'), 'Save page')
  await page.getByText('already saved').waitFor()
  await row(page, 'Fresh page').hover()
  await click(row(page, 'Fresh page'), 'Move to Trash')
  await click(page, 'Undo')
  await row(page, 'Fresh page').waitFor()
  await page.close()
  page = await open()
  await row(page, 'Fresh page').waitFor()
  //deleting the collection keeps the bookmark
  await click(page.locator('header'), 'Reading')
  await page.locator('.place', { hasText: 'Reading' }).hover()
  await click(page, 'Edit: Reading')
  await click(page, 'Delete collection')
  await click(page, 'Click again to delete')
  await page.locator('header .picker', { hasText: 'All bookmarks' }).waitFor()
  await row(page, 'Fresh page').waitFor()
})

test('panels in two windows stay in step', async ({ open }) => {
  const one = await open(), two = await open()
  await bring(one, file('a.json', library(3)))
  await row(two, '#0 ').waitFor()
  await row(two, '#0 ').hover()
  await click(row(two, '#0 '), 'Move to Trash')
  await row(one, '#0 ').waitFor({ state: 'detached' })
})

test('upgrades from 0.1, and says so when storage is locked', async ({ ctx, origin, open }) => {
  const other = await ctx.newPage()
  await other.goto(`${origin}/manifest.json`)
  await other.evaluate(() => new Promise(done => {
    const req = indexedDB.open('pebble', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('views').createIndex('at', 'at')
    req.onsuccess = () => { req.result.close(); done() }
  }))
  let page = await open()
  await bring(page, file('a.json', library(3)))
  await page.close()
  await other.evaluate(() => new Promise(done => {
    const req = indexedDB.open('pebble')
    req.onsuccess = () => {
      const store = req.result.transaction('bookmarks', 'readwrite').objectStore('bookmarks')
      window.held = true
      const hold = () => { if (window.held) store.get('x').onsuccess = hold }
      hold(); done()
    }
  }))
  page = await open()
  await page.getByText('Still opening your bookmarks').waitFor({ timeout: 2500 })
  await shot(page, 'busy')
  await other.evaluate(() => { window.held = false })
  await row(page, '#0 ').waitFor()
})

test('opens from the toolbar icon, with readable text in the dark', async ({ open, worker }) => {
  assert.equal((await worker.evaluate(() => chrome.sidePanel.getPanelBehavior())).openPanelOnActionClick, true)
  const page = await open()
  await page.emulateMedia({ colorScheme: 'dark' })
  await bring(page, file('a.json', library(30)))
  await row(page, '#0 ').hover()
  await shot(page, 'dark')
  assert.equal(await page.locator('.title').first().evaluate(e => getComputedStyle(e).fontSize), '13px')
})

test('language: follows the system, English for anything else, can be changed', async ({ open }) => {
  const page = await open()
  const under = async system => {
    await page.addInitScript(l => { chrome.i18n.getUILanguage = () => l; localStorage.setItem('language', '') }, system)
    await page.reload()
    return page.locator('footer button').innerText()
  }
  for (const [system, label] of [['fr', 'Save page'], ['zh-CN', 'Save page'], ['zh-HK', '儲存此頁'], ['en-GB', 'Save page'], ['zh-TW', '儲存此頁']])
    assert.equal((await under(system)).trim(), label, system)
  await click(page.locator('header'), '設定')
  await page.getByLabel('語言').selectOption('en')
  await page.getByRole('heading', { name: 'Settings' }).waitFor()
  assert.equal(await page.locator('html').getAttribute('lang'), 'en')
  await shot(page, 'language')
  const second = await open()
  await second.getByRole('button', { name: 'Save page' }).waitFor()
  await page.getByLabel('Language').selectOption('zh-TW')
  await second.getByRole('button', { name: '儲存此頁' }).waitFor()
})

execFileSync('node', ['build.mjs', '--test'])
//timings are only meaningful alone, so the performance test runs first; the rest share three lanes
//`node test/e2e.mjs word` runs only the tests with that word in their name
const [timed, ...rest] = tests.filter(x => x.name.includes(process.argv[2] ?? ''))
await execute(timed)
await Promise.all(Array.from({ length: 3 }, async () => { while (rest.length) await execute(rest.shift()) }))
rmSync('dist-test', { recursive: true, force: true })
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
