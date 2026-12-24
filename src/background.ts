import * as db from './db'
import { findPage, isWeb, live, placed, type Bookmark, type Collection } from './model'

/* Runs without the panel: opens it, and saves from the right-click menu and the keyboard shortcut. */

chrome.runtime.onInstalled.addListener(() => {
  //Chrome opens the panel itself, so a click never waits for this worker to wake up
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })
  chrome.contextMenus.removeAll(() => {
    const web = ['http://*/*', 'https://*/*']
    chrome.contextMenus.create({ id: 'save-page', title: chrome.i18n.getMessage('savePage'), contexts: ['page'], documentUrlPatterns: web })
    chrome.contextMenus.create({ id: 'save-link', title: chrome.i18n.getMessage('saveLink'), contexts: ['link'], targetUrlPatterns: web })
  })
})

const panels = new BroadcastChannel('pebble')

function badge(text: string, color: string) {
  void chrome.action.setBadgeBackgroundColor({ color })
  void chrome.action.setBadgeTextColor({ color: '#ffffff' })
  void chrome.action.setBadgeText({ text })
  setTimeout(() => void chrome.action.setBadgeText({ text: '' }), 1800)
}

async function store(url: string | undefined, title: string | undefined) {
  if (!isWeb(url)) return badge('×', '#8a8f94')
  const data = await db.load(), found = findPage(data.bookmarks.filter(b => live<Bookmark>(b)), url)
  let bookmarks: Bookmark[] = [], id = found?.id
  if (!found || found.trashedAt) {
    const to = await db.recall<string>('target'), folder = to && data.collections.some(c => c.id === to && live<Collection>(c)) ? to : null
    const b = placed(found, url, title || url, { folder })
    bookmarks = [b]
    id = b.id
    //no panel may be open to back this up, so the next one is told to
    await db.remember('unsaved', true)
    await db.save({ bookmarks, collections: [] })
  }
  panels.postMessage({ bookmarks, collections: [], covers: [], saved: id })
  badge('✓', '#2f6b62')
}

//one at a time, so pressing twice can't save twice
let queue = Promise.resolve()
const save = (url: string | undefined, title?: string) => { queue = queue.then(() => store(url, title)).catch(() => badge('!', '#a8332b')) }

chrome.contextMenus.onClicked.addListener((info, tab) =>
  info.menuItemId === 'save-link' ? save(info.linkUrl, info.selectionText) : save(tab?.url ?? info.pageUrl, tab?.title))
chrome.commands.onCommand.addListener((command, tab) => { if (command === 'save-page') save(tab?.url, tab?.title) })
