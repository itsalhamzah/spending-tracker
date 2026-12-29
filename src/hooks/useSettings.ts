import { useSyncExternalStore } from 'react'
import { loadSettings, SETTINGS_EVENT, type Settings } from '../settings'

function subscribe(onChange: () => void) {
  window.addEventListener(SETTINGS_EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(SETTINGS_EVENT, onChange)
    window.removeEventListener('storage', onChange)
  }
}

/** The current settings, refreshed whenever they are saved (here, by a background sync, or in another tab). */
export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, loadSettings, loadSettings)
}
