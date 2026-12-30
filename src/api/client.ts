import { loadSettings } from '../settings'

export type ApiErrorCode = 'AUTH' | 'BAD_REQUEST' | 'RATE_LIMIT' | 'AI_FAILED' | 'SERVER' | 'NETWORK' | 'NOT_CONFIGURED'

const SERVER_CODES: ApiErrorCode[] = ['AUTH', 'BAD_REQUEST', 'RATE_LIMIT', 'AI_FAILED', 'SERVER']
const DEFAULT_TIMEOUT_MS = 30_000

export class ApiError extends Error {
  code: ApiErrorCode

  constructor(code: ApiErrorCode, message: string) {
    super(message)
    this.name = 'ApiError'
    this.code = code
  }
}

/** What a web app that is gone or not open to everyone gives: a page of Google's instead of an answer. */
export const UNEXPECTED = 'Unexpected response. Check the web app deployment is set to "Anyone".'

export const TIMED_OUT = 'The request timed out. It will be tried again.'

/**
 * Calls the Apps Script web app. The body is sent as text/plain so the browser skips the CORS
 * preflight, which Apps Script can't answer. Throws ApiError.
 */
export async function callApi<T>(action: string, data?: unknown, opts: { timeoutMs?: number } = {}): Promise<T> {
  const settings = loadSettings()
  const apiUrl = settings.apiUrl.trim()
  const token = settings.token.trim()
  if (!apiUrl || !token) throw new ApiError('NOT_CONFIGURED', 'Add the Apps Script URL and token in Settings.')

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  let text: string
  try {
    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token, action, data }),
      redirect: 'follow',
      signal: controller.signal,
    })
    text = await response.text()
  } catch {
    throw new ApiError(
      'NETWORK',
      controller.signal.aborted ? TIMED_OUT : 'No connection. It will be tried again.',
    )
  } finally {
    clearTimeout(timer)
  }

  let reply: unknown
  try {
    reply = JSON.parse(text)
  } catch {
    throw new ApiError('SERVER', UNEXPECTED)
  }
  if (!reply || typeof reply !== 'object' || typeof (reply as { ok?: unknown }).ok !== 'boolean')
    throw new ApiError('SERVER', UNEXPECTED)

  const r = reply as { ok: boolean; data?: T; code?: string; message?: string }
  if (!r.ok) {
    const code = SERVER_CODES.includes(r.code as ApiErrorCode) ? (r.code as ApiErrorCode) : 'SERVER'
    throw new ApiError(code, r.message || 'The server reported an error.')
  }
  return r.data as T
}
