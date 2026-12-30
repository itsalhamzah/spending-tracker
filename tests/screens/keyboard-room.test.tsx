import 'fake-indexeddb/auto'
import { act, fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { clearEntry } from '../../src/screens/components/entry-draft'
import { keyboardRoom, scrollToEnd } from '../../src/screens/components/keyboard-room'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

const phone = { bottom: 852, top: 0, height: 852, scale: 1 }

test('the keyboard is what is missing at the bottom, wherever the part in sight has moved', () => {
  expect(keyboardRoom({ ...phone, height: 516 })).toEqual({ covered: 336, visible: 516 })
  expect(keyboardRoom({ ...phone, height: 516, top: 100 })).toEqual({ covered: 236, visible: 516 })
  expect(keyboardRoom({ ...phone, bottom: 393, height: 180 })).toEqual({ covered: 213, visible: 180 }) // on its side
})

test.each([
  ['no keyboard', {}],
  ['the bar over a keyboard of its own', { height: 797 }],
  ['moved all the way down', { height: 516, top: 336 }],
  ['zoomed in', { height: 426, scale: 2 }],
  ['almost nothing in sight', { height: 60 }],
  ['a height that is missing', { height: undefined as unknown as number }],
  ['a height that is no number', { height: NaN }],
  ['a place that is no number', { height: 516, top: NaN }],
])('%s changes nothing', (_what, sizes) => {
  expect(keyboardRoom({ ...phone, ...sizes })).toBeNull()
})

test('the page scrolls just far enough, and never the line being typed out of sight', () => {
  expect(scrollToEnd({ end: 500, edge: 516, line: 260, top: 67 })).toBe(0) // it fits
  expect(scrollToEnd({ end: 564, edge: 516, line: 260, top: 67 })).toBe(48)
  expect(scrollToEnd({ end: 900, edge: 516, line: 260, top: 67 })).toBe(193)
  expect(scrollToEnd({ end: 900, edge: 516, line: 40, top: 67 })).toBe(0) // not back up either
})

/** A visualViewport that a test can put a keyboard into: jsdom has none. */
class Viewport extends EventTarget {
  height = 768
  offsetTop = 0
  scale = 1
  show(height: number) { this.height = height; act(() => { this.dispatchEvent(new Event('resize')) }) }
}
let viewport: Viewport
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  act(() => clearEntry())
  viewport = new Viewport()
  vi.stubGlobal('visualViewport', viewport)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ bottom: 768, top: 0 } as DOMRect)
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

const page = document.documentElement
const box = () => screen.findByLabelText('What did you buy?')
const aMoment = () => act(() => new Promise((ok) => setTimeout(ok, 350)))

test('only the entry box makes room for the keyboard, and gives it back', async () => {
  renderAt('/')
  viewport.show(430) // for another field
  expect(page).not.toHaveClass('keyboard-up')
  await userEvent.type(await box(), 'taxi 5000')
  viewport.show(430)
  expect(page).toHaveClass('keyboard-up')
  expect(page.style.getPropertyValue('--keyboard')).toBe('338px')
  viewport.show(768)
  expect(page).not.toHaveClass('keyboard-up')
  expect(page.style.getPropertyValue('--keyboard')).toBe('')

  // On to the sheet's own box, and closed from there.
  viewport.show(430)
  await userEvent.click(await screen.findByRole('button', { name: 'Add spending' }))
  await aMoment()
  expect(page).toHaveClass('keyboard-up')
  await userEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(page).not.toHaveClass('keyboard-up')
})

test('a tap on Add keeps the keyboard until it is saved, and then lets it go', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'taxi 5000')
  viewport.show(430)
  const add = screen.getByRole('button', { name: 'Add' })
  expect(fireEvent.mouseDown(add)).toBe(false) // or the browser takes the focus from the box before the tap counts
  expect(await box()).toHaveFocus()
  await userEvent.click(add)
  await screen.findByText('Saved')
  expect(await box()).not.toHaveFocus()
  await aMoment()
  expect(page).not.toHaveClass('keyboard-up')
})

test('a tap on anything else moves nothing until the tap is over', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'taxi 5000')
  viewport.show(430)
  fireEvent.blur(await box())
  act(() => (document.activeElement as HTMLElement).blur())
  expect(page).toHaveClass('keyboard-up')
  await aMoment()
  expect(page).not.toHaveClass('keyboard-up')
})

test('without visualViewport the box works as before', async () => {
  vi.stubGlobal('visualViewport', undefined)
  renderAt('/')
  await userEvent.type(await box(), 'taxi 5000')
  expect(page).not.toHaveClass('keyboard-up')
  await userEvent.click(screen.getByRole('button', { name: 'Add' }))
  await screen.findByText('Saved')
})

test('Received makes room too, whichever of its fields is typed in, and lets the keyboard go once it is saved', async () => {
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: 'Received' }))
  await userEvent.type(screen.getByLabelText('Amount'), '5000')
  viewport.show(430)
  expect(page).toHaveClass('keyboard-up')
  await userEvent.click(screen.getByLabelText('Note'))
  await aMoment()
  expect(page).toHaveClass('keyboard-up')
  // What it was for is a tap in between: it leaves the field in use, so nothing moves.
  await userEvent.click(screen.getByRole('button', { name: 'Gift' }))
  expect(screen.getByLabelText('Note')).toHaveFocus()
  await userEvent.click(screen.getByRole('button', { name: 'Add' }))
  await screen.findByText('Saved')
  expect(screen.getByLabelText('Note')).not.toHaveFocus()
  await aMoment()
  expect(page).not.toHaveClass('keyboard-up')
})
