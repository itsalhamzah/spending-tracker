import { useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

const GIVE_UP_MS = 3000

/** Scrolls to `y`, waiting for the page to be tall enough. A touch or the wheel ends the wait. Returns a function that ends it. */
function scrollWhenReady(y: number): () => void {
  const arrive = () => {
    window.scrollTo(0, y)
    return Math.abs(window.scrollY - y) < 2
  }
  if (arrive() || typeof ResizeObserver === 'undefined') return () => {}
  const watcher = new ResizeObserver(() => { if (arrive()) stop() })
  const timer = setTimeout(() => stop(), GIVE_UP_MS)
  const stop = () => {
    watcher.disconnect()
    clearTimeout(timer)
    window.removeEventListener('touchstart', stop)
    window.removeEventListener('wheel', stop)
  }
  watcher.observe(document.body)
  window.addEventListener('touchstart', stop, { passive: true })
  window.addEventListener('wheel', stop, { passive: true })
  return stop
}

/**
 * Every screen opens at its top, and going back to one returns to the place he left. The browser can do neither here: it
 * keeps the scroll of the screen before, and on the way back the rows come from the database only after it has given up.
 */
export function ScrollKeeper() {
  const { key, pathname, search } = useLocation()
  const type = useNavigationType()
  const places = useRef(new Map<string, number>())
  const before = useRef<{ pathname: string; search: string } | null>(null)

  useEffect(() => { window.history.scrollRestoration = 'manual' }, [])

  useLayoutEffect(() => {
    const from = before.current
    before.current = { pathname, search }
    const place = `${key} ${pathname}`
    const remember = () => { places.current.set(place, window.scrollY) }
    const saved = type === 'POP' ? places.current.get(place) : undefined
    // A filter or a month changes the address but not the screen, so the page stays where it is.
    const sameScreen = type === 'REPLACE' && from?.pathname === pathname && from.search !== search
    let stop = () => {}
    if (sameScreen) remember()
    else if (saved) stop = scrollWhenReady(saved)
    else if (from) window.scrollTo(0, 0)
    window.addEventListener('scroll', remember, { passive: true })
    return () => {
      window.removeEventListener('scroll', remember)
      stop()
    }
  }, [key, pathname, search, type])
  return null
}
