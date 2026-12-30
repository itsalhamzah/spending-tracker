import { vi } from 'vitest'
import { Google } from '../apps-script/google'

export const URL_OF_SCRIPT = 'https://example.invalid/exec'
/** How a browser fails without a connection, and also for a page that it may not read: it doesn't say which. */
export const refused = () => Promise.reject(new TypeError('Load failed'))
const aborted = (signal?: AbortSignal | null) => new Promise<never>((_, reject) => { signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))) })

/** Between the phone and the pretend Google: a connection that can be missing, and a script that can be out of reach. */
export class Internet {
  google = new Google()
  /** Whether anything gets through at all. */
  up = true
  /** Set to answer in the place of the script; `action` is what the phone asked for. */
  instead: ((action: string) => unknown) | null = null
  /** What was asked only to see whether anything answers: "HEAD / cors". */
  probes: string[] = []

  fetch = async (url: string, init: RequestInit) => {
    if (init.method !== 'POST') this.probes.push(`${init.method ?? 'GET'} ${url} ${init.mode ?? 'cors'}`)
    if (!this.up) return refused()
    if (init.method !== 'POST') return {}
    const answer = this.instead?.(JSON.parse(String(init.body)).action)
    if (answer === 'never') return aborted(init.signal)
    if (answer instanceof Promise) return answer
    if (answer !== undefined && answer !== null) return { ok: true, status: 200, text: async () => (typeof answer === 'string' ? answer : JSON.stringify(answer)) }
    return this.google.fetch(url, init as { body: string })
  }
}

/** Noon of that day on the phone's clock. */
export const day = (date: string) => { vi.setSystemTime(new Date(`${date}T12:00:00`)) }
