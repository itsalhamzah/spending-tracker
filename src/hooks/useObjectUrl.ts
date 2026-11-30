import { useEffect, useState } from 'react'

/** A blob: URL for showing a stored image, PDF or recording; revoked when the blob changes or the screen closes. */
export function useObjectUrl(blob: Blob | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let u: string | null = null
    try {
      if (blob && typeof URL.createObjectURL === 'function') u = URL.createObjectURL(blob)
    } catch {
      u = null // a preview that can't be made must not break the screen
    }
    // The URL is an outside resource that must be created and revoked with the blob, so an effect owns it.
    // oxlint-disable-next-line react/set-state-in-effect
    setUrl(u)
    return () => {
      if (u) URL.revokeObjectURL(u)
    }
  }, [blob])
  return url
}
