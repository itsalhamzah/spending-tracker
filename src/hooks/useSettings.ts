import { useEffect, useState } from 'react'
import { loadSettings, SETTINGS_EVENT, type Settings } from '../settings'

/** The current settings, refreshed whenever they are saved (here, by a background sync, or in another tab). */
export function useSettings(): Settings {
  const [settings, setSettings] = useState(loadSettings)
  useEffect(() => {
    const refresh = () => setSettings(loadSettings())
    window.addEventListener(SETTINGS_EVENT, refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener(SETTINGS_EVENT, refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [])
  return settings
}
