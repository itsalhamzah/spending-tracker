import { useState } from 'react'
import { makeCopy } from '../backup/backup'
import { localDate } from '../domain/dates'
import { saveSettings } from '../settings'

/** Hands the file to the phone's share sheet (Save to Files, AirDrop), or downloads it where a browser has none. */
async function handOver(file: File): Promise<void> {
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] })
    return
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000) // Safari still reads it after the click
}

export const COPY_READY = 'The copy is ready. Tap once more to save it.'

/**
 * Makes a copy of everything on the phone, hands it over and keeps the day. 'closed': the share sheet was closed, so nothing
 * was saved. 'ready': the copy is made, but the phone wants a fresh tap before it opens its share sheet; call it again then.
 */
export function useSaveCopy(): () => Promise<'saved' | 'closed' | 'ready'> {
  const [ready, setReady] = useState<File | null>(null)
  return async () => {
    const file = ready ?? (await makeCopy())
    setReady(null)
    try {
      await handOver(file)
    } catch (e) {
      const name = e instanceof Error ? e.name : ''
      if (name === 'AbortError') return 'closed'
      if (name !== 'NotAllowedError' || ready) throw e
      setReady(file)
      return 'ready'
    }
    saveSettings({ copySavedOn: localDate() })
    return 'saved'
  }
}
