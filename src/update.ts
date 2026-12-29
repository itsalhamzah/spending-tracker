// An update takes over in the background while the version before it is still open, and it removes that version's files
// from the phone. The website doesn't have them any more either, so a screen not opened yet would stay empty.

const RELOADED = 'spending.reloaded'

/** Keeps the open version whole while an update comes in, and starts the new version if a screen is missing after all. */
export function keepScreensDuringUpdate({
  load = (file: string): Promise<unknown> => import(/* @vite-ignore */ file),
  reload = () => location.reload(),
} = {}) {
  // While the update is being fetched the files are still here: read the screens not opened yet into memory. The build
  // lists them in the page (vite.config.ts).
  navigator.serviceWorker?.ready.then((registration) => {
    registration.addEventListener('updatefound', () => {
      const files: string[] = JSON.parse(document.getElementById('screen-files')?.textContent ?? '[]')
      for (const file of files) load(file).catch(() => {})
    })
  }).catch(() => {})

  // The address already names the screen he tapped, so the new version opens on it. Not twice within 10 seconds: with no
  // connection and nothing on the phone it would go round and round.
  window.addEventListener('vite:preloadError', () => {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED)) < 10_000) return
    sessionStorage.setItem(RELOADED, String(Date.now()))
    reload()
  })
}
