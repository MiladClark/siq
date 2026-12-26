'use client'

import { coverRandom, coverShape, type CoverShape } from './cover-shape'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import './vd-player-bar.css'
import { PanelRight, PanelRightOpen } from 'lucide-react'
import KitCover from './kit-cover'
import {
  appearanceNumber,
  appearanceStyle,
  type ComponentAppearance,
} from './appearance'
import { useT } from '../i18n'

// Player Bar. The bottom bar of a desktop listening app. Left: the cover, title, artist
// and a like heart. Centre: shuffle, previous, a big round play / pause, next and repeat
// (off, all, one), over a waveform scrubber drawn from the track that fills while it
// plays. Right: lyrics, queue, output device, mute and a volume slider. On narrow
// widths it folds into a mini player: cover and title, the transport, and the scrubber.

export type VdPlayerBarTrack = {
  title: string
  artist: string
  /** Seed of the generative cover and waveform. */
  seed: string
  /** Length in seconds. */
  duration: number
  /** Real artwork over the generative cover. */
  cover?: string | null
}

export type VdPlayerBarRepeat = 'off' | 'all' | 'one'

const DEFAULT_TRACK: VdPlayerBarTrack = {
  title: 'Midnight Drive',
  artist: 'The Quiet Hours',
  seed: 'midnight-drive',
  duration: 187,
}

export type VdPlayerBarProps = {
  track?: VdPlayerBarTrack
  /** Start position in seconds. Changing it moves the playhead. */
  current?: number
  playing?: boolean
  defaultPlaying?: boolean
  onPlayingChange?: (playing: boolean) => void
  liked?: boolean
  defaultLiked?: boolean
  onLikedChange?: (liked: boolean) => void
  /** The artist name opens the artist (not while the whole bar is one open button, on phones). */
  onArtist?: () => void
  /** The song is still loading: a small ring turns beside the time, fading in and out. */
  loading?: boolean
  shuffle?: boolean
  defaultShuffle?: boolean
  onShuffleChange?: (shuffle: boolean) => void
  repeat?: VdPlayerBarRepeat
  defaultRepeat?: VdPlayerBarRepeat
  onRepeatChange?: (repeat: VdPlayerBarRepeat) => void
  volume?: number
  defaultVolume?: number
  onVolumeChange?: (volume: number) => void
  muted?: boolean
  defaultMuted?: boolean
  onMutedChange?: (muted: boolean) => void
  onNext?: () => void
  onPrev?: () => void
  onSeek?: (seconds: number) => void
  /**
   * Reads the real playhead (an audio element's currentTime). When given, the bar follows
   * it every frame instead of running its own clock, and the end of a track is left to the
   * audio element.
   */
  getTime?: () => number
  /** Pressed state of the lyrics and queue buttons, when the app owns them. */
  lyricsOpen?: boolean
  queueOpen?: boolean
  onLyricsChange?: (open: boolean) => void
  onQueueChange?: (open: boolean) => void
  onDevice?: () => void
  /** Tapping the cover or the title opens the full player (phones). */
  onOpen?: () => void
  /** Hides the inline volume slider & mute controls (e.g. controlled via right-click menu). */
  hideVolume?: boolean
  transportLocked?: boolean
  disabled?: boolean
  ariaLabel?: string
  className?: string
  appearance?: ComponentAppearance
}

// ---------------------------------------------------------------------------
// Generative cover art. The same seed draws the same flat artwork everywhere.

const COVER_DARK = '#111111'
const COVER_LIGHT = '#ececec'

const n2 = (value: number) => Math.round(value * 100) / 100

// Draws one cover shape into a 100 × 100 box.
function vdhCoverArt({ kind, dark, values }: CoverShape): ReactNode {
  const bg = dark ? COVER_DARK : COVER_LIGHT
  const ink = dark ? '#ffffff' : '#111111'
  let body: ReactNode = null
  if (kind === 'bars') {
    body = values.slice(0, 15).map((value, i) => {
      const h = 14 + value * 52
      return (
        <rect
          key={i}
          x={n2(10.6 + i * 5.4)}
          y={n2(50 - h / 2)}
          width={3.2}
          height={n2(h)}
          rx={1.6}
          fill={ink}
        />
      )
    })
  } else if (kind === 'rings') {
    const filled = Math.floor(values[0] * 4)
    body = [12, 22, 32, 42].map((radius, i) =>
      i === filled ? (
        <circle key={i} cx={50} cy={50} r={radius} fill={ink} />
      ) : (
        <circle
          key={i}
          cx={50}
          cy={50}
          r={radius}
          fill="none"
          stroke={ink}
          strokeWidth={2.4}
        />
      ),
    )
  } else if (kind === 'dots') {
    body = values.map((value, i) => (
      <circle
        key={i}
        cx={15 + (i % 6) * 14}
        cy={15 + Math.floor(i / 6) * 14}
        r={value > 0.62 ? 4.6 : 1.6}
        fill={ink}
      />
    ))
  } else if (kind === 'wave') {
    body = [0, 1, 2, 3, 4].map((k) => {
      const y0 = 26 + k * 12
      const amp = 3 + values[k] * 7
      const freq = 1.5 + values[k + 5] * 2
      const points: string[] = []
      for (let x = 8; x <= 92; x += 2) {
        points.push(
          `${x},${n2(y0 + amp * Math.sin((2 * Math.PI * freq * (x - 8)) / 84))}`,
        )
      }
      return (
        <polyline
          key={k}
          points={points.join(' ')}
          fill="none"
          stroke={ink}
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )
    })
  } else {
    const cx = n2(50 + (values[0] - 0.5) * 20)
    const cy = n2(50 + (values[1] - 0.5) * 20)
    const sweep = 120 + values[2] * 200
    const end = (sweep * Math.PI) / 180
    body = [
      <circle key="disc" cx={cx} cy={cy} r={34} fill={ink} />,
      <circle key="hole" cx={cx} cy={cy} r={6} fill={bg} />,
      <path
        key="arc"
        d={`M 94 50 A 44 44 0 ${sweep > 180 ? 1 : 0} 1 ${n2(50 + 44 * Math.cos(end))} ${n2(50 + 44 * Math.sin(end))}`}
        fill="none"
        stroke={ink}
        strokeWidth={1.6}
        strokeLinecap="round"
      />,
    ]
  }
  return (
    <>
      <rect width={100} height={100} fill={bg} />
      {body}
    </>
  )
}

function VdhCover({ seed }: { seed: string }) {
  const art = useMemo(() => vdhCoverArt(coverShape(seed)), [seed])
  return (
    <svg className="vdh-art" viewBox="0 0 100 100" aria-hidden="true">
      {art}
    </svg>
  )
}

// ---------------------------------------------------------------------------

const useIsoLayoutEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect

const WAVE_BARS = 72


// Keeps local state, and follows the prop whenever the parent changes it.
function useSyncedState<T>(value: T | undefined, fallback: T) {
  const [state, setState] = useState<T>(value ?? fallback)
  const [seen, setSeen] = useState(value)
  if (value !== seen) {
    setSeen(value)
    if (value !== undefined) setState(value)
  }
  // In channel mode only an accepted server command changes controlled playback.
  return [value ?? state, setState] as const
}

const HEART =
  'M12 20.3s-7.6-4.6-9.2-9.4C1.7 7.6 3.9 4.4 7.3 4.4c2 0 3.6 1.1 4.7 2.8 1.1-1.7 2.7-2.8 4.7-2.8 3.4 0 5.6 3.2 4.5 6.5-1.6 4.8-9.2 9.4-9.2 9.4Z'

const NEXT_REPEAT: Record<VdPlayerBarRepeat, VdPlayerBarRepeat> = {
  off: 'all',
  all: 'one',
  one: 'off',
}

/** The cover and title, as one button when they open the full player. */
function OpenWrap({
  onOpen,
  title,
  children,
}: {
  onOpen?: () => void
  title: string
  children: ReactNode
}) {
  const { t } = useT()
  if (!onOpen) return <>{children}</>
  return (
    <button
      type="button"
      className="vdh-open"
      aria-label={t('Open {title}', { title })}
      onClick={onOpen}
    >
      {children}
    </button>
  )
}

export default function VdPlayerBar({
  track = DEFAULT_TRACK,
  current,
  playing,
  defaultPlaying = false,
  onPlayingChange,
  liked,
  defaultLiked = false,
  onLikedChange,
  onArtist,
  loading,
  shuffle,
  defaultShuffle = false,
  onShuffleChange,
  repeat,
  defaultRepeat = 'off',
  onRepeatChange,
  volume,
  defaultVolume = 70,
  onVolumeChange,
  muted,
  defaultMuted = false,
  onMutedChange,
  onNext,
  onPrev,
  onSeek,
  getTime,
  lyricsOpen: lyricsOpenProp,
  queueOpen: queueOpenProp,
  onLyricsChange,
  onQueueChange,
  onDevice,
  onOpen,
  hideVolume = false,
  transportLocked = false,
  disabled = false,
  ariaLabel,
  className,
  appearance,
}: VdPlayerBarProps) {
  const { t, clock } = useT()
  const safe = track ?? DEFAULT_TRACK
  const title = safe.title ?? ''
  const artist = safe.artist ?? ''
  const seed = safe.seed || title || 'track'
  const total = Math.max(1, Number.isFinite(safe.duration) ? safe.duration : 1)
  const speed = appearanceNumber(appearance?.motionSpeed, 1, 0.25, 3)
  const clampTime = (value: number) => Math.min(total, Math.max(0, value))

  const [isPlaying, setIsPlaying] = useSyncedState(playing, defaultPlaying)
  const [isLiked, setIsLiked] = useSyncedState(liked, defaultLiked)
  const [isShuffle, setIsShuffle] = useSyncedState(shuffle, defaultShuffle)
  const [repeatMode, setRepeatMode] = useSyncedState<VdPlayerBarRepeat>(
    repeat,
    defaultRepeat,
  )
  const [level, setLevel] = useSyncedState(volume, defaultVolume)
  const [isMuted, setIsMuted] = useSyncedState(muted, defaultMuted)
  const [lyricsOpen, setLyricsOpen] = useSyncedState(lyricsOpenProp, false)
  const [queueOpen, setQueueOpen] = useSyncedState(queueOpenProp, false)
  const [likePops, setLikePops] = useState(0)

  // Playhead. A new track starts at 0; a new `current` jumps to it.
  const trackKey = `${title}|${artist}|${seed}|${total}`
  const [time, setTime] = useState(() => clampTime(current ?? 0))
  const timeRef = useRef(time)
  const [seenTrack, setSeenTrack] = useState(trackKey)
  const [seenCurrent, setSeenCurrent] = useState(current)
  if (trackKey !== seenTrack || current !== seenCurrent) {
    const next = current !== seenCurrent ? clampTime(current ?? 0) : 0
    setSeenTrack(trackKey)
    setSeenCurrent(current)
    setTime(next)
  }
  // The clock loop reads the playhead from the ref; a reset above lands there too.
  useIsoLayoutEffect(() => {
    timeRef.current = time
    // Only a new track or start point resets it; the loop keeps it current otherwise.
  }, [seenTrack, seenCurrent])

  const rootRef = useRef<HTMLDivElement>(null)
  const waveRef = useRef<HTMLDivElement>(null)
  const volumeRef = useRef<HTMLDivElement>(null)
  const scrubRef = useRef<number | null>(null)
  const volumeDragRef = useRef<number | null>(null)

  // Latest callbacks and repeat mode for the clock loop, without restarting it.
  const live = useRef({ onNext, onPlayingChange, repeatMode, getTime })
  useEffect(() => {
    live.current = { onNext, onPlayingChange, repeatMode, getTime }
  })


  const paint = useCallback((seconds: number) => {
    waveRef.current?.style.setProperty('--vdh-p', String(seconds / total))
  }, [total])

  useIsoLayoutEffect(() => {
    paint(timeRef.current)
  }, [time, total])

  // Advances the clock while playing. Uses rAF when animations are on, or a low-power
  // 500ms interval when UI Animations is off / document is hidden to minimize CPU & GPU load.
  useEffect(() => {
    if (!isPlaying || disabled) return
    let frame = 0
    let interval: ReturnType<typeof setInterval> | undefined
    let last = performance.now()
    let shown = Math.floor(timeRef.current)
    const step = (now: number) => {
      const delta = Math.min(0.6, (now - last) / 1000)
      last = now
      const read = live.current.getTime
      if (scrubRef.current === null && read) {
        const next = Math.min(total, Math.max(0, read()))
        timeRef.current = next
        paint(next)
        if (Math.floor(next) !== shown) {
          shown = Math.floor(next)
          setTime(next)
        }
      } else if (scrubRef.current === null) {
        let next = timeRef.current + delta * speed
        if (next >= total) {
          next = 0
          timeRef.current = 0
          setTime(0)
          shown = 0
          if (live.current.repeatMode !== 'one') live.current.onNext?.()
        }
        timeRef.current = next
        paint(next)
        if (Math.floor(next) !== shown) {
          shown = Math.floor(next)
          setTime(next)
        }
      }
    }
    const reduced =
      typeof document !== 'undefined' &&
      (document.documentElement.dataset.motion === 'reduced' || document.hidden)
    if (reduced) {
      interval = setInterval(() => step(performance.now()), 500)
    } else {
      const tick = (now: number) => {
        step(now)
        frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
    }
    return () => {
      if (frame) cancelAnimationFrame(frame)
      if (interval) clearInterval(interval)
      setTime(timeRef.current)
    }
  }, [isPlaying, disabled, speed, total, paint])

  const seekTo = (seconds: number) => {
    const next = clampTime(seconds)
    timeRef.current = next
    paint(next)
    setTime(next)
    onSeek?.(next)
  }

  const changePlaying = (next: boolean) => {
    setIsPlaying(next)
    onPlayingChange?.(next)
  }

  const togglePlaying = () => {
    if (disabled) return
    changePlaying(!isPlaying)
  }

  // Only the playhead's picture goes back to 0 here. Seeking the song that is about to be
  // left would restart it for a moment (an audible blip) before the next one starts.
  const showStart = () => {
    timeRef.current = 0
    paint(0)
    setTime(0)
  }

  const goPrev = () => {
    if (disabled) return
    if (timeRef.current > 3 || !onPrev) seekTo(0)
    else {
      showStart()
      onPrev()
    }
  }

  const goNext = () => {
    if (disabled) return
    showStart()
    onNext?.()
  }

  const toggleLike = () => {
    if (disabled) return
    const next = !isLiked
    setIsLiked(next)
    if (next) setLikePops((count) => count + 1)
    onLikedChange?.(next)
  }

  const toggleShuffle = () => {
    if (disabled) return
    const next = !isShuffle
    setIsShuffle(next)
    onShuffleChange?.(next)
  }

  const cycleRepeat = () => {
    if (disabled) return
    const next = NEXT_REPEAT[repeatMode] ?? 'off'
    setRepeatMode(next)
    onRepeatChange?.(next)
  }

  const setVolume = (value: number) => {
    const next = Math.round(Math.min(100, Math.max(0, value)))
    setLevel(next)
    onVolumeChange?.(next)
    if (isMuted && next > 0) {
      setIsMuted(false)
      onMutedChange?.(false)
    }
  }

  const toggleMute = () => {
    if (disabled) return
    const next = !isMuted
    setIsMuted(next)
    onMutedChange?.(next)
  }

  // Share of a horizontal element under the pointer; rect and pointer share one scale.
  // The scrubber and the volume slider stay left to right in every language (dir="ltr").
  const ratioAt = (node: HTMLElement | null, clientX: number) => {
    if (!node) return 0
    const rect = node.getBoundingClientRect()
    const ratio = rect.width ? (clientX - rect.left) / rect.width : 0
    return Math.min(1, Math.max(0, ratio))
  }

  const onWaveDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || transportLocked || (event.pointerType === 'mouse' && event.button !== 0))
      return
    scrubRef.current = event.pointerId
    event.currentTarget.setPointerCapture(event.pointerId)
    seekTo(ratioAt(waveRef.current, event.clientX) * total)
  }

  const onWaveMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (scrubRef.current !== event.pointerId) return
    seekTo(ratioAt(waveRef.current, event.clientX) * total)
  }

  const onWaveUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (scrubRef.current !== event.pointerId) return
    scrubRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const onWaveKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (disabled || transportLocked) return
    const forward = 'ArrowRight'
    const back = 'ArrowLeft'
    const now = timeRef.current
    let next: number | null = null
    if (event.key === forward || event.key === 'ArrowUp') next = now + 5
    else if (event.key === back || event.key === 'ArrowDown') next = now - 5
    else if (event.key === 'PageUp') next = now + 15
    else if (event.key === 'PageDown') next = now - 15
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = total - 1
    else if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault()
      togglePlaying()
      return
    }
    if (next === null) return
    event.preventDefault()
    seekTo(next)
  }

  const onVolumeDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || (event.pointerType === 'mouse' && event.button !== 0))
      return
    volumeDragRef.current = event.pointerId
    event.currentTarget.setPointerCapture(event.pointerId)
    setVolume(ratioAt(volumeRef.current, event.clientX) * 100)
  }

  const onVolumeMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (volumeDragRef.current !== event.pointerId) return
    setVolume(ratioAt(volumeRef.current, event.clientX) * 100)
  }

  const onVolumeUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (volumeDragRef.current !== event.pointerId) return
    volumeDragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const onVolumeKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (disabled) return
    const forward = 'ArrowRight'
    const back = 'ArrowLeft'
    const now = isMuted ? 0 : level
    let next: number | null = null
    if (event.key === forward || event.key === 'ArrowUp') next = now + 5
    else if (event.key === back || event.key === 'ArrowDown') next = now - 5
    else if (event.key === 'PageUp') next = now + 20
    else if (event.key === 'PageDown') next = now - 20
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = 100
    if (next === null) return
    event.preventDefault()
    setVolume(next)
  }

  // Waveform bar heights come from the track seed, so every track has its own shape.
  const bars = useMemo(() => {
    const random = coverRandom(`${seed}:wave`)
    return Array.from({ length: WAVE_BARS }, (_, index) => {
      const envelope =
        0.55 + 0.45 * Math.sin((index / (WAVE_BARS - 1)) * Math.PI)
      const height = Math.max(
        0.16,
        Math.min(1, (0.25 + random() * 0.75) * envelope),
      )
      return (
        <span
          key={index}
          className="vdh-bar"
          style={{ '--vdh-h': n2(height) } as CSSProperties}
        />
      )
    })
  }, [seed])

  const shownVolume = isMuted ? 0 : Math.min(100, Math.max(0, level))
  const volumeIcon = shownVolume === 0 ? 0 : shownVolume < 50 ? 1 : 2
  const repeatLabel =
    repeatMode === 'one'
      ? t('Repeat one')
      : repeatMode === 'all'
        ? t('Repeat all')
        : t('Repeat off')

  return (
    <div
      ref={rootRef}
      className={`vdh-root${className ? ` ${className}` : ''}`}
      data-playing={(isPlaying && !disabled) || undefined}
      data-disabled={disabled || undefined}
      style={
        {
          ...appearanceStyle(appearance, 'vd-player-bar'),
          '--vdh-v': shownVolume / 100,
        } as CSSProperties
      }
    >
      <section className="vdh-bar-shell" aria-label={ariaLabel ?? t('Player')}>
        <div className="vdh-left">
          <OpenWrap onOpen={onOpen} title={title}>
            <span className="vdh-cover">
              <KitCover src={safe.cover}>
                <VdhCover seed={seed} />
              </KitCover>
            </span>
            <span className="vdh-meta">
              <span className="vdh-title" dir="auto">
                {title}
              </span>
              {onArtist && !onOpen ? (
                <button type="button" className="vdh-artist vd-artist-link" dir="auto" onClick={onArtist}>
                  {artist}
                </button>
              ) : (
                <span className="vdh-artist" dir="auto">
                  {artist}
                </span>
              )}
            </span>
          </OpenWrap>
          <button
            type="button"
            className="vdh-btn vdh-like"
            disabled={disabled}
            aria-label={t('Save {title}', { title })}
            aria-pressed={isLiked}
            onClick={toggleLike}
          >
            <svg
              key={likePops}
              className="vdh-heart"
              data-pop={likePops > 0 ? '' : undefined}
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path d={HEART} />
            </svg>
          </button>
          {onLyricsChange ? (
            <button
              type="button"
              className="vdh-btn vdh-toggle vdh-lyrics-mobile"
              disabled={disabled}
              aria-label={t('Lyrics')}
              aria-pressed={lyricsOpen}
              onClick={() => {
                const next = !lyricsOpen
                setLyricsOpen(next)
                onLyricsChange?.(next)
              }}
            >
              <svg className="vdh-line" viewBox="0 0 24 24" aria-hidden="true">
                <rect x="3" y="5" width="18" height="14" rx="3" />
                <path d="M7 12h4M13 12h4M7 15.5h6M15 15.5h2" />
              </svg>
            </button>
          ) : null}
        </div>

        <div className="vdh-center">
          <div className="vdh-controls" dir="ltr">
            <button
              type="button"
              className="vdh-btn vdh-toggle vdh-shuffle"
              disabled={disabled || transportLocked}
              aria-label={t('Shuffle')}
              aria-pressed={isShuffle}
              onClick={toggleShuffle}
            >
              <svg className="vdh-line" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M3 6.8h3c1.9 0 3.1.9 4.1 2.5l3.6 5.6c1 1.6 2.2 2.4 4.1 2.4H21" />
                <path d="M3 17.3h3c1.5 0 2.6-.6 3.5-1.7" />
                <path d="M14.3 8.5c.9-1.1 2-1.7 3.5-1.7H21" />
                <path d="M18.6 4.3 21 6.8l-2.4 2.4" />
                <path d="M18.6 14.9 21 17.3l-2.4 2.4" />
              </svg>
            </button>
            <button
              type="button"
              className="vdh-btn vdh-step vdh-prev"
              disabled={disabled || transportLocked}
              aria-label={t('Previous')}
              onClick={goPrev}
            >
              <svg className="vdh-solid" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M18.6 5.9c0-.9-1-1.4-1.7-.9l-8.4 5.9c-.7.5-.7 1.5 0 2l8.4 5.9c.7.5 1.7 0 1.7-.9Z" />
                <rect x="5.2" y="5" width="2.4" height="14" rx="1.2" />
              </svg>
            </button>
            <button
              type="button"
              className="vdh-play"
              disabled={disabled || transportLocked}
              aria-label={isPlaying ? t('Pause') : t('Play')}
              aria-pressed={isPlaying}
              onClick={togglePlaying}
            >
              <svg
                className="vdh-play-icon vdh-play-icon-play"
                viewBox="0 0 16 16"
                aria-hidden="true"
              >
                <path d="M5 3.2c0-.8.86-1.28 1.54-.86l7.1 4.4c.64.4.64 1.33 0 1.72l-7.1 4.4C5.86 13.28 5 12.8 5 12z" />
              </svg>
              <svg
                className="vdh-play-icon vdh-play-icon-pause"
                viewBox="0 0 16 16"
                aria-hidden="true"
              >
                <rect x="3.5" y="2.5" width="3" height="11" rx="1.2" />
                <rect x="9.5" y="2.5" width="3" height="11" rx="1.2" />
              </svg>
            </button>
            <button
              type="button"
              className="vdh-btn vdh-step vdh-next"
              disabled={disabled || transportLocked}
              aria-label={t('Next')}
              onClick={goNext}
            >
              <svg className="vdh-solid" viewBox="0 0 24 24" aria-hidden="true">
                <g transform="matrix(-1 0 0 1 24 0)">
                  <path d="M18.6 5.9c0-.9-1-1.4-1.7-.9l-8.4 5.9c-.7.5-.7 1.5 0 2l8.4 5.9c.7.5 1.7 0 1.7-.9Z" />
                  <rect x="5.2" y="5" width="2.4" height="14" rx="1.2" />
                </g>
              </svg>
            </button>
            <button
              type="button"
              className="vdh-btn vdh-toggle vdh-repeat"
              disabled={disabled || transportLocked}
              aria-label={repeatLabel}
              aria-pressed={repeatMode !== 'off'}
              data-mode={repeatMode}
              onClick={cycleRepeat}
            >
              <svg className="vdh-line" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M17 3.6 19.8 6.4 17 9.2" />
                <path d="M4.2 11.2v-.8a4 4 0 0 1 4-4h11.4" />
                <path d="M7 20.4 4.2 17.6 7 14.8" />
                <path d="M19.8 12.8v.8a4 4 0 0 1-4 4H4.4" />
              </svg>
              <span className="vdh-one" aria-hidden="true">
                1
              </span>
            </button>
          </div>

          <div className="vdh-scrub" dir="ltr">
            <span className="vdh-time vdh-time-start">
              <span className="vdh-load" data-on={loading || undefined} aria-hidden="true" />
              {clock(time)}
            </span>
            <div
              ref={waveRef}
              className="vdh-wave"
              role="slider"
              tabIndex={disabled || transportLocked ? -1 : 0}
              aria-label={t('Seek')}
              aria-valuemin={0}
              aria-valuemax={Math.round(total)}
              aria-valuenow={Math.floor(time)}
              aria-valuetext={t('{time} of {total}', {
                time: clock(time),
                total: clock(total),
              })}
              aria-disabled={disabled || transportLocked || undefined}
              onPointerDown={onWaveDown}
              onPointerMove={onWaveMove}
              onPointerUp={onWaveUp}
              onPointerCancel={onWaveUp}
              onKeyDown={onWaveKey}
            >
              <span className="vdh-bars vdh-bars-dim" aria-hidden="true">
                {bars}
              </span>
              <span className="vdh-bars vdh-bars-ink" aria-hidden="true">
                {bars}
              </span>
            </div>
            <span className="vdh-time">{clock(total)}</span>
          </div>
        </div>

        <div className="vdh-right">
          {onLyricsChange ? (
            <button
              type="button"
              className="vdh-btn vdh-toggle vdh-lyrics"
              disabled={disabled}
              aria-label={t('Lyrics')}
              aria-pressed={lyricsOpen}
              onClick={() => {
                const next = !lyricsOpen
                setLyricsOpen(next)
                onLyricsChange?.(next)
              }}
            >
              <svg className="vdh-line" viewBox="0 0 24 24" aria-hidden="true">
                <rect x="3" y="5" width="18" height="14" rx="3" />
                <path d="M7 12h4M13 12h4M7 15.5h6M15 15.5h2" />
              </svg>
            </button>
          ) : null}
          {onDevice ? (
            <button
              type="button"
              className="vdh-btn vdh-device"
              disabled={disabled}
              aria-label={t('Connect to a device')}
              onClick={() => onDevice?.()}
            >
              <svg className="vdh-line" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M11 17.4H5.2a2 2 0 0 1-2-2V6.2a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v.8" />
                <rect x="13.6" y="9" width="7.2" height="11.4" rx="2" />
                <circle cx="17.2" cy="16.4" r="1.4" />
              </svg>
            </button>
          ) : null}
          {!hideVolume && (
          <div className="vdh-volume" dir="ltr">
            <button
              type="button"
              className="vdh-btn vdh-mute"
              disabled={disabled}
              aria-label={isMuted ? t('Unmute') : t('Mute')}
              aria-pressed={isMuted}
              data-level={volumeIcon}
              onClick={toggleMute}
            >
              <svg className="vdh-line" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4.2 9.4h2.9L11.2 6v12l-4.1-3.4H4.2a1 1 0 0 1-1-1V10.4a1 1 0 0 1 1-1Z" />
                <path
                  className="vdh-wave-1"
                  d="M14.6 9.6a3.4 3.4 0 0 1 0 4.8"
                />
                <path
                  className="vdh-wave-2"
                  d="M17.1 7.1a6.9 6.9 0 0 1 0 9.8"
                />
                <path
                  className="vdh-cross"
                  d="M15 9.6l4.8 4.8M19.8 9.6 15 14.4"
                />
              </svg>
            </button>
            <div
              ref={volumeRef}
              className="vdh-slider"
              role="slider"
              tabIndex={disabled ? -1 : 0}
              aria-label={t('Volume')}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={shownVolume}
              aria-disabled={disabled || undefined}
              onPointerDown={onVolumeDown}
              onPointerMove={onVolumeMove}
              onPointerUp={onVolumeUp}
              onPointerCancel={onVolumeUp}
              onKeyDown={onVolumeKey}
            >
              <span className="vdh-rail" aria-hidden="true">
                <span className="vdh-rail-fill" />
              </span>
              <span className="vdh-knob" aria-hidden="true" />
            </div>
          </div>
          )}
          <button
            type="button"
            className="vdh-btn vdh-queue"
            disabled={disabled}
            aria-label={t('Now playing and queue')}
            aria-pressed={queueOpen}
            onClick={() => {
              const next = !queueOpen
              setQueueOpen(next)
              onQueueChange?.(next)
            }}
          >
            {queueOpen ? (
              <PanelRight className="vdh-line" aria-hidden="true" />
            ) : (
              <PanelRightOpen className="vdh-line" aria-hidden="true" />
            )}
          </button>
        </div>
      </section>
    </div>
  )
}
