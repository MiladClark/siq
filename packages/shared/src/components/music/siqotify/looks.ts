import type { CSSProperties } from 'react'

import type { ComponentAppearance } from './kit/appearance'

/**
 * The colour themes. 'mono' is the kit's own flat black & white; each of the others
 * paints the app's buttons, active items, progress and hero in one colour and tints its
 * surfaces with it, in light and in dark alike.
 */
export type Accent =
  | 'mono'
  | 'violet'
  | 'cobalt'
  | 'lagoon'
  | 'acid'
  | 'solar'
  | 'ember'
  | 'sakura'

type Tone = {
  /** The button colour and the icon on it. */
  fill: string
  on: string
  /** The colour as text on the page (progress, the playing song). */
  text: string
}

export const ACCENTS: {
  id: Accent
  name: string
  light: Tone
  dark: Tone
}[] = [
  {
    id: 'mono',
    name: 'Mono',
    light: { fill: '#111111', on: '#ffffff', text: '#111111' },
    dark: { fill: '#ffffff', on: '#111111', text: '#ffffff' },
  },
  {
    id: 'violet',
    name: 'Ultraviolet',
    light: { fill: '#6b3cf6', on: '#ffffff', text: '#5b2ee0' },
    dark: { fill: '#a78bff', on: '#170a3a', text: '#b9a3ff' },
  },
  {
    id: 'cobalt',
    name: 'Cobalt',
    light: { fill: '#1f5bff', on: '#ffffff', text: '#1a4fe0' },
    dark: { fill: '#6f95ff', on: '#06123a', text: '#8aa9ff' },
  },
  {
    id: 'lagoon',
    name: 'Lagoon',
    light: { fill: '#00a28f', on: '#ffffff', text: '#008573' },
    dark: { fill: '#2fe6c8', on: '#022b25', text: '#4cebd1' },
  },
  {
    id: 'acid',
    name: 'Acid',
    light: { fill: '#b6f22e', on: '#142000', text: '#4d7a00' },
    dark: { fill: '#c8ff3d', on: '#142000', text: '#c8ff3d' },
  },
  {
    id: 'solar',
    name: 'Solar',
    light: { fill: '#ffb81f', on: '#2a1800', text: '#a86a00' },
    dark: { fill: '#ffc23d', on: '#2a1800', text: '#ffcb5c' },
  },
  {
    id: 'ember',
    name: 'Ember',
    light: { fill: '#f24a1d', on: '#ffffff', text: '#d93a10' },
    dark: { fill: '#ff6b3d', on: '#2e0a00', text: '#ff8059' },
  },
  {
    id: 'sakura',
    name: 'Sakura',
    light: { fill: '#e8267a', on: '#ffffff', text: '#cc1a66' },
    dark: { fill: '#ff6fab', on: '#33051a', text: '#ff85b8' },
  },
]

/** `a` moved toward `b` by `t` (0..1), as #rrggbb. */
function mix(a: string, b: string, t: number) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16))
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16))
  return `#${pa
    .map((v, i) =>
      Math.round(v + (pb[i] - v) * t)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

/**
 * The kit's look for the app and the library pieces it reuses (segment, split button,
 * toasts). Mono is exactly the Ultrun Voice showcase's black & white.
 */
/** The light theme's base surfaces. */
const LIGHT = { frame: '#ecece9', main: '#f8f8f6', soft: '#eeeeeb' }

export function looks(dark: boolean, accent: Accent = 'mono') {
  const theme = dark ? ('Black' as const) : ('Default' as const)
  const set = ACCENTS.find((a) => a.id === accent) ?? ACCENTS[0]
  const tone = dark ? set.dark : set.light
  const mono = set.id === 'mono'
  const hue = set.dark.fill

  // The app's own surfaces, tinted a little with the colour.
  const tint = (base: string, t: number) => (mono ? base : mix(base, hue, t))
  // Light: soft off-white surfaces instead of pure white (calmer on the eyes); dark is unchanged.
  const frame = tint(dark ? '#000000' : LIGHT.frame, dark ? 0.05 : 0.08)
  const main = tint(dark ? '#121212' : LIGHT.main, dark ? 0.06 : 0.025)
  const softer = tint(dark ? '#1f1f1f' : LIGHT.soft, dark ? 0.1 : 0.1)
  const ink = tint(dark ? '#ffffff' : '#111111', dark ? 0.05 : 0.1)
  const muted = dark ? tint('#adadad', 0.12) : tint('#5e5e63', 0.04)

  const soft = dark ? '#1f1f1f' : LIGHT.soft
  const line = dark ? '#ffffff1a' : '#0000001a'

  // Every coloured part of the kit: buttons and active items take the colour, cards and
  // hovers the tinted surfaces, the hero a deep shade of it.
  const deep = mix(hue, '#000000', dark ? 0.8 : 0.74)
  const colors: Record<string, string> = mono
    ? {}
    : {
        text: ink,
        muted,
        focus: tone.text,
        // Buttons and active items.
        vdaActive: tone.fill,
        vdaOnActive: tone.on,
        vdhPlay: tone.fill,
        vdhPlayIcon: tone.on,
        vdiPlay: tone.fill,
        vdiPlayIcon: tone.on,
        vdjPill: tone.fill,
        vdjPillText: tone.on,
        vdkActive: tone.fill,
        vdkOnActive: tone.on,
        chipActive: tone.fill,
        action: tone.fill,
        actionText: tone.on,
        vdeOnLight: tone.fill,
        // Panels and cards.
        vdaCard: main,
        vdhBar: main,
        vdiPanel: main,
        vdaChip: softer,
        vdbField: softer,
        vdbButton: softer,
        vdeArrow: softer,
        vdeCardHover: softer,
        vdfHover: softer,
        vdjCard: softer,
        vdjRowHover: softer,
        vdiCard: softer,
        vdkButton: softer,
        vdgLight: softer,
        vdhTrack: mix(softer, hue, 0.14),
        vdhDim: mix(softer, hue, 0.22),
        vdiDim: mix(softer, hue, 0.22),
        vdiLine: mix(softer, hue, 0.22),
        // The hero: a deep shade with the bright colour on it.
        vdcCard: deep,
        vdcChip: mix(deep, '#ffffff', 0.08),
        vdcInk: '#ffffff',
        vdcMuted: mix('#a0a0a0', hue, 0.3),
        vdcButton: set.dark.fill,
        vdcButtonIcon: set.dark.on,
        vdcEdge: '#ffffff14',
        vdcGhostEdge: mix(deep, hue, 0.45),
        vdgDark: deep,
      }
  // In light mode the kit's own white panels and cards take the softer surfaces too (every colour theme).
  if (!dark)
    Object.assign(colors, {
      vdaCard: colors.vdaCard ?? main,
      vdhBar: colors.vdhBar ?? main,
      vdiPanel: colors.vdiPanel ?? main,
      vdaChip: colors.vdaChip ?? softer,
      vdbField: colors.vdbField ?? softer,
      vdbButton: colors.vdbButton ?? softer,
      vdeArrow: colors.vdeArrow ?? softer,
      vdeCardHover: colors.vdeCardHover ?? softer,
      vdfHover: colors.vdfHover ?? softer,
      vdjCard: colors.vdjCard ?? softer,
      vdjRowHover: colors.vdjRowHover ?? softer,
      vdiCard: colors.vdiCard ?? softer,
      vdkButton: colors.vdkButton ?? softer,
      vdgLight: colors.vdgLight ?? softer,
    })
  const kit: ComponentAppearance = { theme, colors: { ...colors, muted } }

  const segment: ComponentAppearance = {
    colors: {
      surface: mono ? soft : softer,
      text: mono ? (dark ? '#ffffff' : '#111111') : ink,
      muted,
      border: line,
      focus: tone.text,
      indicator: mono ? (dark ? '#3a3a3a' : '#ffffff') : main,
    },
  }

  // The split button and its menu are one piece: the menu is the button's own colour, with
  // the same text, and no border around either.
  const hover = mix(tone.fill, tone.on, 0.12)
  const split: ComponentAppearance = {
    borderWidth: 0,
    colors: {
      surface: tone.fill,
      text: tone.on,
      border: tone.fill,
      hover,
      focus: muted,
      badge: `${tone.on}1f`,
      badgeIcon: tone.on,
      divider: `${tone.on}2e`,
      chevron: tone.on,
      menuSurface: tone.fill,
      menuText: tone.on,
      menuHover: hover,
    },
  }

  const toast: ComponentAppearance = {
    colors: {
      surface: dark ? '#ffffff' : '#111111',
      text: dark ? '#111111' : '#ffffff',
      muted: dark ? '#5c5c5c' : '#bdbdbd',
      border: dark ? '#0000001a' : '#ffffff1a',
      hover: dark ? '#0000000f' : '#ffffff1a',
      focus: muted,
      fuse: mono ? (dark ? '#111111' : '#ffffff') : set.dark.fill,
      action: dark ? '#111111' : '#ffffff',
      actionText: dark ? '#ffffff' : '#111111',
      trigger: soft,
      iconSuccess: mono ? (dark ? '#111111' : '#ffffff') : set.light.fill,
      iconInfo: dark ? '#111111' : '#ffffff',
    },
  }

  // The app's own CSS variables (listener.css), set on the app root.
  const vars = (
    mono
      ? {}
      : {
          '--ul-frame': frame,
          '--ul-main': main,
          '--ul-ink': ink,
          '--ul-muted': muted,
          '--ul-soft': softer,
          '--ul-accent': tone.fill,
          '--ul-on-accent': tone.on,
          '--ul-accent-text': tone.text,
          '--ul-accent-glow': set.dark.fill,
        }
  ) as CSSProperties

  return { theme, accent: set.id, kit, segment, split, toast, vars }
}

export type Looks = ReturnType<typeof looks>
