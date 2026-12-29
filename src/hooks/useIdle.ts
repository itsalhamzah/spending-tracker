import { useEffect, useState } from 'react'
import { whenIdle } from '../idle'

/** False until the screen stands and the phone has a moment, so slow reading can wait for that. */
export function useIdle(): boolean {
  const [idle, setIdle] = useState(false)
  useEffect(() => whenIdle(() => setIdle(true)), [])
  return idle
}
