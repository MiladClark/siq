'use client'

/**
 * Soft edges on everything that scrolls: where more content continues past an edge (below a list, beside a
 * shelf), that edge fades out instead of cutting cards and rows in half. The fade is a mask, so it fades into
 * whatever is behind it (every theme, light or dark), and it only appears on the sides that really have more:
 * a list scrolled to the top has no top fade, a shelf at its start has none on the start side.
 *
 * Works in both directions of reading (in right-to-left, a shelf starts on the right).
 */

import { useCallback, type RefObject } from 'react'

const SIZE_Y = 36 // px of fade at a top / bottom edge
const SIZE_X = 56 // px of fade at a shelf's side

function update(el: HTMLElement, axis: 'x' | 'y') {
  if (axis === 'y') {
    const max = el.scrollHeight - el.clientHeight
    const top = Math.max(0, Math.min(SIZE_Y, el.scrollTop))
    const bottom =
      max <= 1 ? 0 : Math.max(0, Math.min(SIZE_Y, max - el.scrollTop))
    el.style.setProperty('--fade-a', `${top}px`)
    el.style.setProperty('--fade-b', `${bottom}px`)
    return
  }
  const max = el.scrollWidth - el.clientWidth
  // Content hidden off the left edge: in right-to-left Chrome scrollLeft runs from 0 (start, right) to -max.
  const rtl = getComputedStyle(el).direction === 'rtl'
  const hiddenLeft = max <= 1 ? 0 : rtl ? max + el.scrollLeft : el.scrollLeft
  const hiddenRight = max <= 1 ? 0 : max - hiddenLeft
  el.style.setProperty(
    '--fade-a',
    `${Math.max(0, Math.min(SIZE_X, hiddenLeft))}px`,
  )
  el.style.setProperty(
    '--fade-b',
    `${Math.max(0, Math.min(SIZE_X, hiddenRight))}px`,
  )
}

/** Callback refs run after hydration, including for shelves streamed in later. */
function attach(el: HTMLElement, axis: 'x' | 'y') {
  el.dataset.fade = axis
  const refresh = () => update(el, axis)
  const resize = new ResizeObserver(refresh)
  resize.observe(el)
  let child = el.firstElementChild
  if (child) resize.observe(child)
  const changes = new MutationObserver(() => {
    if (child !== el.firstElementChild) {
      if (child) resize.unobserve(child)
      child = el.firstElementChild
      if (child) resize.observe(child)
    }
    refresh()
  })
  changes.observe(el, { childList: true, subtree: true })
  el.addEventListener('scroll', refresh, { passive: true })
  refresh()
  return () => {
    changes.disconnect()
    resize.disconnect()
    el.removeEventListener('scroll', refresh)
  }
}

export function fadeVertical(el: HTMLElement | null) {
  if (el) return attach(el, 'y')
}

export function useFadeRef<T extends HTMLElement>(
  ref: RefObject<T | null>,
  axis: 'x' | 'y' = 'y',
) {
  return useCallback(
    (node: T | null) => {
      ref.current = node
      if (!node) return
      const release = attach(node, axis)
      return () => {
        release()
        ref.current = null
      }
    },
    [ref, axis],
  )
}
