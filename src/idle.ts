/**
 * Runs `job` when the phone has nothing more urgent to do, such as drawing the first screen. Returns a function that
 * takes it back.
 */
export function whenIdle(job: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(job, { timeout: 1000 })
    return () => cancelIdleCallback(id)
  }
  const id = setTimeout(job, 200) // Safari can't tell when it is idle, so it gets a moment
  return () => clearTimeout(id)
}
