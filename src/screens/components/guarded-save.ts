import { useRef, useState } from 'react'
import { pushPending } from '../../sync/sync'
import { showToast } from './toast-store'

/** Runs one save at a time: a second tap while it runs is ignored, a failure is reported, and `onDone` follows a success. */
export function useGuardedSave(onDone?: () => void) {
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  async function run(action: () => Promise<void>) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    try {
      await action()
      pushPending().catch(() => {})
      onDone?.()
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }
  return { busy, run }
}
