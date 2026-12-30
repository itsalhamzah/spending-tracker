import { useEffect, useState } from 'react'

const REST_MS = 500

/** Whether the typing has paused, so questions and complaints don't flash between the digits of "taxi 5000". */
export function useRested(text: string): boolean {
  const [rested, setRested] = useState(text)
  useEffect(() => {
    const t = setTimeout(() => setRested(text), REST_MS)
    return () => clearTimeout(t)
  }, [text])
  return rested === text
}
