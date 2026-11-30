import { blobToBase64 } from '../api/base64'
import { ApiError, type ApiErrorCode, callApi } from '../api/client'
import { db } from '../db/db'
import { knownItemNames, knownStores } from '../db/repo'
import { localDate } from '../domain/dates'
import type { Capture, ParsedDraft } from '../domain/types'
import { loadSettings } from '../settings'
import { compressImage } from './image'

const MAX_PDF_BYTES = 10 * 1024 * 1024
const PARSE_TIMEOUT_MS = 90_000

const MESSAGES: Partial<Record<ApiErrorCode, string>> = {
  RATE_LIMIT: 'AI limit reached. Try again in a minute.',
  AI_FAILED: "Couldn't read this. Retry or enter it manually.",
  AUTH: 'Check Settings: Apps Script URL and token.',
  NOT_CONFIGURED: 'Check Settings: Apps Script URL and token.',
}
// After these, the next capture would fail the same way, so the run stops and the rest stay queued.
const STOP_CODES: ApiErrorCode[] = ['RATE_LIMIT', 'AUTH', 'NOT_CONFIGURED']

function failureMessage(e: unknown): string {
  if (e instanceof ApiError) return MESSAGES[e.code] ?? e.message
  return e instanceof Error ? e.message : String(e)
}

/**
 * Prepares and stores a capture with status 'queued', then starts reading it when online.
 * Photos and images are recompressed; PDFs (up to 10 MB) and voice notes are kept as they are.
 */
export async function enqueueCapture(kind: Capture['kind'], blob: Blob): Promise<Capture> {
  let stored = blob
  let mime = blob.type
  if (kind === 'voice') {
    mime ||= 'audio/wav'
  } else if (mime === 'application/pdf') {
    if (blob.size > MAX_PDF_BYTES) throw new Error('PDF is larger than 10 MB')
  } else if (mime.startsWith('image/')) {
    stored = await compressImage(blob)
    mime = 'image/jpeg'
  } else {
    throw new Error('Pick an image or a PDF.')
  }

  const capture: Capture = {
    id: crypto.randomUUID(), kind, blob: stored, mime, created_at: new Date().toISOString(),
    status: 'queued', draft: null, error: null,
  }
  await db.captures.add(capture)
  if (navigator.onLine) processQueue().catch(() => {})
  return capture
}

async function parseContext() {
  return {
    today: localDate(),
    default_currency: loadSettings().defaultCurrency,
    known_items: await knownItemNames(),
    known_stores: await knownStores(),
  }
}

async function processOnce(): Promise<void> {
  if (!navigator.onLine) return
  // Only one run exists per page, so anything still 'parsing' was left by an app that closed mid-read.
  await db.captures.where('status').equals('parsing').modify({ status: 'queued' })
  const queued = await db.captures.where('status').equals('queued').sortBy('created_at')
  if (!queued.length) return
  const context = await parseContext()

  for (const capture of queued) {
    const claimed = await db.captures.update(capture.id, { status: 'parsing', error: null })
    if (!claimed) continue // discarded meanwhile
    try {
      const base64 = await blobToBase64(capture.blob)
      const { draft } = await callApi<{ draft: ParsedDraft }>(
        'parse', { kind: capture.kind, mime: capture.mime, base64, context }, { timeoutMs: PARSE_TIMEOUT_MS })
      await db.captures.update(capture.id, { status: 'ready', draft, error: null })
    } catch (e) {
      if (e instanceof ApiError && e.code === 'NETWORK') {
        await db.captures.update(capture.id, { status: 'queued', error: null })
        return
      }
      await db.captures.update(capture.id, { status: 'failed', error: failureMessage(e) })
      if (e instanceof ApiError && STOP_CODES.includes(e.code)) return
    }
  }
}

let run: Promise<void> | null = null
let again = false

/** Reads queued captures one at a time: queued → parsing → ready | failed. No connection puts it back to queued. */
export function processQueue(): Promise<void> {
  if (run) {
    again = true
    return run
  }
  run = (async () => {
    try {
      do {
        again = false
        await processOnce()
      } while (again)
    } finally {
      run = null
    }
  })()
  return run
}

export async function retryCapture(id: string): Promise<void> {
  await db.captures.update(id, { status: 'queued', error: null })
  await processQueue()
}

export async function discardCapture(id: string): Promise<void> {
  await db.captures.delete(id)
}
