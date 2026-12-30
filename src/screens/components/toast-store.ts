// Toast messages live outside React, so any screen, sheet or background job can show one.

export interface ToastMessage {
  text: string
  /** Shown after the text, quieter: what was saved and for how much. */
  detail?: string
  /** An amount after the detail, blurred while amounts are hidden. */
  amount?: string
  /** A line of its own below: why a balance stays the same. */
  note?: string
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

let next: string | ToastMessage | null = null

/** For something done while leaving a screen: a toast belongs to its screen, so this one waits for the screen that opens. */
export function toastOnNextScreen(message: string | ToastMessage) {
  next = message
}

/** Called when a screen opens. */
export function showWaitingToast() {
  if (next === null) return
  const message = next
  next = null
  showToast(message)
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
