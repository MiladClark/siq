import { FA_KIT as FA } from './fa/kit'

/** The listener app's two languages (see i18n.tsx). Usable on the server and in the browser. */
export type Lang = 'en' | 'fa'

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹'
export const toFaDigits = (text: string) => text.replace(/\d/g, (d) => FA_DIGITS[Number(d)])

/** Text in a language: the English text is the key into the Persian dictionary; {placeholders} filled in. */
export function translate(lang: Lang, text: string, vars?: Record<string, string | number>) {
  let out = lang === 'fa' ? (FA[text] ?? text) : text
  if (vars)
    for (const [k, v] of Object.entries(vars)) {
      const value = typeof v === 'number' && lang === 'fa' ? v.toLocaleString('fa-IR') : String(v)
      out = out.split(`{${k}}`).join(value)
    }
  return out
}
