import { useSave } from '../../hooks/useSave'
import { showToast } from './toast-store'

/** useSave for the forms on Home: a failure is reported in a message, and `onDone` follows a success. */
export function useGuardedSave(onDone?: () => void) {
  const { busy, run } = useSave(showToast)
  return { busy, run: async (action: () => Promise<void>) => { if (await run(action)) onDone?.() } }
}
