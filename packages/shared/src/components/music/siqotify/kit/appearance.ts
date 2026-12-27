import type { CSSProperties as AppearanceCSS } from 'react'

type AppearanceTheme = 'Default' | 'White' | 'Black'
export type ComponentAppearance = {
  theme?: AppearanceTheme
  colors?: Record<string, string>
  motionSpeed?: number
  borderWidth?: number
  fontWeight?: number
  letterSpacing?: number
  paddingX?: number
  paddingY?: number
  iconScale?: number
  shadowColor?: string
  shadowOpacity?: number
  shadowX?: number
  shadowY?: number
  shadowBlur?: number
  shadowSpread?: number
}

export const playerAppearance: ComponentAppearance = {
  theme: 'Black',
  colors: { muted: '#adadad' },
}

const appearancePalettes = {
  'vd-top-bar': {
    surface: '#f4f4f6',
    vdbField: '#ffffff',
    vdbButton: '#ffffff',
    vdbEdge: '#0000000f',
    text: '#111111',
    muted: '#8a8a8f',
    action: '#111111',
    actionText: '#ffffff',
    focus: '#111111',
  },
  'vd-player-bar': {
    surface: '#f4f4f5',
    vdhBar: '#ffffff',
    vdhEdge: '#0000000f',
    text: '#111111',
    muted: '#8a8a8a',
    vdhDim: '#d4d4d4',
    vdhPlay: '#111111',
    vdhPlayIcon: '#ffffff',
    vdhHover: '#0000000a',
    vdhTrack: '#e0e0e3',
    focus: '#111111',
  },
}

type PlayerPart = keyof typeof appearancePalettes

const themeTones: Record<string, [white: string, black: string]> = {
  surface: ['#ffffff', '#000000'],
  ink: ['#111111', '#ffffff'],
  inverse: ['#ffffff', '#111111'],
  soft: ['#eeeeee', '#202020'],
  line: ['#d4d4d4', '#404040'],
  muted: ['#737373', '#a3a3a3'],
  fill: ['#0000000a', '#ffffff12'],
}
const roleTones: Record<string, string> = {
  vdhTrack: 'line',
  vdhHover: 'fill',
  vdhPlayIcon: 'inverse',
  vdhPlay: 'ink',
  vdhDim: 'line',
  vdhEdge: 'fill',
  vdhBar: 'surface',
  vdbEdge: 'fill',
  vdbButton: 'soft',
  vdbField: 'soft',
  surface: 'surface',
  text: 'ink',
  focus: 'ink',
  muted: 'muted',
  action: 'ink',
  actionText: 'inverse',
}

function appearanceColors(
  id: PlayerPart,
  theme: AppearanceTheme = 'Default',
) {
  const reference = appearancePalettes[id]
  if (theme === 'Default') return { ...reference }
  const side = theme === 'Black' ? 1 : 0
  return Object.fromEntries(
    Object.entries(reference).map(([role, color]) => {
      const tone = roleTones[role]
      return [role, tone ? themeTones[tone][side] : color]
    }),
  )
}

export function appearanceNumber(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
) {
  return Math.min(
    max,
    Math.max(min, Number.isFinite(value) ? (value as number) : fallback),
  )
}

export function appearanceStyle(
  appearance: ComponentAppearance | undefined,
  id: PlayerPart,
): AppearanceCSS {
  const colors = {
    ...appearanceColors(id, appearance?.theme),
    ...appearance?.colors,
  }
  const variables: Record<string, string | number> = Object.fromEntries(
    Object.entries(colors).map(([role, color]) => [`--vc-${role}`, color]),
  )
  const speed = appearanceNumber(appearance?.motionSpeed, 1, 0.25, 3)
  const opacity = appearanceNumber(appearance?.shadowOpacity, 16, 0, 100)
  const shadow = `${appearanceNumber(appearance?.shadowX, 0, -40, 40)}px ${appearanceNumber(appearance?.shadowY, 4, -40, 40)}px ${appearanceNumber(appearance?.shadowBlur, 12, 0, 80)}px ${appearanceNumber(appearance?.shadowSpread, -2, -20, 20)}px color-mix(in srgb, ${appearance?.shadowColor || '#000000'} ${opacity}%, transparent)`
  Object.assign(variables, {
    '--vc-speed': speed,
    '--vc-shadow': shadow,
    '--vc-drop-shadow': `${appearanceNumber(appearance?.shadowX, 0, -40, 40)}px ${appearanceNumber(appearance?.shadowY, 4, -40, 40)}px ${appearanceNumber(appearance?.shadowBlur, 12, 0, 80)}px color-mix(in srgb, ${appearance?.shadowColor || '#000000'} ${opacity}%, transparent)`,
    '--vc-border-width': `${appearanceNumber(appearance?.borderWidth, 1, 0, 6)}px`,
    '--vc-font-weight': appearanceNumber(appearance?.fontWeight, 600, 300, 800),
    '--vc-letter-spacing': `${appearanceNumber(appearance?.letterSpacing, 0, -2, 4)}px`,
    '--vc-pad-x': `${appearanceNumber(appearance?.paddingX, 0, 0, 40)}px`,
    '--vc-pad-y': `${appearanceNumber(appearance?.paddingY, 0, 0, 24)}px`,
    '--vc-icon-scale': appearanceNumber(appearance?.iconScale, 1, 0.5, 2),
  })
  return variables as AppearanceCSS
}
