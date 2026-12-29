/**
 * Runs `job` once a screen that just opened has had `ms` to read its data and draw itself, and the phone is idle where it
 * can tell (Safari can't). An idle moment alone isn't enough: there are many while a screen waits for the database.
 * Returns a function that takes the job back.
 */
export function whenIdle(job: () => void, ms = 500): () => void {
  let idle = 0
  const timer = setTimeout(() => {
    if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(job, { timeout: 1000 })
    else job()
  }, ms)
  return () => {
    clearTimeout(timer)
    if (idle) cancelIdleCallback(idle)
  }
}
