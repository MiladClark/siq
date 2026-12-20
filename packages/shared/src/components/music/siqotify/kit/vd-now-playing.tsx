'use client'

import { fadeVertical } from '../edge-fade'

import { coverRandom, coverShape, type CoverShape } from './cover-shape'
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { Plus } from 'lucide-react'
import './vd-now-playing.css'
import KitCover from './kit-cover'
import { appearanceStyle, type ComponentAppearance } from './appearance'
import { useT } from '../i18n'

// Now Playing. The right-hand panel of a desktop listening app: a header with close, the
// big cover of the current track, its title and artist with a like heart, a live waveform
// that dances while the track plays, an "About the artist" card with a follow pill, and
// the "Up next" queue. The body scrolls inside the panel; the header stays put.

export type VdNowPlayingTrack = {
  title: string
  artist: string
  /** Seed of the generative cover and waveform. */
  seed: string
  duration?: number
  /** Real artwork over the generative cover. */
  cover?: string | null
}

export type VdNowPlayingQueueItem = {
  id: string
  title: string
  artist: string
  seed: string
  cover?: string | null
}

export type VdNowPlayingAbout = {
  /** Defaults to the track artist. */
  name?: string
  listeners?: string
  bio?: string
  /** Seed of the banner art. Defaults to one made from the artist name. */
  seed?: string
  /** Photo of the artist for the banner. */
  image?: string | null
}

const DEFAULT_TRACK: VdNowPlayingTrack = {
  title: 'Midnight Drive',
  artist: 'The Quiet Hours',
  seed: 'midnight-drive',
  duration: 187,
}

const DEFAULT_QUEUE: VdNowPlayingQueueItem[] = [
  {
    id: 'golden-hour',
    title: 'Golden Hour',
    artist: 'Arlo Vance',
    seed: 'golden-hour',
  },
  {
    id: 'static-hearts',
    title: 'Static Hearts',
    artist: 'Neon Orchard',
    seed: 'static-hearts',
  },
  {
    id: 'slow-rivers',
    title: 'Slow Rivers',
    artist: 'Lune',
    seed: 'slow-rivers',
  },
  {
    id: 'ninety-lights',
    title: 'Ninety Lights',
    artist: 'Kaveh Nour',
    seed: 'ninety-lights',
  },
]

const DEFAULT_ABOUT: VdNowPlayingAbout = {
  listeners: '1.2M monthly listeners',
  bio: 'Late-night songs built from warm synths, soft voices and slow drums. Written on the road, mixed for headphones.',
}

export type VdNowPlayingProps = {
  track?: VdNowPlayingTrack
  queue?: VdNowPlayingQueueItem[]
  about?: VdNowPlayingAbout
  playing?: boolean
  defaultPlaying?: boolean
  onPlayingChange?: (playing: boolean) => void
  liked?: boolean
  defaultLiked?: boolean
  onLikedChange?: (liked: boolean) => void
  /** The artist name under the title opens the artist. */
  onArtist?: () => void
  following?: boolean
  defaultFollowing?: boolean
  onFollowingChange?: (following: boolean) => void
  onSelect?: (id: string) => void
  onClose?: () => void
  onMore?: () => void
  onOpenQueue?: () => void
  onAddToPlaylist?: () => void
  /**
   * The full player on phones, where the mini player has no room for them: shuffle, previous,
   * next and repeat (off → all → one) under the play button. Shown only when `onNext` is given.
   */
  shuffle?: boolean
  onShuffleChange?: (shuffle: boolean) => void
  repeat?: 'off' | 'all' | 'one'
  onRepeatChange?: (repeat: 'off' | 'all' | 'one') => void
  onNext?: () => void
  onPrev?: () => void
  /** Panel height in px. */
  height?: number
  transportLocked?: boolean
  disabled?: boolean
  heading?: string
  aboutHeading?: string
  queueHeading?: string
  queueAction?: string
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
function vdiCoverArt({ kind, dark, values }: CoverShape): ReactNode {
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

function VdiCover({ seed, slice }: { seed: string; slice?: boolean }) {
  const art = useMemo(() => vdiCoverArt(coverShape(seed)), [seed])
  return (
    <svg
      className="vdi-art"
      viewBox="0 0 100 100"
      preserveAspectRatio={slice ? 'xMidYMid slice' : undefined}
      aria-hidden="true"
    >
      {art}
    </svg>
  )
}

// ---------------------------------------------------------------------------

const WAVE_BARS = 34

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

export default function VdNowPlaying({
  track = DEFAULT_TRACK,
  queue = DEFAULT_QUEUE,
  about = DEFAULT_ABOUT,
  playing,
  defaultPlaying = false,
  onPlayingChange,
  liked,
  defaultLiked = false,
  onLikedChange,
  onArtist,
  following,
  defaultFollowing = false,
  onFollowingChange,
  onSelect,
  onClose,
  onMore,
  onOpenQueue,
  onAddToPlaylist,
  shuffle = false,
  onShuffleChange,
  repeat = 'off',
  onRepeatChange,
  onNext,
  onPrev,
  height = 620,
  transportLocked = false,
  disabled = false,
  heading: headingProp,
  aboutHeading: aboutHeadingProp,
  queueHeading: queueHeadingProp,
  queueAction: queueActionProp,
  ariaLabel,
  className,
  appearance,
}: VdNowPlayingProps) {
  const { t } = useT()
  const heading = headingProp ?? t('Now playing')
  const aboutHeading = aboutHeadingProp ?? t('About the artist')
  const queueHeading = queueHeadingProp ?? t('Up next')
  const queueAction = queueActionProp ?? t('Open queue')
  const safe = track ?? DEFAULT_TRACK
  const title = safe.title ?? ''
  const artist = safe.artist ?? ''
  const seed = safe.seed || title || 'track'
  const list = Array.isArray(queue) ? queue : []
  const info = about ?? DEFAULT_ABOUT
  const aboutName = info.name || artist
  const aboutSeed = info.seed || `${aboutName}:artist`

  const [isPlaying, setIsPlaying] = useSyncedState(playing, defaultPlaying)
  const [isLiked, setIsLiked] = useSyncedState(liked, defaultLiked)
  const [isFollowing, setIsFollowing] = useSyncedState(
    following,
    defaultFollowing,
  )
  const [likePops, setLikePops] = useState(0)
  const live = isPlaying && !disabled

  const togglePlaying = () => {
    if (disabled) return
    const next = !isPlaying
    setIsPlaying(next)
    onPlayingChange?.(next)
  }

  const toggleLike = () => {
    if (disabled) return
    const next = !isLiked
    setIsLiked(next)
    if (next) setLikePops((count) => count + 1)
    onLikedChange?.(next)
  }

  const toggleFollow = () => {
    if (disabled) return
    const next = !isFollowing
    setIsFollowing(next)
    onFollowingChange?.(next)
  }

  // Bar heights of the live waveform come from the track seed.
  const bars = useMemo(() => {
    const random = coverRandom(`${seed}:wave`)
    return Array.from({ length: WAVE_BARS }, (_, index) => {
      const envelope = 0.5 + 0.5 * Math.sin((index / (WAVE_BARS - 1)) * Math.PI)
      const h = Math.max(0.18, Math.min(1, (0.3 + random() * 0.7) * envelope))
      return (
        <span
          key={index}
          className="vdi-bar"
          style={
            {
              '--vdi-h': n2(h),
              '--vdi-i': index,
              '--vdi-d': n2(0.7 + random() * 0.5),
            } as CSSProperties
          }
        />
      )
    })
  }, [seed])

  const px = Math.max(320, Number.isFinite(height) ? height : 640)

  return (
    <div
      className={`vdi-root${className ? ` ${className}` : ''}`}
      data-playing={live || undefined}
      data-disabled={disabled || undefined}
      style={
        {
          ...appearanceStyle(appearance, 'vd-now-playing'),
          '--vdi-height': `${px}px`,
        } as CSSProperties
      }
    >
      <aside className="vdi-panel" aria-label={ariaLabel ?? heading}>
        <header className="vdi-head">
          <span className="vdi-heading" dir="auto">
            {heading}
          </span>
          <button
            type="button"
            className="vdi-icon-btn"
            disabled={disabled}
            aria-label={t('More options')}
            onClick={() => onMore?.()}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="5.5" cy="12" r="1.7" />
              <circle cx="12" cy="12" r="1.7" />
              <circle cx="18.5" cy="12" r="1.7" />
            </svg>
          </button>
          <button
            type="button"
            className="vdi-icon-btn vdi-close"
            disabled={disabled}
            aria-label={t('Close panel')}
            onClick={() => onClose?.()}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
            </svg>
          </button>
        </header>

        <div ref={fadeVertical} className="vdi-scroll">
          <div className="vdi-cover">
            <span key={seed} className="vdi-cover-layer">
              <KitCover src={safe.cover} priority>
                <VdiCover seed={seed} />
              </KitCover>
            </span>
            {!disabled && onAddToPlaylist && (
              <button
                type="button"
                className="vdi-save"
                aria-label={t('Add to playlist')}
                aria-haspopup="dialog"
                onClick={onAddToPlaylist}
              >
                <Plus size={22} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="vdi-info">
            <span className="vdi-text">
              <span key={`${title}|${artist}`} className="vdi-title" dir="auto">
                {title}
              </span>
              {onArtist ? (
                <button type="button" className="vdi-artist vd-artist-link" dir="auto" onClick={onArtist}>
                  {artist}
                </button>
              ) : (
                <span className="vdi-artist" dir="auto">
                  {artist}
                </span>
              )}
            </span>
            <button
              type="button"
              className="vdi-like"
              disabled={disabled}
              aria-label={t('Save {title}', { title })}
              aria-pressed={isLiked}
              onClick={toggleLike}
            >
              <svg
                key={likePops}
                className="vdi-heart"
                data-pop={likePops > 0 ? '' : undefined}
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path d={HEART} />
              </svg>
            </button>
          </div>

          <div className="vdi-live">
            <span className="vdi-wave" aria-hidden="true">
              {bars}
            </span>
            <button
              type="button"
              className="vdi-play"
              disabled={disabled || transportLocked}
              aria-label={
                isPlaying
                  ? t('Pause {title}', { title })
                  : t('Play {title}', { title })
              }
              aria-pressed={isPlaying}
              onClick={togglePlaying}
            >
              <svg
                className="vdi-play-icon vdi-play-icon-play"
                viewBox="0 0 16 16"
                aria-hidden="true"
              >
                <path d="M5 3.2c0-.8.86-1.28 1.54-.86l7.1 4.4c.64.4.64 1.33 0 1.72l-7.1 4.4C5.86 13.28 5 12.8 5 12z" />
              </svg>
              <svg
                className="vdi-play-icon vdi-play-icon-pause"
                viewBox="0 0 16 16"
                aria-hidden="true"
              >
                <rect x="3.5" y="2.5" width="3" height="11" rx="1.2" />
                <rect x="9.5" y="2.5" width="3" height="11" rx="1.2" />
              </svg>
            </button>
          </div>

          {onNext ? (
            <div className="vdi-transport" dir="ltr">
              <button
                type="button"
                className="vdi-mode"
                disabled={disabled || transportLocked}
                aria-label={t('Shuffle')}
                aria-pressed={shuffle}
                onClick={() => onShuffleChange?.(!shuffle)}
              >
                <svg className="vdi-line" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M3 6.8h3c1.9 0 3.1.9 4.1 2.5l3.6 5.6c1 1.6 2.2 2.4 4.1 2.4H21" />
                  <path d="M3 17.3h3c1.5 0 2.6-.6 3.5-1.7" />
                  <path d="M14.3 8.5c.9-1.1 2-1.7 3.5-1.7H21" />
                  <path d="M18.6 4.3 21 6.8l-2.4 2.4" />
                  <path d="M18.6 14.9 21 17.3l-2.4 2.4" />
                </svg>
              </button>
              <button
                type="button"
                className="vdi-step"
                disabled={disabled || transportLocked}
                aria-label={t('Previous')}
                onClick={() => onPrev?.()}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M18.6 5.9c0-.9-1-1.4-1.7-.9l-8.4 5.9c-.7.5-.7 1.5 0 2l8.4 5.9c.7.5 1.7 0 1.7-.9Z" />
                  <rect x="5.2" y="5" width="2.4" height="14" rx="1.2" />
                </svg>
              </button>
              <button
                type="button"
                className="vdi-step"
                disabled={disabled || transportLocked}
                aria-label={t('Next')}
                onClick={() => onNext()}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <g transform="matrix(-1 0 0 1 24 0)">
                    <path d="M18.6 5.9c0-.9-1-1.4-1.7-.9l-8.4 5.9c-.7.5-.7 1.5 0 2l8.4 5.9c.7.5 1.7 0 1.7-.9Z" />
                    <rect x="5.2" y="5" width="2.4" height="14" rx="1.2" />
                  </g>
                </svg>
              </button>
              <button
                type="button"
                className="vdi-mode"
                disabled={disabled || transportLocked}
                aria-label={
                  repeat === 'one'
                    ? t('Repeat one')
                    : repeat === 'all'
                      ? t('Repeat all')
                      : t('Repeat off')
                }
                aria-pressed={repeat !== 'off'}
                data-mode={repeat}
                onClick={() =>
                  onRepeatChange?.(
                    repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off',
                  )
                }
              >
                <svg className="vdi-line" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M17 3.6 19.8 6.4 17 9.2" />
                  <path d="M4.2 11.2v-.8a4 4 0 0 1 4-4h11.4" />
                  <path d="M7 20.4 4.2 17.6 7 14.8" />
                  <path d="M19.8 12.8v.8a4 4 0 0 1-4 4H4.4" />
                </svg>
                <span className="vdi-one" aria-hidden="true">
                  1
                </span>
              </button>
            </div>
          ) : null}

          <section className="vdi-card vdi-about" aria-label={aboutHeading}>
            <div className="vdi-banner">
              <span key={aboutSeed} className="vdi-cover-layer">
                <KitCover src={info.image}>
                  <VdiCover seed={aboutSeed} slice />
                </KitCover>
              </span>
              <span className="vdi-banner-label" dir="auto">
                {aboutHeading}
              </span>
            </div>
            <div className="vdi-about-body">
              <span className="vdi-about-name" dir="auto">
                {aboutName}
              </span>
              {info.listeners ? (
                <span className="vdi-about-meta" dir="auto">
                  {info.listeners}
                </span>
              ) : null}
              {info.bio ? (
                <p className="vdi-about-bio" dir="auto">
                  {info.bio}
                </p>
              ) : null}
              <button
                type="button"
                className="vdi-follow"
                disabled={disabled}
                aria-pressed={isFollowing}
                onClick={toggleFollow}
              >
                {isFollowing ? t('Following') : t('Follow')}
              </button>
            </div>
          </section>

          {list.length ? (
            <section className="vdi-card vdi-next" aria-label={queueHeading}>
              <div className="vdi-next-head">
                <span className="vdi-next-title" dir="auto">
                  {queueHeading}
                </span>
                <button
                  type="button"
                  className="vdi-link"
                  disabled={disabled}
                  onClick={() => onOpenQueue?.()}
                >
                  {queueAction}
                </button>
              </div>
              <ul className="vdi-list">
                {list.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="vdi-row"
                      disabled={disabled}
                      aria-label={t('Play {title} by {artist}', {
                        title: item.title,
                        artist: item.artist,
                      })}
                      onClick={() => onSelect?.(item.id)}
                    >
                      <span className="vdi-row-cover">
                        <KitCover src={item.cover}>
                          <VdiCover seed={item.seed || item.id} />
                        </KitCover>
                        <svg
                          className="vdi-row-play"
                          viewBox="0 0 16 16"
                          aria-hidden="true"
                        >
                          <path d="M5 3.2c0-.8.86-1.28 1.54-.86l7.1 4.4c.64.4.64 1.33 0 1.72l-7.1 4.4C5.86 13.28 5 12.8 5 12z" />
                        </svg>
                      </span>
                      <span className="vdi-row-text">
                        <span className="vdi-row-title" dir="auto">
                          {item.title}
                        </span>
                        <span className="vdi-row-artist" dir="auto">
                          {item.artist}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </aside>
    </div>
  )
}
