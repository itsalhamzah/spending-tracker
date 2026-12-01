import { useEffect } from 'react'
import { installSyncTriggers } from '../sync/sync'

/** Starts the app's background work: sync on launch, when back online and on return to the foreground (§7.6). */
export function useBackgroundWork() {
  useEffect(() => {
    // Ask the browser not to evict the phone's copy of the data under storage pressure.
    if (navigator.storage?.persist) navigator.storage.persist().catch(() => {})
    return installSyncTriggers()
  }, [])
}
