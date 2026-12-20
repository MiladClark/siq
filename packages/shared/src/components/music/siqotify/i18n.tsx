'use client'

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'

import { toFaDigits, translate, type Lang } from './i18n-core'

export { toFaDigits, translate, type Lang }

/**
 * The listener app in English or Persian. The English text is the key: `t('Your library')` reads as English
 * in the code and comes out in Persian from the dictionary (i18n-fa.ts). Placeholders: `t('{n} songs', { n })`.
 * The language lives in a cookie (siqo_lang), so the server renders names (artists, songs, genres) in it too.
 */
const LANG_COOKIE = 'siqo_lang'

type LangApi = {
  lang: Lang
  dir: 'ltr' | 'rtl'
  /** Text in the listener's language. */
  t: (text: string, vars?: Record<string, string | number>) => string
  /** A number in the listener's digits (۱۲۳ in Persian). */
  num: (n: number) => string
  /** "3:05" with the listener's digits. */
  clock: (seconds: number) => string
  /** Switch language: the page reloads behind a soft veil so every name and list comes back in it. */
  setLang: (next: Lang) => void
  /** True while switching (the veil is up). */
  switching: boolean
}

const LangCtx = createContext<LangApi | null>(null)

export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const [switching, setSwitching] = useState(false)
  const setLang = useCallback(
    (next: Lang) => {
      if (next === lang) return
      document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`
      setSwitching(true)
      // Let the veil settle, then reload: names, lists and playlists all come back in the new language.
      window.setTimeout(() => window.location.reload(), 380)
    },
    [lang],
  )
  const api = useMemo<LangApi>(() => {
    const num = (n: number) => (lang === 'fa' ? n.toLocaleString('fa-IR') : n.toLocaleString('en-US'))
    return {
      lang,
      dir: lang === 'fa' ? 'rtl' : 'ltr',
      t: (text, vars) => translate(lang, text, vars),
      num,
      clock: (seconds) => {
        const s = Math.max(0, Math.floor(seconds || 0))
        const text = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
        return lang === 'fa' ? toFaDigits(text) : text
      },
      setLang,
      switching,
    }
  }, [lang, setLang, switching])
  return <LangCtx.Provider value={api}>{children}</LangCtx.Provider>
}

/** The listener's language tools. Outside the app (tests, previews) it is plain English. */
export function useT(): LangApi {
  return (
    useContext(LangCtx) ?? {
      lang: 'en',
      dir: 'ltr',
      t: (text, vars) => translate('en', text, vars),
      num: (n) => n.toLocaleString('en-US'),
      clock: (seconds) => {
        const s = Math.max(0, Math.floor(seconds || 0))
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
      },
      setLang: () => {},
      switching: false,
    }
  )
}
