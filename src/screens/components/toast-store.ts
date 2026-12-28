// Toast messages live outside React, so any screen, sheet or background job can show one.

export interface ToastMessage {
  text: string
  /** Shown after the text, quieter: what was saved and for how much. */
  detail?: string
  /** An amount after the detail, blurred while amounts are hidden. */
  amount?: string
  /** One action, such as Undo. */
  action?: { label: string; run: () => void | Promise<void> }
}

export type Shown = ToastMessage & { id: number }

let current: Shown | null = null
let nextId = 1
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

/** Shows a short message at the bottom of the screen; a newer message replaces an older one. */
export function showToast(message: string | ToastMessage) {
  current = { ...(typeof message === 'string' ? { text: message } : message), id: nextId++ }
  emit()
}

export function clearToast() {
  if (!current) return
  current = null
  emit()
}

export function subscribeToast(l: () => void) {
  listeners.add(l)
  return () => { listeners.delete(l) }
}

export const currentToast = () => current
