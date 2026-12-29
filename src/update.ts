// An update takes over in the background while the version before it is still open, and it removes that version's files
// from the phone. The website doesn't have them any more either, so a screen not opened yet would stay empty.

const RELOADED = 'spending.reloaded'
const AGAIN_AFTER_MS = 60_000

/** Keeps the open version whole while an update comes in: the screens not opened yet are read into memory first. */
export function keepScreensDuringUpdate(load = (file: string): Promise<unknown> => import(/* @vite-ignore */ file)) {
  // The build lists the files in the page (vite.config.ts).
  const readAll = () => {
    const files: string[] = JSON.parse(document.getElementById('screen-files')?.textContent ?? '[]')
    for (const file of files) load(file).catch(() => {})
  }
  navigator.serviceWorker?.ready.then((registration) => {
    // The update may have started before this ran.
    if (registration.installing || registration.waiting) readAll()
    registration.addEventListener('updatefound', readAll)
  }).catch(() => {})
}

/** The files of a screen are neither on the phone nor on the website. */
export class MissingScreen extends Error {}

/** For lazy(): tells a screen that can't be read apart from one that fails while it is drawn. */
export const screenFrom = <T>(read: () => Promise<T>) => () =>
  read().catch((e: unknown) => { throw new MissingScreen('This screen could not be read', { cause: e }) })

/**
 * Starts the new version. The address already names the screen he tapped, so it opens on that one. Not twice within a
 * minute: with no connection and nothing on the phone it would go round and round.
 */
export function reloadOnce(reload = () => location.reload()) {
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED)) < AGAIN_AFTER_MS) return
    sessionStorage.setItem(RELOADED, String(Date.now()))
  } catch {
    return // without a note of the last time, it could go round and round
  }
  reload()
}
