'use client'

import { useState, type ReactNode } from 'react'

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
  const [failed, setFailed] = useState<string | null>(null)
  const show = src && failed !== src
  return (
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
}
