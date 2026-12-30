import { AlertTriangle, ChevronRight, ExternalLink } from 'lucide-react'
import { useState } from 'react'
import { useSettings } from '../../hooks/useSettings'
import { loadSettings } from '../../settings'
import type { UnreadableRow } from '../../sync/missing'
import { removeMissing, sendMissing } from '../../sync/sync'
import { Sheet } from './Sheet'
import { showToast } from './toast-store'
import { dangerButton, primaryButton, secondaryButton } from './ui'

const count = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`
const unread = (n: number) => `${count(n, 'row', 'rows')} in the Sheet couldn't be read`

/** One line on Home and in Settings when the Sheet lost entries or has rows that can't be read. Tapped, it says more and asks. */
export function SheetWarning() {
  const { sheetTrouble, skippedRows } = useSettings()
  const [open, setOpen] = useState(false)
  const held = sheetTrouble?.held ?? 0
  if (held === 0 && skippedRows === 0) return null
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="mt-3 flex min-h-11 w-full items-center gap-2 rounded-xl bg-warn/10 px-3 text-left text-sm active:opacity-70">
        <AlertTriangle size={16} className="shrink-0 text-warn" aria-hidden="true" />
        <span className="min-w-0 flex-1">{held > 0 ? `${count(held, 'entry is', 'entries are')} missing from the Sheet` : unread(skippedRows)}</span>
        <ChevronRight size={16} className="shrink-0 text-muted" aria-hidden="true" />
      </button>
      {open && <Details onClose={() => setOpen(false)} />}
    </>
  )
}

function Details({ onClose }: { onClose: () => void }) {
  const { sheetTrouble, skippedRows, sheetUrl } = useSettings()
  const { held, kept, rows } = sheetTrouble ?? { held: 0, kept: 0, rows: [] }
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  async function answer(action: () => Promise<unknown>, done: string) {
    setBusy(true)
    setFailure(null)
    try {
      await action()
      showToast(done)
      onClose()
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }
  const sendAll = () => void answer(async () => {
    if ((await sendMissing()).failed > 0) throw new Error('Not everything could be sent yet. It will be tried again.')
  }, 'Put back in the Sheet')
  const removeAll = () => void answer(async () => {
    await removeMissing()
    if (loadSettings().sheetTrouble?.held) throw new Error('More entries are missing by now, so nothing was removed. Look at the number again.')
  }, 'Removed here too')

  return (
    <Sheet title="Your Google Sheet" onClose={onClose}>
      <div className="space-y-6">
        {held > 0 && (
          <section aria-label="Missing entries" className="space-y-3">
            <p className="font-medium">{`${count(held, 'entry', 'entries')} on this phone ${held === 1 ? 'is' : 'are'} no longer in the Sheet. Did you delete ${held === 1 ? 'it' : 'them'} there?`}</p>
            <p className="text-sm text-muted">Nothing was removed here.</p>
            <button type="button" className={`${primaryButton} w-full`} disabled={busy} onClick={sendAll}>No, put them back in the Sheet</button>
            <button type="button" className={`${dangerButton} w-full`} disabled={busy} onClick={removeAll}>Yes, remove them here too</button>
          </section>
        )}
        {skippedRows > 0 && (
          <section aria-label="Unreadable rows" className="space-y-3">
            <p className="font-medium">{unread(skippedRows)}</p>
            {rows.length > 0 && (
              <ul className="space-y-1 text-sm">
                {rows.map((r) => <li key={`${r.tab} ${r.row}`}>{where(r)}</li>)}
                {skippedRows > rows.length && <li className="text-muted">{`and ${skippedRows - rows.length} more`}</li>}
              </ul>
            )}
            <p className="text-sm text-muted">
              {kept > 0
                ? `This phone kept its own copy of ${count(kept, 'entry', 'entries')}, so your balance is as it was. Put it in the Sheet, or correct the row there.`
                : 'Correct the row in the Sheet, or delete it there. What it says isn\'t counted until then.'}
            </p>
            {kept > 0 && held === 0 && <button type="button" className={`${primaryButton} w-full`} disabled={busy} onClick={sendAll}>Put my copy in the Sheet</button>}
          </section>
        )}
        {failure && <p role="alert" className="text-sm text-bad">{failure}</p>}
        {sheetUrl && (
          <a href={sheetUrl} target="_blank" rel="noreferrer" className={`${secondaryButton} w-full`}><ExternalLink size={16} aria-hidden="true" />Open Sheet</a>
        )}
      </div>
    </Sheet>
  )
}

/** "Items, row 14: check the category". */
const where = ({ tab, row, column, twice }: UnreadableRow) => `${tab}, row ${row}: ${twice ? 'a copy of a row above it' : column === 'id' ? 'the id is missing' : `check the ${column}`}`
