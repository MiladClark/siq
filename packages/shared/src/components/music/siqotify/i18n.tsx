'use client'

import { toFaDigits, translate, type Lang } from './i18n-core'

export function useT(lang: Lang = 'en') {
  return {
    t: (text: string, vars?: Record<string, string | number>) => translate(lang, text, vars),
    num: (n: number) => n.toLocaleString(lang === 'fa' ? 'fa-IR' : 'en-US'),
    clock: (seconds: number) => {
      const s = Math.max(0, Math.floor(seconds || 0))
      const text = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
      return lang === 'fa' ? toFaDigits(text) : text
    },
  }
}
