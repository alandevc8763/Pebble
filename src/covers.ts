/* Cover pictures. Made on this device from the page in front of the user, or from a picture they choose. Never fetched. */

/** Belongs to an address, not to a record, so it still fits after two devices merge. Empty data means removed. */
export interface Cover { key: string; data: string; updatedAt: number }

const WIDTH = 480, HEIGHT = 300, LIMIT = 600_000
const ACCESS = { origins: ['<all_urls>'] }

export const isCover = (data: unknown): data is string =>
  typeof data === 'string' && data.length < LIMIT && /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/]+=*$/.test(data)

/** Scales down and crops to the shape of a card. */
export async function shrink(src: string, from: 'top' | 'middle'): Promise<string> {
  const img = new Image()
  img.src = src
  await img.decode()
  const scale = Math.max(WIDTH / img.naturalWidth, HEIGHT / img.naturalHeight), w = WIDTH / scale, h = HEIGHT / scale
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const c = canvas.getContext('2d')!
  c.fillStyle = '#fff'
  c.fillRect(0, 0, WIDTH, HEIGHT)
  c.imageSmoothingQuality = 'high'
  c.drawImage(img, (img.naturalWidth - w) / 2, from === 'top' ? 0 : (img.naturalHeight - h) / 2, w, h, 0, 0, WIDTH, HEIGHT)
  return canvas.toDataURL('image/webp', 0.8)
}

export const fromFile = (file: File): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => shrink(String(reader.result), 'middle').then(resolve, reject)
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(file)
})

const front = async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0]

/** A picture of the visible part of the current tab, if it is still showing the expected page. */
export async function photograph(matches: (url: string) => boolean): Promise<string | undefined> {
  const before = await front()
  if (!before?.url || !matches(before.url)) return
  const shot = await chrome.tabs.captureVisibleTab(before.windowId, { format: 'jpeg', quality: 85 })
  //the user may have switched tabs meanwhile; a cover must never show another page
  const after = await front()
  if (after?.id !== before.id || !after?.url || !matches(after.url)) return
  return shrink(shot, 'top')
}

export const permitted = () => chrome.permissions.contains(ACCESS)
export const askPermission = () => chrome.permissions.request(ACCESS)
export const dropPermission = () => chrome.permissions.remove(ACCESS)
