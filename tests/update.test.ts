import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { keepScreensDuringUpdate } from '../src/update'

const registration = new EventTarget()
const load = vi.fn(async () => {})
const reload = vi.fn()

beforeEach(() => {
  sessionStorage.clear()
  vi.clearAllMocks()
  document.body.innerHTML = '<script type="application/json" id="screen-files">["/a/History.js","/a/Insights.js"]</script>'
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { ready: Promise.resolve(registration) } })
})
afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
  delete (navigator as { serviceWorker?: unknown }).serviceWorker
})

test('when an update starts coming in, the screens not opened yet are read first', async () => {
  keepScreensDuringUpdate({ load, reload })
  await Promise.resolve()
  expect(load).not.toHaveBeenCalled()
  registration.dispatchEvent(new Event('updatefound'))
  expect(load.mock.calls).toEqual([['/a/History.js'], ['/a/Insights.js']])
  expect(reload).not.toHaveBeenCalled()
})

test('a screen that is missing starts the new version, but not over and over', () => {
  vi.useFakeTimers()
  keepScreensDuringUpdate({ load, reload })
  window.dispatchEvent(new Event('vite:preloadError'))
  window.dispatchEvent(new Event('vite:preloadError'))
  expect(reload).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(11_000)
  window.dispatchEvent(new Event('vite:preloadError'))
  expect(reload).toHaveBeenCalledTimes(2)
})
