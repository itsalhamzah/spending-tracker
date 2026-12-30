import { type RefObject, useEffect } from 'react'

/*
 * An iPhone lays its keyboard over the page without telling the page: what is at the bottom, like Add, is then behind it.
 * Only `visualViewport` says how much is still in sight. While the entry box is typed in, this passes that on to index.css
 * (`keyboard-up`), which keeps the buttons right above the keyboard. Where it can't be measured, nothing changes.
 */

export interface Sizes {
  /** Where the bottom edge of the page is, and the top of what is in sight, both on the page's own scale. */
  bottom: number
  top: number
  /** How much is in sight. */
  height: number
  /** Zoomed in, less is in sight too, but that is no keyboard. */
  scale: number
}
export interface Room { covered: number; visible: number }

const SMALLEST_KEYBOARD = 120 // less is the bar over a keyboard of its own, or a browser's toolbar
const LEAST_IN_SIGHT = 140 // an iPhone on its side leaves a little more

/** How much of the bottom the keyboard covers. Null without a keyboard, and for numbers that can't be right. */
export function keyboardRoom({ bottom, top, height, scale }: Sizes): Room | null {
  const covered = Math.round(bottom - top - height)
  if (!(Math.abs(scale - 1) < 0.01) || !(height >= LEAST_IN_SIGHT) || !(covered >= SMALLEST_KEYBOARD)) return null
  return { covered, visible: Math.round(height) }
}

/**
 * How far to scroll so that the `end` of the box, with its buttons after the last row, comes up to the `edge` of the keyboard.
 * Never so far that the `line` being typed goes above the `top`: then the buttons stay at the edge, over the rows.
 */
export const scrollToEnd = ({ end, edge, line, top }: { end: number; edge: number; line: number; top: number }): number =>
  Math.max(0, Math.round(Math.min(end - edge, line - top)))

const GAP = 8 // below the buttons, as in index.css
const LAST_LINES = 80 // the line being typed, and some of what is above it
const CLOSING_MS = 300

/** Home and the add sheet both have an entry box: the one that was typed in last. */
let inUse: HTMLTextAreaElement | null = null

/** Keeps the end of the box that `field` is in above the keyboard, for as long as `field` is typed in. */
export function useKeyboardRoom(field: RefObject<HTMLTextAreaElement | null>) {
  useEffect(() => {
    const viewport = window.visualViewport
    const text = field.current, box = text?.parentElement
    if (!viewport || !text || !box || typeof ResizeObserver === 'undefined') return
    const page = document.documentElement
    // As high as the clock, at the very bottom: it measures both edges the way the browser itself sees them.
    const edge = document.createElement('div')
    edge.style.cssText = 'position:fixed;bottom:0;left:0;width:0;height:env(safe-area-inset-top);visibility:hidden;pointer-events:none'
    let room: Room | null = null
    let height = 0
    let closing: ReturnType<typeof setTimeout> | undefined

    function measure() {
      if (document.activeElement !== text) return stop()
      clearTimeout(closing)
      inUse = text
      if (!edge.isConnected) document.body.append(edge)
      room = keyboardRoom({ bottom: edge.getBoundingClientRect().bottom, top: viewport!.offsetTop, height: viewport!.height, scale: viewport!.scale })
      if (!room) return clear()
      page.style.setProperty('--keyboard', `${room.covered}px`)
      page.style.setProperty('--in-sight', `${room.visible}px`)
      page.classList.add('keyboard-up')
    }
    function clear() {
      page.classList.remove('keyboard-up')
      page.style.removeProperty('--keyboard')
      page.style.removeProperty('--in-sight')
    }
    function stop() {
      clearTimeout(closing)
      edge.remove()
      room = null
      if (inUse === text) clear()
    }
    // A tap on something else takes the focus first and is a tap only after that: until then nothing may move under the finger.
    const left = () => { closing = setTimeout(stop, CLOSING_MS) }
    function scroll() {
      if (!room) return
      const sheet = box!.closest('.sheet')
      const inSheet = sheet?.getBoundingClientRect()
      const { top, bottom } = text!.getBoundingClientRect()
      const atEnd = text!.value.slice(text!.selectionEnd).trim() === ''
      const by = scrollToEnd({
        end: box!.getBoundingClientRect().bottom + GAP,
        edge: inSheet?.bottom ?? viewport!.offsetTop + room.visible,
        line: atEnd ? Math.max(top, bottom - LAST_LINES) : top,
        top: GAP + (inSheet?.top ?? viewport!.offsetTop + edge.offsetHeight),
      })
      if (by > 0) (sheet ?? window).scrollBy(0, by)
    }
    const opened = () => { measure(); scroll() }
    // Only when a row, a question or a line was added: scrolling back by hand isn't undone by the next letter.
    const grown = new ResizeObserver(() => {
      const before = height
      height = box.offsetHeight
      if (height > before) scroll()
    })

    grown.observe(box)
    viewport.addEventListener('resize', opened)
    viewport.addEventListener('scroll', measure)
    text.addEventListener('focus', opened)
    text.addEventListener('blur', left)
    return () => {
      grown.disconnect()
      viewport.removeEventListener('resize', opened)
      viewport.removeEventListener('scroll', measure)
      text.removeEventListener('focus', opened)
      text.removeEventListener('blur', left)
      stop()
    }
  }, [field])
}
