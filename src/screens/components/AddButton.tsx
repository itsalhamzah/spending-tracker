import { Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { clearEntry } from './entry-draft'
import { QuickEntry } from './QuickEntry'
import { Sheet } from './Sheet'

/** The + in the middle of the tab bar: add from any screen, in a sheet over it, without leaving the screen. */
export function AddButton() {
  const { pathname } = useLocation()
  // Open only on the screen it was opened on: any change of screen closes it for good (this component never unmounts).
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState(pathname)
  if (seen !== pathname) { setSeen(pathname); setOpen(false) }
  const close = () => setOpen(false)
  // Closing the sheet keeps what is typed; only closing the app forgets it.
  useEffect(() => clearEntry, [])

  return (
    <>
      <button type="button" aria-label="Add spending" onClick={() => setOpen(true)}
        className="add-button fixed z-31 flex h-12 w-12 items-center justify-center rounded-full bg-accent text-black active:scale-95">
        <Plus size={26} strokeWidth={2.5} aria-hidden="true" />
      </button>
      {open && (
        <Sheet title="Add" label="Add spending" onClose={close}>
          <QuickEntry plain autoFocus onDone={close} />
        </Sheet>
      )}
    </>
  )
}
