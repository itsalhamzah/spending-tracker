import { type MouseEvent, useLayoutEffect, useMemo, useRef } from 'react'
import { useHref, useLocation, useNavigate } from 'react-router-dom'

export interface ReceiptLink {
  hrefTo: (id: string) => string
  open: (e: MouseEvent, id: string) => void
}

/**
 * What the rows of a list need to be links to their receipts. A <Link> in each row would do the same, but every one of them
 * follows the address and searches the whole page when it changes, which a letter typed into History's search does, and
 * History has thousands of rows. This stays the same object while the address changes, so the rows can stay as they are.
 */
export function useReceiptLink(): ReceiptLink {
  const review = useHref('/review')
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  // `from` is where Back, Cancel and Save on the receipt return to.
  const now = useRef({ navigate, from: '' })
  useLayoutEffect(() => { now.current = { navigate, from: pathname + search } }, [navigate, pathname, search])
  return useMemo(() => ({
    hrefTo: (id) => `${review}?receipt=${id}`,
    open(e, id) {
      if (e.button !== 0 || e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) return // a new tab, and the like
      e.preventDefault()
      now.current.navigate(`/review?receipt=${id}`, { state: { from: now.current.from } })
    },
  }), [review])
}
