import 'fake-indexeddb/auto'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { recordVoice } from '../../src/capture/audio'
import { discardCapture, enqueueCapture, retryCapture } from '../../src/capture/queue'
import { db } from '../../src/db/db'
import { saveReceipt } from '../../src/db/repo'
import { completeDraft } from '../../src/domain/validate'
import { renderAt, sampleDraft, seedCapture } from './helpers'

vi.mock('../../src/capture/queue', () => ({
  enqueueCapture: vi.fn(async () => ({})),
  processQueue: vi.fn(async () => {}),
  retryCapture: vi.fn(async () => {}),
  discardCapture: vi.fn(async () => {}),
}))
vi.mock('../../src/capture/audio', () => ({ recordVoice: vi.fn() }))

const online = (value: boolean) => Object.defineProperty(navigator, 'onLine', { value, configurable: true })

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.clearAllMocks()
  online(true)
})

test('Add screen lists failed captures with Retry', async () => {
  await seedCapture({ status: 'failed', draft: null, error: 'AI limit reached. Try again in a minute.' })
  renderAt('/add')
  expect(await screen.findByText('AI limit reached. Try again in a minute.')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(retryCapture).toHaveBeenCalledWith('c1')
  await userEvent.click(screen.getByRole('button', { name: 'Discard' }))
  expect(discardCapture).toHaveBeenCalledWith('c1')
  expect(screen.getByRole('link', { name: 'Enter manually' })).toHaveAttribute('href', '/review?capture=c1')
})

test('Add screen shows ready and waiting captures and how many entries wait to sync', async () => {
  await seedCapture({ id: 'ready1', draft: sampleDraft({ store: 'Mazi' }) })
  await seedCapture({ id: 'wait1', status: 'queued', draft: null, kind: 'voice', mime: 'audio/wav' })
  await saveReceipt(completeDraft(sampleDraft(), { today: '2026-11-30', currency: 'IQD', payment_method: 'cash' }), { source: 'manual', fx_rate: 1 })
  renderAt('/add')
  const ready = await screen.findByRole('link', { name: /Mazi/ })
  expect(ready).toHaveAttribute('href', '/review?capture=ready1')
  expect(screen.getByRole('heading', { name: 'Ready to review' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Waiting' })).toBeInTheDocument()
  expect(screen.getByText(/Voice note/)).toBeInTheDocument()
  expect(screen.getByText('1 waiting to sync')).toBeInTheDocument()
})

test('the four ways to add', async () => {
  renderAt('/add')
  const scan = await screen.findByLabelText('Scan receipt')
  expect(scan).toHaveAttribute('accept', 'image/*')
  expect(scan).toHaveAttribute('capture', 'environment')
  expect(screen.getByLabelText('Upload')).toHaveAttribute('accept', 'image/*,application/pdf')
  expect(screen.getByRole('button', { name: 'Voice' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Type it' })).toHaveAttribute('href', '/review')
})

test('picking a file queues it; a refused file shows why', async () => {
  renderAt('/add')
  const pdf = new File(['%PDF'], 'receipt.pdf', { type: 'application/pdf' })
  await userEvent.upload(await screen.findByLabelText('Upload'), pdf)
  expect(enqueueCapture).toHaveBeenCalledWith('file', pdf)

  vi.mocked(enqueueCapture).mockRejectedValueOnce(new Error('PDF is larger than 10 MB'))
  await userEvent.upload(screen.getByLabelText('Upload'), pdf)
  expect(await screen.findByRole('alert')).toHaveTextContent('PDF is larger than 10 MB')

  const photo = new File(['jpeg'], 'photo.jpg', { type: 'image/jpeg' })
  await userEvent.upload(screen.getByLabelText('Scan receipt'), photo)
  expect(enqueueCapture).toHaveBeenLastCalledWith('photo', photo)
})

test('voice: tap to start, tap to stop, and the recording is queued', async () => {
  const wav = new Blob(['RIFF'], { type: 'audio/wav' })
  vi.mocked(recordVoice).mockResolvedValueOnce({ stop: vi.fn(async () => wav), cancel: vi.fn() })
  renderAt('/add')
  await userEvent.click(await screen.findByRole('button', { name: 'Voice' }))
  const stop = await screen.findByRole('button', { name: /Stop recording/ })
  await userEvent.click(stop)
  await waitFor(() => expect(enqueueCapture).toHaveBeenCalledWith('voice', wav))
  expect(screen.getByRole('button', { name: 'Voice' })).toBeInTheDocument()
})

test('voice: a blocked microphone is explained', async () => {
  vi.mocked(recordVoice).mockRejectedValueOnce(Object.assign(new Error('denied'), { name: 'NotAllowedError' }))
  renderAt('/add')
  await userEvent.click(await screen.findByRole('button', { name: 'Voice' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Microphone access is blocked')
})

test('an Offline badge shows when there is no connection', async () => {
  online(false)
  renderAt('/add')
  expect(await screen.findByText('Offline')).toBeInTheDocument()
})
