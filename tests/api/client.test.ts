import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ApiError, callApi } from '../../src/api/client'
import { loadSettings, saveSettings } from '../../src/settings'

const reply = (body: unknown, raw = false) => ({ ok: true, status: 200, text: async () => (raw ? String(body) : JSON.stringify(body)) })
let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  localStorage.clear()
  saveSettings({ apiUrl: 'https://script.google.com/macros/s/abc/exec', token: 'secret' })
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const call = (body: unknown) => {
  fetchMock.mockResolvedValueOnce(reply(body))
  return callApi('ping')
}

test('callApi posts text/plain with token and action', async () => {
  fetchMock.mockResolvedValueOnce(reply({ ok: true, data: { sheetId: 's1' } }))
  await expect(callApi('ping', { b: 2 })).resolves.toEqual({ sheetId: 's1' })
  const [url, init] = fetchMock.mock.calls[0]
  expect(url).toBe('https://script.google.com/macros/s/abc/exec')
  expect(init).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow' })
  expect(init.signal).toBeInstanceOf(AbortSignal)
  expect(JSON.parse(init.body)).toEqual({ token: 'secret', action: 'ping', data: { b: 2 } })
})

test('callApi maps errors', async () => {
  await expect(call({ ok: false, code: 'AUTH', message: 'x' })).rejects.toMatchObject({ code: 'AUTH' })
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  await expect(callApi('ping')).rejects.toMatchObject({ code: 'NETWORK' })
  fetchMock.mockResolvedValueOnce(reply('<!doctype html><title>Sign in</title>', true))
  await expect(callApi('ping')).rejects.toMatchObject({
    code: 'SERVER', message: 'Unexpected response. Check the web app deployment is set to "Anyone".' })
  saveSettings({ apiUrl: '', token: '' })
  await expect(callApi('ping')).rejects.toMatchObject({ code: 'NOT_CONFIGURED' })
  expect(fetchMock).toHaveBeenCalledTimes(3) // the NOT_CONFIGURED call never reaches fetch
})

test('callApi keeps known server codes, turns unknown ones into SERVER, and throws ApiError', async () => {
  await expect(call({ ok: false, code: 'RATE_LIMIT', message: 'slow down' })).rejects.toMatchObject({ code: 'RATE_LIMIT', message: 'slow down' })
  await expect(call({ ok: false, code: 'WEIRD', message: 'odd' })).rejects.toMatchObject({ code: 'SERVER', message: 'odd' })
  await expect(call({ unexpected: true })).rejects.toBeInstanceOf(ApiError)
})

test('callApi gives up after the timeout with NETWORK', async () => {
  fetchMock.mockImplementationOnce((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
    init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
  }))
  await expect(callApi('parse', {}, { timeoutMs: 20 })).rejects.toMatchObject({ code: 'NETWORK', message: expect.stringContaining('timed out') })
})

test('settings have defaults, merge patches and survive bad storage', () => {
  localStorage.clear()
  expect(loadSettings()).toEqual({ apiUrl: '', token: '', usdToIqd: null, defaultCurrency: 'IQD', defaultPayment: 'cash',
    lastSyncAt: null, sheetUrl: null, sheetId: null, skippedRows: 0, sheetTrouble: null, countedOn: null, countLater: null, hideAmounts: false, scriptOutdated: false, paymentDetails: null, ownCategories: null, tripsAndPaydays: null })
  saveSettings({ usdToIqd: 1310 })
  expect(saveSettings({ defaultPayment: 'fib' })).toMatchObject({ usdToIqd: 1310, defaultPayment: 'fib' })
  expect(JSON.parse(localStorage.getItem('spending.settings')!)).toMatchObject({ usdToIqd: 1310, defaultPayment: 'fib' })
  localStorage.setItem('spending.settings', '{not json')
  expect(loadSettings().defaultCurrency).toBe('IQD')
})

test('settings stay the same object until something in them changes, also when storage changes behind them', () => {
  localStorage.clear()
  saveSettings({ usdToIqd: 1310 })
  const first = loadSettings()
  expect(loadSettings()).toBe(first)
  saveSettings({ usdToIqd: 1310 })
  expect(loadSettings()).toBe(first)
  expect(saveSettings({ usdToIqd: 1400 }).usdToIqd).toBe(1400)
  expect(first.usdToIqd).toBe(1310)
  localStorage.setItem('spending.settings', JSON.stringify({ usdToIqd: 1500 })) // another tab
  expect(loadSettings().usdToIqd).toBe(1500)
  localStorage.clear()
  expect(loadSettings().usdToIqd).toBeNull()
})
