'use client'

import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from 'react'

// Native lazy loading can start many screens ahead. Only the lower home shelves
// opt into a tighter threshold, leaving the first visible images in the HTML.
export const DeferCovers = createContext(false)
const waiting = new WeakMap<Element, () => void>()
let observer: IntersectionObserver | undefined

function DeferredCover({ children }: { children: ReactNode }) {
  const [visible, setVisible] = useState(false)
  const observe = useCallback((node: HTMLSpanElement | null) => {
    if (!node) return
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    observer ??= new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) waiting.get(entry.target)?.()
        }
      },
      { rootMargin: '240px' },
    )
    waiting.set(node, () => setVisible(true))
    observer.observe(node)
    return () => {
      observer?.unobserve(node)
      waiting.delete(node)
    }
  }, [])
  return visible ? children : <span className="kit-cover" ref={observe} />
}

/** Let the browser paint artwork before hydration. Only render the SVG if a link is absent or fails. */
export default function KitCover({
  src,
  priority = false,
  children,
}: {
  priority?: boolean
  src?: string | null
  children: ReactNode
}) {
  const defer = useContext(DeferCovers)
  const [failed, setFailed] = useState<string | null>(null)
  const show = src && failed !== src
  const cover = (
    <span className="kit-cover">
      {show ? (
        // Covers come from many outside hosts and the /img route; a plain img keeps them light.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={src}
          className="kit-cover-img"
          src={src}
          alt=""
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : 'auto'}
          decoding="async"
          draggable={false}
          referrerPolicy="no-referrer"
          // A cached failure can arrive before the component hydrates.
          ref={(el) => {
            if (el?.complete && !el.naturalWidth && el.currentSrc)
              setFailed(src)
          }}
          onError={() => setFailed(src)}
        />
      ) : (
        children
      )}
    </span>
  )
  return defer && !priority ? <DeferredCover>{cover}</DeferredCover> : cover
}
