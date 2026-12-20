function coverHash(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function coverRandom(seed: string) {
  let a = coverHash(seed)
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export type CoverShape = {
  kind: 'bars' | 'rings' | 'dots' | 'wave' | 'disc'
  dark: boolean
  values: number[]
}

export function coverShape(seed: string): CoverShape {
  const r = coverRandom(seed)
  const kinds = ['bars', 'rings', 'dots', 'wave', 'disc'] as const
  const kind = kinds[Math.floor(r() * kinds.length)]
  const dark = r() < 0.55
  const values = Array.from({ length: 36 }, () => r())
  return { kind, dark, values }
}
