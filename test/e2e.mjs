import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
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
const row = (page, text) => page.locator('.rows .item', { hasText: text })
const group = (page, text) => page.locator('.rows .group', { hasText: text })
const by = (page, name) => page.locator('.modes label', { hasText: name }).click()
async function layout(page, name) {
  await click(page.locator('header'), 'View options')
  await page.locator('#view').getByLabel(name, { exact: true }).click()
  await page.keyboard.press('Escape')
}
async function expand(page) {
  await click(page.locator('header'), 'View options')
  await click(page, 'Expand all')
  await page.keyboard.press('Escape')
}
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
  collections: Array.from({ length: Math.min(n, 600) }, (_, i) => ({ id: `c${i}`, title: `Collection ${i}`, parentId: i % 10 ? `c${i - i % 10}` : null, updatedAt: 1 })),
  bookmarks: Array.from({ length: n }, (_, i) => ({ id: `b${i}`, url: `https://site${i % 400}.example.com/${i}`, title: `Bookmark #${i} with a reasonably long title`, note: '', tags: [`tag${i % 50}`], collectionId: `c${i % 600}`, favorite: false, createdAt: 1e12 - i, updatedAt: 1, trashedAt: null }))
})

test('10,000 bookmarks: import, reopen, search and scroll stay responsive', async ({ open }) => {
  let page = await open()
  const from = Date.now()
  await bring(page, file('big.json', library(10000)))
  const imported = Date.now() - from
  await expand(page)
  await page.close()
  const measure = async cpu => {
    page = await open(cpu)
    await row(page, 'Bookmark #1 with').waitFor()
    const ready = page.since()
    await page.waitForTimeout(500)
    const opening = Math.max(0, ...await page.evaluate(() => longTasks.splice(0)))
    await page.getByRole('textbox').pressSequentially('#1234', { delay: 60 })
    await row(page, 'Bookmark #1234 with').waitFor()
    assert.deepEqual([await page.locator('.rows .item').count(), await page.locator('.rows .group').count()], [1, 2])
    await page.getByRole('textbox').press('Escape')
    for (const m of ['Tags', 'Sites', 'Dates', 'Folders']) await by(page, m)
    await page.locator('.scroll').evaluate(async el => { for (let i = 1; i <= 20; i++) { el.scrollTop = el.scrollHeight * i / 20; await new Promise(r => setTimeout(r, 30)) } })
    await row(page, 'Bookmark #9590 with').waitFor()
    assert.ok(await page.locator('.row').count() < 50, 'rows must be virtual')
    await layout(page, 'Cards')
    await page.locator('.scroll').evaluate(async el => { for (let i = 1; i <= 20; i++) { el.scrollTop = el.scrollHeight * i / 20; await new Promise(r => setTimeout(r, 30)) } })
    await row(page, 'Bookmark #9599 with').waitFor()
    assert.ok(await page.locator('.row').count() < 60, 'cards must be virtual')
    await layout(page, 'List')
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
  await expand(a)
  await expand(b)
  //edit on one, delete on the other
  await row(b, '#1 with').hover()
  await click(row(b, '#1 with'), 'Edit')
  await b.getByRole('textbox', { name: 'Title' }).fill('Renamed on B')
  await b.getByLabel('Tags', { exact: true }).last().fill('one')
  await b.keyboard.press('Enter')
  await b.keyboard.type('#two/three')
  await shot(b, 'edit')
  await click(b.locator('.sheet'), 'Done')
  await row(b, 'Renamed on B').getByText('#one #two/three').waitFor()
  await row(a, '#2 with').hover()
  await click(row(a, '#2 with'), 'Move to Trash')
  await row(a, '#2 with').waitFor({ state: 'detached' })
  await bring(a, await take(b))
  await row(a, 'Renamed on B').waitFor()
  assert.equal(await row(a, '#2 with').count(), 0)
  //permanent delete travels too, and the old file can't undo it
  await group(a, 'Trash').hover()
  await click(a, 'Empty Trash')
  await click(a, 'Click again to delete')
  await row(a, '#2 with').waitFor({ state: 'detached' })
  await bring(b, await take(a))
  await row(b, '#2 with').waitFor({ state: 'detached' })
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
  assert.deepEqual((await page.locator('.preview dl > div').allInnerTexts()).map(x => x.replace(/\s+/g, ' ')), ['New 3', 'New folders 2', 'Not a web address, skipped 1'])
  await click(page.locator('.preview'), 'Import')
  assert.match(await group(page, 'Dev').innerText(), /2$/) //includes the nested one
  await group(page, 'Dev').click()
  await row(page, 'One & only').getByText('#css #設計').waitFor()
  await group(page, 'Web').click()
  await row(page, 'Two').waitFor()
  await row(page, 'One').hover()
  await click(row(page, 'One'), 'Edit')
  assert.equal(await page.getByLabel('Note', { exact: true }).inputValue(), 'A note')
  await click(page.locator('.sheet'), 'Close')
  await bring(page, file('export.html', html), false)
  await page.getByText('Everything in this file is already here.').waitFor()
  await page.locator('input[type=file]').setInputFiles(file('x.csv', 'not bookmarks'))
  await page.getByText("Pebble can't read this file").waitFor()
})

//in a real side panel the active tab is the website; here the panel is itself a tab
const visiting = (page, url, title) => page.evaluate(t => { chrome.tabs.query = async () => [t]; dispatchEvent(new Event('focus')) }, { url, title })

test('save here, see where it is, undo, folders, and it all survives reopening', async ({ open }) => {
  let page = await open()
  const footer = page.locator('footer')
  await page.getByText("can't be saved").waitFor()
  await click(page.locator('header'), 'New folder')
  await page.getByLabel('Name', { exact: true }).fill('Reading')
  await click(page.locator('.sheet'), 'Save')
  await visiting(page, 'https://new.example.com/a', 'Fresh page')
  await footer.getByText('Save to: Unsorted').click()
  await page.getByRole('option', { name: 'Reading' }).click()
  await click(footer, 'Save')
  await click(page.locator('.sheet'), 'Done')
  await footer.getByText('Saved in Reading').click()
  await row(page, 'Fresh page').waitFor() //shown in its folder, which was closed
  await row(page, 'Fresh page').hover()
  await click(row(page, 'Fresh page'), 'Move to Trash')
  await footer.getByText('Save to: Reading').waitFor()
  await click(page, 'Undo')
  await row(page, 'Fresh page').waitFor()
  await page.close()
  page = await open()
  await row(page, 'Fresh page').waitFor()
  await group(page, 'Reading').hover()
  await click(page, 'New folder inside Reading')
  await page.getByLabel('Name', { exact: true }).fill('Later')
  await click(page.locator('.sheet'), 'Save')
  assert.equal(await group(page, 'Later').getAttribute('aria-level'), '2')
  //deleting the folder keeps the bookmark
  await group(page, 'Reading').hover()
  await click(page, 'Edit: Reading')
  await click(page, 'Delete folder')
  await click(page, 'Click again to delete')
  await group(page, 'Reading').waitFor({ state: 'detached' })
  await group(page, 'Later').waitFor({ state: 'detached' })
  await group(page, 'Unsorted').waitFor()
  await row(page, 'Fresh page').waitFor()
  assert.deepEqual(page.errors, [])
})

const small = {
  format: 'pebble', version: 1,
  collections: [['w', 'Work', null], ['d', 'Docs', 'w'], ['h', 'Home', null]].map(([id, title, parentId]) => ({ id, title, parentId, updatedAt: 1 })),
  bookmarks: [['1', 'Alpha', 'w', ['design/type']], ['2', 'Beta', 'd', ['design/color']], ['3', 'Gamma', null, []], ['4', 'Delta', null, []]]
    .map(([id, title, collectionId, tags], i) => ({ id, url: `https://${title.toLowerCase()}.test/`, title, note: '', tags, collectionId, favorite: false, createdAt: 1e12 - i, updatedAt: 1, trashedAt: null }))
}
const levels = page => page.locator('.rows .row').evaluateAll(l => l.map(r => '-'.repeat(r.getAttribute('aria-level') - 1) + r.querySelector('.title')?.textContent))

test('drag: bookmarks into folders and tags, folders into folders, never into themselves', async ({ open }) => {
  const page = await open()
  await bring(page, file('a.json', small))
  await expand(page)
  await row(page, 'Gamma').dragTo(group(page, 'Docs'))
  await page.getByText('Moved to Docs').waitFor()
  assert.deepEqual(await levels(page), ['Home', '-undefined', 'Work', '-Docs', '--Beta', '--Gamma', '-Alpha', 'Unsorted', '-Delta'])
  await click(page, 'Undo')
  await group(page, 'Unsorted').getByText('2').waitFor()
  await group(page, 'Work').dragTo(group(page, 'Docs'))
  assert.equal(await group(page, 'Work').getAttribute('aria-level'), '1')
  await group(page, 'Work').dragTo(group(page, 'Home'))
  await page.waitForFunction(() => document.querySelectorAll('.rows .group[aria-level="3"]').length === 1)
  await by(page, 'Tags')
  await expand(page)
  await row(page, 'Delta').dragTo(group(page, 'type'))
  await page.getByText('Tagged #design/type').waitFor()
  assert.deepEqual(await levels(page), ['design', '-color', '--Beta', '-type', '--Alpha', '--Delta', 'No tags', '-Gamma'])
  await shot(page, 'tags')
  await group(page, 'design').hover()
  await click(page, 'Edit: design')
  await page.getByLabel('Name', { exact: true }).fill('art/visual')
  await click(page.locator('.sheet'), 'Save')
  await group(page, 'art').waitFor()
  await expand(page)
  assert.deepEqual((await levels(page)).slice(0, 5), ['art', '-visual', '--color', '---Beta', '--type'])
  //a link from a web page
  await by(page, 'Folders')
  await group(page, 'Unsorted').evaluate(el => {
    const data = new DataTransfer()
    data.setData('text/uri-list', 'https://dropped.test/x'); data.setData('text/html', '<a href="https://dropped.test/x">Dropped link</a>')
    for (const type of ['dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }))
  })
  await row(page, 'Dropped link').waitFor()
  assert.deepEqual(page.errors, [])
})

test('saving opens the bookmark to adjust or delete; changes keep themselves', async ({ open }) => {
  let page = await open()
  const footer = page.locator('footer'), sheet = page.locator('.sheet').first()
  await bring(page, file('a.json', small))
  await visiting(page, 'https://alpha.test/other', 'Alpha, another page')
  await click(footer, 'Save')
  await sheet.getByRole('heading', { name: 'Saved' }).waitFor()
  await shot(page, 'saved')
  assert.equal(await page.evaluate(() => document.activeElement.value), 'Alpha, another page')
  //the folder and tag already used for this site come first
  assert.equal((await sheet.locator('.ideas').first().locator('.chip').first().innerText()).trim(), 'Work')
  assert.equal((await sheet.locator('.tagfield .ideas .chip').first().innerText()).trim(), '#design/type')
  await sheet.locator('.tagfield .ideas .chip').first().click()
  await sheet.getByRole('button', { name: 'Folder Unsorted' }).click()
  await page.keyboard.type('docs')
  await page.keyboard.press('Enter')
  await sheet.getByRole('button', { name: 'Folder Work / Docs' }).waitFor()
  await sheet.getByLabel('Note', { exact: true }).fill('remember this')
  await sheet.getByRole('textbox', { name: 'Title' }).fill('Renamed')
  await sheet.getByRole('textbox', { name: 'Tags', exact: true }).fill('later')
  await click(sheet, 'Add to favorites')
  await page.close() //no button pressed
  page = await open()
  await expand(page)
  const mine = page.locator('.rows .item[aria-level="3"]', { hasText: 'Renamed' })
  await mine.getByText('#design/type').waitFor()
  await mine.hover()
  await click(mine, 'Edit')
  assert.equal(await page.getByLabel('Note', { exact: true }).inputValue(), 'remember this')
  //a wrong address holds the panel open and never replaces the good one
  await page.getByLabel('Address', { exact: true }).fill('nonsense')
  await click(page.locator('.sheet'), 'Done')
  await page.getByRole('alert').waitFor()
  await page.getByLabel('Address', { exact: true }).fill('https://alpha.test/moved')
  await page.getByRole('textbox', { name: 'Tags', exact: true }).fill('typed')
  await click(page.locator('.sheet'), 'Done')
  await mine.getByText('#typed').waitFor()
  //delete straight after saving, and change one's mind
  await visiting(page, 'https://oops.test/', 'Oops')
  await click(page.locator('footer'), 'Save')
  await click(page.locator('.sheet'), 'Delete')
  await page.locator('.sheet').waitFor({ state: 'detached' })
  await page.locator('footer').getByText('Save to: Unsorted').waitFor()
  await click(page, 'Undo')
  await page.locator('footer').getByText('Saved in Unsorted').waitFor()
  //Enter in the title is enough to finish
  await click(page.locator('footer'), 'Edit')
  await page.keyboard.press('Enter')
  await page.locator('.sheet').waitFor({ state: 'detached' })
  assert.deepEqual(page.errors, [])
})

//the permission prompt and the screenshot need a real window, so both are stood in for
const camera = (page, color) => page.evaluate(color => {
  let allowed = false
  chrome.permissions.request = async () => allowed = true
  chrome.permissions.contains = async () => allowed
  chrome.permissions.remove = async () => { allowed = false; return true }
  window.shots = 0
  chrome.tabs.captureVisibleTab = async () => {
    window.shots++
    const c = document.createElement('canvas'); c.width = 1200; c.height = 900
    const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, 1200, 900)
    return c.toDataURL('image/jpeg')
  }
}, color)
const pixel = img => img.evaluate(async el => { await el.decode(); const c = document.createElement('canvas').getContext('2d'); c.drawImage(el, 0, 0); return [el.naturalWidth, el.naturalHeight, ...c.getImageData(9, 9, 1, 1).data].map(n => Math.round(n / 10) * 10) })

test('covers: off until asked, taken on save, travel by file, can be removed', async ({ open, device }) => {
  const page = await open(), footer = page.locator('footer')
  await bring(page, file('a.json', small))
  await expand(page)
  await layout(page, 'Cards')
  await camera(page, '#c81e1e')
  await visiting(page, 'https://one.test/', 'First')
  await click(footer, 'Save')
  await click(page.locator('.sheet'), 'Done')
  await row(page, 'First').waitFor()
  await page.waitForTimeout(1200)
  assert.equal(await page.evaluate(() => shots), 0, 'nothing is photographed before it is turned on')
  await click(page.locator('header'), 'View options')
  await click(page, 'Set up covers')
  await page.getByLabel('Take a picture of pages I save').click()
  await shot(page, 'settings')
  await click(page.locator('.sheet'), 'Close')
  //the saved page in front had no cover yet
  await row(page, 'First').locator('.photo').waitFor()
  assert.deepEqual(await pixel(row(page, 'First').locator('.photo')), [480, 300, 200, 30, 30, 260])
  await visiting(page, 'https://two.test/', 'Second')
  await click(footer, 'Save')
  await click(page.locator('.sheet'), 'Done')
  await row(page, 'Second').locator('.photo').waitFor()
  assert.equal(await page.locator('.photo').count(), 2)
  await shot(page, 'cards')
  assert.deepEqual((await levels(page)).slice(2, 6), ['Work', '-Alpha', '-Docs', '--Beta'])
  //a cover removed on purpose stays away
  await row(page, 'First').hover()
  await click(row(page, 'First'), 'Edit')
  await shot(page, 'edit-cover')
  await click(page.locator('.sheet'), 'Change cover')
  await click(page.locator('.sheet'), 'Remove cover')
  await page.locator('.sheet .photo').waitFor({ state: 'detached' })
  await click(page.locator('.sheet'), 'Close')
  await visiting(page, 'https://one.test/', 'First')
  await page.waitForTimeout(1200)
  assert.equal(await page.locator('.photo').count(), 1)
  const sent = await take(page), b = await (await device()).open()
  await bring(b, sent)
  await layout(b, 'Cards')
  await row(b, 'Second').locator('.photo').waitFor()
  await bring(b, sent, false)
  await b.getByText('Everything in this file is already here.').waitFor()
  await click(b.locator('.sheet'), 'Close')
  //arrows move across and down the grid
  await b.locator('#outline').focus()
  await b.keyboard.press('Home')
  const at = async () => { await b.waitForTimeout(60); return b.locator('.rows [data-active=true]').getAttribute('aria-label') }
  for (let n = 0; n < 9 && !(await at()).startsWith('Unsorted'); n++) await b.keyboard.press('ArrowDown')
  const seen = []
  for (const key of ['ArrowDown', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) { await b.keyboard.press(key); seen.push(await at()) }
  assert.deepEqual(seen, ['Second', 'First', 'Delta', 'Gamma', 'Second'])
  assert.deepEqual([...page.errors, ...b.errors], [])
})

test('select several, then move and tag them; keyboard only', async ({ open }) => {
  const page = await open(), footer = page.locator('footer')
  await bring(page, file('a.json', small))
  await expand(page)
  await row(page, 'Alpha').hover()
  await page.getByRole('checkbox', { name: 'Select Alpha' }).click()
  await row(page, 'Delta').click({ modifiers: ['Shift'] })
  await footer.getByText('3 selected').waitFor()
  await shot(page, 'selected')
  await click(footer, 'Add tags')
  await page.keyboard.type('batch')
  await page.keyboard.press('Enter')
  await click(page.locator('.sheet'), 'Save')
  assert.equal(await page.locator('.rows .meta', { hasText: '#batch' }).count(), 3)
  //keyboard: search, down into the list, select, open and close groups
  await page.keyboard.press('/')
  await page.keyboard.type('gamma')
  assert.deepEqual(await levels(page), ['Unsorted', '-Gamma'])
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Space')
  await footer.getByText('1 selected').waitFor()
  await click(footer, 'Move to folder')
  await page.keyboard.type('Brand new')
  await page.keyboard.press('Enter')
  await page.getByText('Moved to Brand new').waitFor()
  await page.getByRole('textbox').press('Escape')
  await group(page, 'Brand new').getByText('1').waitFor()
  await page.locator('#outline').focus()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await row(page, 'Gamma').waitFor()
  await page.keyboard.press('ArrowLeft')
  await row(page, 'Gamma').waitFor({ state: 'detached' })
  assert.deepEqual(page.errors, [])
})

test('folders: deleting, moving and renaming can be undone, also by keyboard and after other edits', async ({ open }) => {
  let page = await open()
  await bring(page, file('a.json', small))
  await expand(page)
  const before = await levels(page)
  await group(page, 'Work').hover()
  await click(page, 'Edit: Work')
  await click(page, 'Delete folder')
  await click(page, 'Click again to delete')
  await page.getByText('Deleted folder Work').waitFor()
  assert.deepEqual(await levels(page), ['Home', '-undefined', 'Unsorted', '-Alpha', '-Beta', '-Gamma', '-Delta'])
  await row(page, 'Alpha').hover()
  await click(row(page, 'Alpha'), 'Add to favorites')
  await shot(page, 'folder-deleted')
  await click(page, 'Undo')
  await group(page, 'Docs').waitFor()
  assert.deepEqual((await levels(page)).filter(x => !/Favorites|^-Alpha$/.test(x)), before.filter(x => x !== '-Alpha'))
  await group(page, 'Work').dragTo(group(page, 'Home'))
  await page.getByText('Moved Work to Home').waitFor()
  await page.locator('#outline').focus()
  await page.keyboard.press('ControlOrMeta+z')
  await page.waitForFunction(() => document.querySelectorAll('.rows .group[aria-level="3"]').length === 0)
  await group(page, 'Home').hover()
  await click(page, 'Edit: Home')
  await page.getByLabel('Name', { exact: true }).fill('House')
  await click(page.locator('.sheet'), 'Save')
  await group(page, 'House').waitFor()
  await click(page, 'Undo')
  await group(page, 'Home').waitFor()
  await page.close()
  page = await open()
  await group(page, 'Docs').waitFor()
  assert.equal(await group(page, 'Docs').getAttribute('aria-level'), '2')
  assert.deepEqual(page.errors, [])
})

//the folder picker is a system window, so a private folder of the browser stands in for the one the user picks
//reading a file in the very moment it is replaced fails, so that is tried again
const backups = async (page, tries = 5) => {
  try { return await readBackups(page) } catch (e) { if (!tries) throw e; await page.waitForTimeout(50); return backups(page, tries - 1) }
}
const readBackups = page => page.evaluate(async () => {
  const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Backups', { create: true }), out = {}
  //Chrome's own temporary file is there while a copy is being written
  for await (const [name, h] of dir.entries()) if (!name.endsWith('.crswap')) out[name] = await (await h.getFile()).text()
  return out
})
const access = (page, value) => page.addInitScript(value => {
  window.access = value
  FileSystemHandle.prototype.queryPermission = async () => window.access
  FileSystemHandle.prototype.requestPermission = async () => window.access = 'granted'
  window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Backups', { create: true })
}, value)

test('backup: written after changes, catches up, asks again, keeps 14, restores elsewhere', async ({ ctx, open, device }) => {
  await access(ctx, 'granted')
  let page = await open()
  await bring(page, file('a.json', library(12)))
  await page.getByText('exist only in this browser').waitFor()
  await shot(page, 'backup-hint')
  await page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Backups', { create: true }), id = localStorage.getItem('device')
    for (const name of [...Array.from({ length: 20 }, (_, i) => `pebble-backup-${id}-2025-01-${String(i + 1).padStart(2, '0')}.json`), 'pebble-backup-other1-2020-01-01.json', 'mine.txt'])
      await (await dir.getFileHandle(name, { create: true })).createWritable().then(async w => { await w.write('x'); await w.close() })
  })
  await click(page, 'Set up backup')
  await click(page.locator('.sheet'), 'Choose folder')
  await page.getByText('Last backup:').waitFor()
  await shot(page, 'backup')
  let files = Object.keys(await backups(page))
  assert.equal(files.length, 16)
  assert.ok(files.includes('mine.txt') && files.includes('pebble-backup-other1-2020-01-01.json'))
  await click(page.locator('.sheet'), 'Close')
  const today = async p => Object.entries(await backups(p)).filter(([, v]) => v !== 'x').map(([, v]) => v)
  await expand(page)
  const remove = async (p, name) => { await row(p, name).hover(); await click(row(p, name), 'Move to Trash') }
  const until = async (p, id) => {
    for (let i = 0; i < 40; i++) { if (JSON.parse((await today(p))[0]).bookmarks.find(b => b.id === id).trashedAt) return; await p.waitForTimeout(100) }
    throw new Error(`${id} never reached the backup`)
  }
  await remove(page, '#1 with')
  await until(page, 'b1')
  //closed before the copy was made: the next panel makes it
  await remove(page, '#2 with')
  await page.close()
  page = await open()
  await until(page, 'b2')
  await page.close()
  //Chrome let the access lapse
  await access(ctx, 'prompt')
  page = await open()
  await page.getByText('Backups are paused').waitFor()
  await shot(page, 'backup-paused')
  await remove(page, '#3 with')
  await page.waitForTimeout(1800)
  assert.equal(JSON.parse((await today(page))[0]).bookmarks.find(b => b.id === 'b3').trashedAt, null)
  await click(page, 'Resume')
  await until(page, 'b3')
  await page.getByText('Backups are paused').waitFor({ state: 'detached' })
  const [copy] = await today(page), b = await (await device()).open()
  await bring(b, file('restored.json', copy))
  await expand(b)
  await row(b, '#0 with').waitFor()
  await click(page.locator('header'), 'Settings')
  await click(page.locator('.sheet'), 'Turn off')
  await page.getByRole('button', { name: 'Choose folder' }).waitFor()
  assert.deepEqual([...page.errors, ...b.errors], [])
})

test('keeps its id and bookmarks when the folder it runs from moves', async () => {
  const at = mkdtempSync(join(tmpdir(), 'pebble-move-')), profile = join(at, 'profile')
  try {
    const run = async (dir, use) => {
      cpSync('dist-test', join(at, dir), { recursive: true })
      const b = await browser(join(at, dir), profile)
      try { await use(await b.open()); return b.origin } finally { await b.ctx.close() }
    }
    const one = await run('first', async page => { await bring(page, file('a.json', library(3))) })
    const two = await run('second', async page => { await expand(page); await row(page, '#0 with').waitFor() })
    assert.equal(one, two)
  } finally { rmSync(at, { recursive: true, force: true }) }
})

//what Chrome sends when the menu or the shortcut is used
const menu = (worker, info, tab) => worker.evaluate(([info, tab]) => chrome.contextMenus.onClicked.dispatch(info, tab), [info, tab])
const press = (worker, tab) => worker.evaluate(tab => chrome.commands.onCommand.dispatch('save-page', tab), tab)

test('saves from the menu and the shortcut, with and without the panel', async ({ ctx, worker, open }) => {
  await access(ctx, 'granted')
  let page = await open()
  await bring(page, file('a.json', small))
  await visiting(page, 'https://elsewhere.test/', 'Elsewhere')
  await page.locator('footer').getByText('Save to: Unsorted').click()
  await page.getByRole('option', { name: 'Docs' }).click()
  await press(worker, { url: 'https://quick.test/?utm_source=mail', title: 'Quick one' })
  await page.locator('.toast').getByText('Saved to Docs').waitFor()
  await shot(page, 'quick')
  await click(page.locator('.toast'), 'Edit')
  assert.equal(await page.getByLabel('Address', { exact: true }).inputValue(), 'https://quick.test/')
  await click(page.locator('.sheet'), 'Done')
  await click(page.locator('header'), 'Settings')
  await click(page.locator('.sheet'), 'Choose folder')
  await page.getByText('Last backup:').waitFor()
  await page.locator('kbd').waitFor()
  await shot(page, 'quick-settings')
  await page.close()
  //no panel: twice at once is still one bookmark
  await Promise.all([menu(worker, { menuItemId: 'save-link', linkUrl: 'https://linked.test/a' }), menu(worker, { menuItemId: 'save-link', linkUrl: 'https://www.linked.test/a#top' })])
  await press(worker, { url: 'chrome://settings', title: 'No' })
  await worker.evaluate(() => new Promise(r => setTimeout(r, 400)))
  page = await open()
  await expand(page)
  await row(page, 'linked.test/a').waitFor()
  assert.equal(await row(page, 'linked.test').count(), 1)
  assert.equal(await page.locator('.rows .item').count(), 6)
  //the backup catches up although no panel was open then
  const has = async () => Object.values(await backups(page)).some(x => x.includes('linked.test'))
  for (let i = 0; !await has(); i++) { assert.ok(i < 40, 'never backed up'); await page.waitForTimeout(100) }
  //opening the page gives the link its title, and tracking doesn't hide that it is saved
  await visiting(page, 'http://linked.test/a?fbclid=9', 'A proper title')
  await row(page, 'A proper title').waitFor()
  await page.locator('footer').getByText('Saved in Docs').waitFor()
  assert.deepEqual(page.errors, [])
})

test('search: best matches on top, Enter opens, typos forgiven, typing starts it', async ({ open }) => {
  const page = await open()
  const titles = ['Preact guide', 'Learn React', 'React docs', 'React', 'Reactive systems', 'Something else']
  await bring(page, file('a.json', { ...small, bookmarks: titles.map((title, i) => ({ ...small.bookmarks[0], id: `r${i}`, title, url: `https://s${i}.test/`, tags: [], collectionId: i % 2 ? 'd' : 'h', createdAt: 1e12 - i })) }))
  await page.evaluate(() => { window.opened = []; chrome.tabs.query = async () => []; chrome.tabs.create = async o => { opened.push(o.url) }; document.activeElement.blur() })
  await page.keyboard.type('react')
  assert.equal(await page.locator('#search').inputValue(), 'react')
  assert.deepEqual((await levels(page)).slice(0, 5), ['Best matches', '-React', '-React docs', '-Reactive systems', '-Learn React'])
  await shot(page, 'search')
  await page.keyboard.press('Enter')
  assert.deepEqual(await page.evaluate(() => opened), ['https://s3.test/'])
  await page.locator('#search').fill('sometihng')
  await page.getByText('No exact match').waitFor()
  await row(page, 'Something else').waitFor()
  await shot(page, 'typo')
  await page.keyboard.press('Enter')
  assert.equal((await page.evaluate(() => opened)).at(-1), 'https://s5.test/')
  await page.locator('#search').fill('qqqqqq')
  await page.locator('main .empty').waitFor()
  await page.locator('#search').fill('react')
  await layout(page, 'Cards')
  await page.locator('#search').focus()
  await shot(page, 'search-cards')
  assert.deepEqual(page.errors, [])
})

test('panels in two windows stay in step', async ({ open }) => {
  const one = await open(), two = await open()
  await bring(one, file('a.json', library(3)))
  await expand(two)
  await row(two, '#0 with').waitFor()
  await expand(one)
  await row(two, '#0 with').hover()
  await click(row(two, '#0 with'), 'Move to Trash')
  await row(one, '#0 with').waitFor({ state: 'detached' })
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
  await expand(page)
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
  await row(page, '#0 with').waitFor()
})

test('opens from the toolbar icon, with readable text in the dark', async ({ open, worker }) => {
  //the worker sets this as it starts, which can be a moment after the browser reports it
  const opens = () => worker.evaluate(async () => (await chrome.sidePanel.getPanelBehavior()).openPanelOnActionClick)
  const until = Date.now() + 3000
  while (!await opens() && Date.now() < until) await new Promise(r => setTimeout(r, 50))
  assert.equal(await opens(), true)
  const page = await open()
  await page.emulateMedia({ colorScheme: 'dark' })
  await bring(page, file('a.json', library(30)))
  await expand(page)
  await row(page, '#1 with').hover()
  await shot(page, 'dark')
  assert.equal(await page.locator('.rows .title').first().evaluate(e => getComputedStyle(e).fontSize), '13px')
})

test('language: follows the system, English for anything else, can be changed', async ({ open }) => {
  const page = await open()
  const under = async system => {
    await page.addInitScript(l => { chrome.i18n.getUILanguage = () => l; localStorage.setItem('language', '') }, system)
    await page.reload()
    return page.locator('footer .primary').innerText()
  }
  for (const [system, label] of [['fr', 'Save'], ['zh-CN', 'Save'], ['zh-HK', '儲存'], ['en-GB', 'Save'], ['zh-TW', '儲存']])
    assert.equal((await under(system)).trim(), label, system)
  await click(page.locator('header'), '設定')
  await page.getByLabel('語言').selectOption('en')
  await page.getByRole('heading', { name: 'Settings' }).waitFor()
  assert.equal(await page.locator('html').getAttribute('lang'), 'en')
  await shot(page, 'language')
  const second = await open()
  await second.getByRole('button', { name: 'Save', exact: true }).waitFor()
  await page.getByLabel('Language').selectOption('zh-TW')
  await second.getByRole('button', { name: '儲存', exact: true }).waitFor()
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
