'use client'

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent as ReactChangeEvent,
  type CSSProperties,
  type FormEvent as ReactFormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { flushSync } from 'react-dom'
import './vd-top-bar.css'
import { appearanceStyle, type ComponentAppearance } from './appearance'
import { useT } from '../i18n'

// Top Bar. The header of the main column: round back / forward buttons, a big pill search
// field in the middle, and Go Pro, notifications and the profile avatar on the end side.
// The search pill rests compact, springs wider on hover and stays wide while it is focused
// or holds text. ⌘K / Ctrl+K and "/" jump into it from anywhere on the page.

export type VdTopBarProps = {
  value?: string
  defaultValue?: string
  onChange?: (value: string) => void
  onSubmit?: (value: string) => void
  onFocusChange?: (focused: boolean) => void
  /** Called when the field is focused or clicked, and on ⌘K: the app opens its results here. */
  onOpenResults?: () => void
  placeholder?: string
  searchLabel?: string
  clearLabel?: string
  /** Listens for ⌘K / Ctrl+K and "/" on the window. */
  shortcuts?: boolean
  onBack?: () => void
  onForward?: () => void
  canGoBack?: boolean
  canGoForward?: boolean
  backLabel?: string
  forwardLabel?: string
  proLabel?: string
  onPro?: () => void
  notifications?: number
  onBell?: () => void
  bellLabel?: string
  avatarLetter?: string
  onProfile?: () => void
  profileLabel?: string
  /** Profile photo; without one the letter shows, and without a letter a person icon. */
  avatarSrc?: string | null
  /** The profile menu is open (for assistive tech). */
  profileOpen?: boolean
  /**
   * A search button left of the bell, for layouts that hide the field until asked (phones).
   * It reports presses; the page decides when the field shows.
   */
  onFind?: () => void
  findOpen?: boolean
  /** Light / dark switch next to the bell (shown when onThemeChange is given). */
  dark?: boolean
  onThemeChange?: (dark: boolean) => void
  disabled?: boolean
  ariaLabel?: string
  className?: string
  appearance?: ComponentAppearance
}

const noSubscribe = () => () => {}
function shortcutHint() {
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } })
      .userAgentData?.platform ||
    navigator.platform ||
    navigator.userAgent
  return /mac|iphone|ipad|ipod/i.test(platform) ? '⌘K' : 'Ctrl K'
}

export default function VdTopBar({
  value,
  defaultValue = '',
  onChange,
  onSubmit,
  onFocusChange,
  onOpenResults,
  placeholder: placeholderProp,
  searchLabel: searchLabelProp,
  clearLabel: clearLabelProp,
  shortcuts = true,
  onBack,
  onForward,
  canGoBack = true,
  canGoForward = false,
  backLabel: backLabelProp,
  forwardLabel: forwardLabelProp,
  proLabel: proLabelProp,
  onPro,
  notifications = 3,
  onFind,
  findOpen = false,
  onBell,
  bellLabel: bellLabelProp,
  avatarLetter = 'U',
  onProfile,
  profileLabel: profileLabelProp,
  avatarSrc,
  profileOpen,
  dark = false,
  onThemeChange,
  disabled = false,
  ariaLabel: ariaLabelProp,
  className,
  appearance,
}: VdTopBarProps) {
  const { t, num } = useT()
  const placeholder = placeholderProp ?? t('What do you want to listen to?')
  const searchLabel = searchLabelProp ?? t('Search')
  const clearLabel = clearLabelProp ?? t('Clear search')
  const backLabel = backLabelProp ?? t('Go back')
  const forwardLabel = forwardLabelProp ?? t('Go forward')
  const proLabel = proLabelProp ?? t('Go Pro')
  const bellLabel = bellLabelProp ?? t('Notifications')
  const profileLabel = profileLabelProp ?? t('Profile')
  const ariaLabel = ariaLabelProp ?? t('Top bar')
  const [text, setText] = useState(value ?? defaultValue)
  const [seen, setSeen] = useState(value)
  if (value !== seen) {
    setSeen(value)
    if (value !== undefined) setText(value)
  }
  const [focused, setFocused] = useState(false)
  // Shows Ctrl K instead of ⌘K outside Apple platforms (⌘K on the server render).
  const hint = useSyncExternalStore(noSubscribe, shortcutHint, () => '⌘K')
  const inputRef = useRef<HTMLInputElement>(null)
  const findButton = useRef<HTMLButtonElement>(null)
  const openedByFocus = useRef(false)
  const openRef = useRef(onOpenResults)
  useEffect(() => {
    openRef.current = onOpenResults
  })

  // ⌘K / Ctrl+K anywhere, or "/" outside other text fields, focuses the search.
  useEffect(() => {
    if (!shortcuts || disabled) return
    const onKey = (event: KeyboardEvent) => {
      const input = inputRef.current
      if (!input) return
      const combo =
        (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k'
      let slash = false
      if (
        event.key === '/' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        const target = event.target as HTMLElement | null
        const typing =
          !!target &&
          (target.isContentEditable ||
            /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
        slash = !typing
      }
      if (!combo && !slash) return
      event.preventDefault()
      const toggle = findButton.current
      if (toggle?.offsetWidth && toggle.getAttribute('aria-expanded') === 'false') {
        toggle.click()
        input.select()
      } else if (document.activeElement === input) {
        openRef.current?.()
      } else {
        input.focus()
        input.select()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [shortcuts, disabled])

  const update = (next: string) => {
    setText(next)
    onChange?.(next)
  }

  const onInput = (event: ReactChangeEvent<HTMLInputElement>) =>
    update(event.target.value)

  const onFormSubmit = (event: ReactFormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!disabled) onSubmit?.(text)
  }

  const onFieldKey = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    if (text) update('')
    else inputRef.current?.blur()
  }

  const clear = () => {
    update('')
    inputRef.current?.focus()
  }

  const count = Math.max(0, Math.floor(Number(notifications) || 0))
  const badge = count > 99 ? `${num(99)}+` : num(count)
  const expanded = focused || text !== ''

  return (
    <div
      className={`vdb-root${className ? ` ${className}` : ''}`}
      data-disabled={disabled || undefined}
      style={{ ...appearanceStyle(appearance, 'vd-top-bar') } as CSSProperties}
    >
      <header className="vdb-bar" aria-label={ariaLabel}>
        <div className="vdb-start">
          <button
            type="button"
            className="vdb-round vdb-history"
            aria-label={backLabel}
            title={backLabel}
            disabled={disabled || !canGoBack}
            onClick={onBack}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m14.5 5.5-6.5 6.5 6.5 6.5" />
            </svg>
          </button>
          <button
            type="button"
            className="vdb-round vdb-history"
            aria-label={forwardLabel}
            title={forwardLabel}
            disabled={disabled || !canGoForward}
            onClick={onForward}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m9.5 5.5 6.5 6.5-6.5 6.5" />
            </svg>
          </button>
        </div>

        <div className="vdb-search-row">
          <form
            className="vdb-field"
            role="search"
            data-expanded={expanded || undefined}
            data-focused={focused || undefined}
            data-filled={text !== '' || undefined}
            onSubmit={onFormSubmit}
            onClick={(event) => {
              if (disabled) return
              const target = event.target as HTMLElement
              if (target !== inputRef.current && !target.closest('button'))
                inputRef.current?.focus()
            }}
          >
            <svg className="vdb-glass" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="10.8" cy="10.8" r="6.3" />
              <path d="m15.6 15.6 4.4 4.4" />
            </svg>
            <input
              ref={inputRef}
              className="vdb-input"
              type="search"
              dir="auto"
              value={text}
              placeholder={placeholder}
              aria-label={searchLabel}
              aria-keyshortcuts={shortcuts ? 'Meta+K Control+K /' : undefined}
              autoComplete="off"
              spellCheck={false}
              disabled={disabled}
              onChange={onInput}
              onKeyDown={onFieldKey}
              onFocus={() => {
                setFocused(true)
                onFocusChange?.(true)
                openedByFocus.current = true
                onOpenResults?.()
              }}
              onBlur={() => {
                setFocused(false)
                openedByFocus.current = false
                onFocusChange?.(false)
              }}
              onClick={() => {
                if (openedByFocus.current) {
                  openedByFocus.current = false
                  return
                }
                onOpenResults?.()
              }}
            />
            <span className="vdb-end">
              <button
                type="button"
                className="vdb-clear"
                aria-label={clearLabel}
                tabIndex={text ? 0 : -1}
                aria-hidden={text ? undefined : true}
                disabled={disabled}
                onClick={clear}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M7 7l10 10M17 7 7 17" />
                </svg>
              </button>
              {shortcuts ? (
                <kbd className="vdb-kbd" aria-hidden="true">
                  {hint}
                </kbd>
              ) : null}
            </span>
          </form>
        </div>

        <div className="vdb-end-side">
          {proLabel ? (
            <button
              type="button"
              className="vdb-pro"
              aria-label={proLabel}
              disabled={disabled}
              onClick={onPro}
            >
              <svg className="vdb-spark" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 3.5c.5 4.3 2.7 6.5 7 7-4.3.5-6.5 2.7-7 7-.5-4.3-2.7-6.5-7-7 4.3-.5 6.5-2.7 7-7Z" />
              </svg>
              <span className="vdb-pro-label" dir="auto">
                {proLabel}
              </span>
            </button>
          ) : null}
          {onFind ? (
            <button
              type="button"
              ref={findButton}
              className="vdb-round vdb-find"
              aria-label={findOpen ? t('Close search') : t('Search')}
              aria-expanded={findOpen}
              title={findOpen ? t('Close search') : t('Search')}
              disabled={disabled}
              onClick={() => {
                // Reveal before focus, still in the same tap so iOS opens the keyboard.
                if (!findOpen) {
                  flushSync(onFind)
                  inputRef.current?.focus({ preventScroll: true })
                } else {
                  inputRef.current?.blur()
                  onFind()
                }
              }}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle
                  className="vdb-find-glass"
                  cx="10.8"
                  cy="10.8"
                  r="6.3"
                />
                <path className="vdb-find-glass" d="m15.6 15.6 4.4 4.4" />
                <path className="vdb-find-x" d="M7 7l10 10M17 7 7 17" />
              </svg>
            </button>
          ) : null}
          <button
            type="button"
            className="vdb-round vdb-bell"
            aria-label={
              count
                ? t('{label}, {count} new', { label: bellLabel, count: badge })
                : bellLabel
            }
            title={bellLabel}
            disabled={disabled}
            onClick={onBell}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.5H5z" />
              <path d="M10 20.2a2.2 2.2 0 0 0 4 0" />
            </svg>
            {count ? (
              <span key={badge} className="vdb-badge" aria-hidden="true">
                {badge}
              </span>
            ) : null}
          </button>
          {onThemeChange ? (
            <button
              type="button"
              className="vdb-round vdb-theme"
              data-dark={dark || undefined}
              aria-label={
                dark ? t('Switch to light theme') : t('Switch to dark theme')
              }
              title={dark ? t('Light theme') : t('Dark theme')}
              disabled={disabled}
              onClick={() => onThemeChange(!dark)}
            >
              {/* Moon in the light theme, sun in the dark one; they turn into each other. */}
              <svg className="vdb-moon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M19.2 14.6A7.6 7.6 0 0 1 9.4 4.8a7.6 7.6 0 1 0 9.8 9.8Z" />
              </svg>
              <svg className="vdb-sun" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="3.8" />
                <path d="M12 3v1.8M12 19.2V21M3 12h1.8M19.2 12H21M5.6 5.6l1.3 1.3M17.1 17.1l1.3 1.3M5.6 18.4l1.3-1.3M17.1 6.9l1.3-1.3" />
              </svg>
            </button>
          ) : null}
          {onProfile ? (
            <button
              type="button"
              className="vdb-avatar"
              aria-label={profileLabel}
              title={profileLabel}
              aria-haspopup="menu"
              aria-expanded={profileOpen}
              disabled={disabled}
              onClick={onProfile}
            >
              {avatarSrc ? (
                // A profile photo from the sign-in provider.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  className="vdb-photo"
                  src={avatarSrc}
                  alt=""
                  referrerPolicy="no-referrer"
                />
              ) : avatarLetter ? (
                <span className="vdb-letter" aria-hidden="true">
                  {avatarLetter.slice(0, 2)}
                </span>
              ) : (
                // Signed out: a quiet person icon.
                <svg
                  className="vdb-person"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="8.4" r="3.9" />
                  <path d="M4.6 20.2c.9-3.7 3.9-5.9 7.4-5.9s6.5 2.2 7.4 5.9" />
                </svg>
              )}
            </button>
          ) : null}
        </div>
      </header>
    </div>
  )
}
