import { computed, effect, signal } from '@preact/signals'
import en from './locales/en.json'
import zhTW from './locales/zh-TW.json'

export type Locale = 'en' | 'zh-TW'
//typed against English, so a missing translation fails the type check
const messages: Record<Locale, Record<keyof typeof en, string>> = { en, 'zh-TW': zhTW }
export const names: Record<Locale, string> = { en: 'English', 'zh-TW': '繁體中文' }

const known = (v: string | null): Locale | '' => v && v in names ? v as Locale : ''

/** Traditional Chinese for Taiwan, Hong Kong and Macau; English for every other system language. */
const fromSystem = (): Locale => /^zh\b.*\b(hant|tw|hk|mo)\b/i.test(chrome.i18n.getUILanguage()) ? 'zh-TW' : 'en'

/** Empty means "same as system". */
export const choice = signal<Locale | ''>(known(localStorage.getItem('language')))
export const locale = computed<Locale>(() => choice.value || fromSystem())

export function choose(value: string) {
  choice.value = known(value)
  localStorage.setItem('language', choice.value)
}
addEventListener('storage', e => { if (e.key === 'language') choice.value = known(e.newValue) })
effect(() => { document.documentElement.lang = locale.value })

export const t = (key: keyof typeof en, ...args: string[]): string =>
  messages[locale.value][key].replace(/\$(\d)/g, (_, n) => args[n - 1] ?? '')
