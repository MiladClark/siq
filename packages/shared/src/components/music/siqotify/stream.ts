/** One active stream owns its listeners, reconnect timer and seek position.
 * No background polling and no extra requests while buffered audio still plays.
 */
type StreamCallbacks = {
  position: number
  loading: (on: boolean) => void
  reconnecting: (on: boolean) => void
  unavailable: (position: number) => void
  blocked: () => void
}

const stallMs = 15000
const retryMs = [1000, 3000, 8000]

export function connectStream(
  el: HTMLAudioElement,
  src: string,
  cb: StreamCallbacks,
) {
  let live = true
  let attempt = 0
  let retries = 0
  let pending = false
  let position = cb.position
  let timer: ReturnType<typeof setTimeout> | undefined
  const clear = () => {
    clearTimeout(timer)
    timer = undefined
  }

  function remember() {
    if (el.getAttribute('src') === src && el.currentTime > 0 && !el.ended)
      position = el.currentTime
  }

  function restore() {
    if (
      position > 0 &&
      (!Number.isFinite(el.duration) || position < el.duration)
    ) {
      try {
        el.currentTime = position
      } catch {
        // A server may only offer a non-seekable stream.
      }
    }
  }

  function fail() {
    clear()
    pending = false
    cb.reconnecting(false)
    cb.unavailable(position)
  }

  function retry() {
    if (!live) return
    clear()
    remember()
    pending = true
    cb.loading(true)
    cb.reconnecting(true)
    if (!navigator.onLine) return
    if (retries >= retryMs.length) return fail()
    timer = setTimeout(reload, retryMs[retries++])
  }

  function wait() {
    if (!live || el.ended || pending || el.readyState >= 3) return
    cb.loading(true)
    if (!navigator.onLine) {
      retry()
    } else if (timer === undefined) {
      timer = setTimeout(() => {
        timer = undefined
        if (el.readyState < 3 && !el.ended) retry()
      }, stallMs)
    }
  }

  function onError() {
    if (!live || !el.error || el.getAttribute('src') !== src) return
    // Network loss can look like an unsupported format while opening an MP3.
    if (!navigator.onLine || el.error.code === 2) retry()
    else fail()
  }

  function onPlaying() {
    if (el.paused || el.getAttribute('src') !== src) return
    clear()
    pending = false
    cb.reconnecting(false)
    cb.loading(false)
  }

  function progress() {
    if (el.paused || el.seeking || el.readyState < 3) return
    if (el.currentTime - position > 3) retries = 0
  }

  function reload() {
    clear()
    if (!live || !pending || !navigator.onLine) return
    pending = false
    play(true)
  }

  function play(reset: boolean) {
    clear()
    const ticket = ++attempt
    if (reset) {
      if (!navigator.onLine) {
        if (el.getAttribute('src') !== src) {
          el.removeAttribute('src')
          el.load()
        }
        return retry()
      }
      el.src = src
      wait()
    }
    el.play().catch((error: DOMException) => {
      // A media error also fires the error event above. Ignore stale play promises.
      if (
        !live ||
        ticket !== attempt ||
        el.error ||
        error.name === 'AbortError'
      )
        return
      clear()
      cb.blocked()
    })
  }

  function online() {
    if (pending || el.error) {
      pending = true
      reload()
    } else if (!el.paused && el.readyState < 3) {
      wait()
    }
  }
  function visible() {
    if (document.visibilityState === 'visible' && pending && !timer) online()
  }

  el.addEventListener('error', onError)
  el.addEventListener('loadedmetadata', restore)
  el.addEventListener('waiting', wait)
  el.addEventListener('stalled', wait)
  el.addEventListener('playing', onPlaying)
  el.addEventListener('timeupdate', progress)
  window.addEventListener('online', online)
  document.addEventListener('visibilitychange', visible)
  play(el.getAttribute('src') !== src || !!el.error)

  return () => {
    live = false
    clear()
    el.removeEventListener('error', onError)
    el.removeEventListener('loadedmetadata', restore)
    el.removeEventListener('waiting', wait)
    el.removeEventListener('stalled', wait)
    el.removeEventListener('playing', onPlaying)
    el.removeEventListener('timeupdate', progress)
    window.removeEventListener('online', online)
    document.removeEventListener('visibilitychange', visible)
  }
}
