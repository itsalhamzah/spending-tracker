import { useEffect } from 'react'
import { processQueue } from '../capture/queue'
import { installSyncTriggers } from '../sync/sync'

/**
 * Starts the app's background work: sync on launch, when back online and on return to the foreground (§7.6),
 * and reading queued captures at the same moments, so photos taken offline are read once online (§7.4).
 */
export function useBackgroundWork() {
  useEffect(() => {
    // Ask the browser not to evict the phone's copy of the data under storage pressure.
    if (navigator.storage?.persist) navigator.storage.persist().catch(() => {})
    const stopSync = installSyncTriggers()
    const readQueue = () => {
      processQueue().catch(() => {})
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') readQueue()
    }
    readQueue()
    window.addEventListener('online', readQueue)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stopSync()
      window.removeEventListener('online', readQueue)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])
}
