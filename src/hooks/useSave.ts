import { useRef, useState } from 'react'
import { pushPending } from '../sync/sync'

/** Runs one save at a time: a second tap while it runs is ignored. Success starts a sync; a failure is kept to show, or handed to `onFailure`. */
export function useSave(onFailure?: (message: string) => void) {
  const inFlight = useRef(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  async function run(action: () => Promise<void>): Promise<boolean> {
    if (inFlight.current) return false
    inFlight.current = true
    setBusy(true)
    setFailure(null)
    try {
      await action()
      pushPending().catch(() => {})
      return true
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Something went wrong'
      if (onFailure) onFailure(message)
      else setFailure(message)
      return false
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }
  return { busy, failure, run }
}
