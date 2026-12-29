import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { keepScreensDuringUpdate, MissingScreen, reloadOnce, screenFrom } from '../src/update'

let registration: EventTarget & { installing?: object | null }
const load = vi.fn(async () => {})
const reload = vi.fn()

beforeEach(() => {
  registration = new EventTarget()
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
  keepScreensDuringUpdate(load)
  await Promise.resolve()
  expect(load).not.toHaveBeenCalled()
  registration.dispatchEvent(new Event('updatefound'))
  expect(load.mock.calls).toEqual([['/a/History.js'], ['/a/Insights.js']])
})

test('an update that started before the app was ready is noticed too', async () => {
  registration.installing = {}
  keepScreensDuringUpdate(load)
  await Promise.resolve()
  expect(load.mock.calls).toEqual([['/a/History.js'], ['/a/Insights.js']])
})

test('reading a screen ahead of time may fail without starting the app again', async () => {
  keepScreensDuringUpdate(load)
  window.dispatchEvent(new Event('vite:preloadError'))
  expect(reload).not.toHaveBeenCalled()
  await expect(screenFrom(() => Promise.reject(new Error('gone')))()).rejects.toBeInstanceOf(MissingScreen)
})

test('the new version is started once, not over and over', () => {
  vi.useFakeTimers()
  reloadOnce(reload)
  vi.advanceTimersByTime(30_000) // a slow connection takes this long to fail
  reloadOnce(reload)
  expect(reload).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(31_000)
  reloadOnce(reload)
  expect(reload).toHaveBeenCalledTimes(2)
})

test('with storage blocked it does not start again at all', () => {
  const blocked = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
  reloadOnce(reload)
  expect(reload).not.toHaveBeenCalled()
  blocked.mockRestore()
})
