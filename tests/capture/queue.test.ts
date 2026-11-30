import 'fake-indexeddb/auto'
import { Blob as NodeBlob } from 'node:buffer'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ApiError, callApi } from '../../src/api/client'
import { compressImage } from '../../src/capture/image'
import { discardCapture, enqueueCapture, processQueue, retryCapture } from '../../src/capture/queue'
import { db } from '../../src/db/db'
import { saveReceipt } from '../../src/db/repo'
import type { Capture, ParsedDraft } from '../../src/domain/types'
import { completeDraft } from '../../src/domain/validate'
import { saveSettings } from '../../src/settings'

vi.mock('../../src/api/client', async (importOriginal) => ({ ...(await importOriginal<object>()), callApi: vi.fn() }))
vi.mock('../../src/capture/image', async (importOriginal) => ({ ...(await importOriginal<object>()), compressImage: vi.fn() }))

const api = vi.mocked(callApi)
const nodeBlob = (text: string, type: string) => new NodeBlob([text], { type }) as unknown as Blob
const draft: ParsedDraft = { store: 'Mazi', date: '2026-11-29', currency: 'IQD', payment_method: null, receipt_total: 3000, warnings: [],
  items: [{ item: 'Tomato', original_text: null, quantity: 2, unit: 'kg', unit_price: 1500, line_total: 3000, category: 'Groceries' }] }

async function addCapture(over: Partial<Capture> = {}): Promise<Capture> {
  const c: Capture = { id: crypto.randomUUID(), kind: 'photo', blob: nodeBlob('jpeg bytes', 'image/jpeg'), mime: 'image/jpeg',
    created_at: new Date().toISOString(), status: 'queued', draft: null, error: null, ...over }
  await db.captures.add(c)
  return c
}
const online = (value: boolean) => Object.defineProperty(navigator, 'onLine', { value, configurable: true })

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  saveSettings({ apiUrl: 'https://x/exec', token: 't' })
  api.mockReset()
  vi.mocked(compressImage).mockReset()
  online(true)
})
afterEach(() => {
  vi.useRealTimers()
})

test('processQueue stores the draft when parse succeeds', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 10, 30, 9, 0))
  await saveReceipt(completeDraft({ ...draft, store: 'Corner Shop' }, { today: '2026-11-30', currency: 'IQD', payment_method: 'cash' }),
    { source: 'manual', fx_rate: 1 })
  const c = await addCapture()
  api.mockResolvedValueOnce({ draft })
  await processQueue()
  expect(await db.captures.get(c.id)).toMatchObject({ status: 'ready', draft, error: null })
  expect(api).toHaveBeenCalledWith('parse', {
    kind: 'photo', mime: 'image/jpeg', base64: Buffer.from('jpeg bytes').toString('base64'),
    context: { today: '2026-11-30', default_currency: 'IQD', known_items: ['Tomato'], known_stores: ['Corner Shop'] },
  }, { timeoutMs: 90000 })
})

test('processQueue keeps a failed capture', async () => {
  const limited = await addCapture()
  api.mockRejectedValueOnce(new ApiError('RATE_LIMIT', 'slow down'))
  await processQueue()
  const failed = (await db.captures.get(limited.id))!
  expect(failed).toMatchObject({ status: 'failed', error: 'AI limit reached. Try again in a minute.' })
  expect(await (failed.blob as Blob).text()).toBe('jpeg bytes')

  await db.captures.clear()
  const offline = await addCapture()
  api.mockRejectedValueOnce(new ApiError('NETWORK', 'No connection.'))
  await processQueue()
  expect(await db.captures.get(offline.id)).toMatchObject({ status: 'queued', error: null })
})

test('each failure gets its own message', async () => {
  const cases: Array<[ApiError, string]> = [
    [new ApiError('AI_FAILED', 'x'), "Couldn't read this. Retry or enter it manually."],
    [new ApiError('AUTH', 'x'), 'Check Settings: Apps Script URL and token.'],
    [new ApiError('NOT_CONFIGURED', 'x'), 'Check Settings: Apps Script URL and token.'],
    [new ApiError('SERVER', 'Run setup() in the Apps Script editor first.'), 'Run setup() in the Apps Script editor first.'],
  ]
  for (const [error, message] of cases) {
    await db.captures.clear()
    const c = await addCapture()
    api.mockRejectedValueOnce(error)
    await processQueue()
    expect(await db.captures.get(c.id)).toMatchObject({ status: 'failed', error: message })
  }
})

test('a read that fails on its own moves on to the next capture; offline stops the run', async () => {
  const first = await addCapture({ created_at: '2026-11-30T10:00:00.000Z' })
  const second = await addCapture({ created_at: '2026-11-30T10:01:00.000Z' })
  const third = await addCapture({ created_at: '2026-11-30T10:02:00.000Z' })
  api.mockRejectedValueOnce(new ApiError('AI_FAILED', 'x'))
     .mockResolvedValueOnce({ draft })
     .mockRejectedValueOnce(new ApiError('NETWORK', 'x'))
  await processQueue()
  expect((await db.captures.get(first.id))!.status).toBe('failed')
  expect((await db.captures.get(second.id))!.status).toBe('ready')
  expect((await db.captures.get(third.id))!.status).toBe('queued')
})

test('a capture discarded while it is being read stays discarded', async () => {
  const c = await addCapture()
  api.mockImplementationOnce(async () => {
    await discardCapture(c.id)
    return { draft }
  })
  await processQueue()
  expect(await db.captures.get(c.id)).toBeUndefined()
})

test('captures left "parsing" by a closed app are read again', async () => {
  const c = await addCapture({ status: 'parsing' })
  api.mockResolvedValueOnce({ draft })
  await processQueue()
  expect((await db.captures.get(c.id))!.status).toBe('ready')
})

test('processQueue waits while offline', async () => {
  const c = await addCapture()
  online(false)
  await processQueue()
  expect(api).not.toHaveBeenCalled()
  expect((await db.captures.get(c.id))!.status).toBe('queued')
})

test('retryCapture queues a failed capture again and reads it', async () => {
  const c = await addCapture({ status: 'failed', error: 'AI limit reached. Try again in a minute.' })
  api.mockResolvedValueOnce({ draft })
  await retryCapture(c.id)
  expect(await db.captures.get(c.id)).toMatchObject({ status: 'ready', error: null, draft })
})

test('discardCapture removes the capture', async () => {
  const c = await addCapture({ status: 'failed', error: 'x' })
  await discardCapture(c.id)
  expect(await db.captures.count()).toBe(0)
})

test('enqueueCapture rejects PDFs over 10 MB', async () => {
  await expect(enqueueCapture('file', new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: 'application/pdf' })))
    .rejects.toThrow('PDF is larger than 10 MB')
  expect(await db.captures.count()).toBe(0)
})

test('enqueueCapture compresses images, keeps PDFs and voice as they are, then reads them', async () => {
  vi.mocked(compressImage).mockResolvedValue(nodeBlob('small jpeg', 'image/jpeg'))
  api.mockResolvedValue({ draft })
  const photo = await enqueueCapture('photo', nodeBlob('huge png', 'image/png'))
  const pdf = await enqueueCapture('file', nodeBlob('%PDF', 'application/pdf'))
  const voice = await enqueueCapture('voice', nodeBlob('RIFF', 'audio/wav'))
  expect([photo.mime, pdf.mime, voice.mime]).toEqual(['image/jpeg', 'application/pdf', 'audio/wav'])
  expect(photo.status).toBe('queued')
  expect(compressImage).toHaveBeenCalledTimes(1)
  await vi.waitFor(async () => expect((await db.captures.toArray()).map((c) => c.status)).toEqual(['ready', 'ready', 'ready']))
  expect(await ((await db.captures.get(photo.id))!.blob as Blob).text()).toBe('small jpeg')
})

test('enqueueCapture refuses files that are neither images nor PDFs', async () => {
  await expect(enqueueCapture('file', nodeBlob('zip', 'application/zip'))).rejects.toThrow('Pick an image or a PDF')
})
