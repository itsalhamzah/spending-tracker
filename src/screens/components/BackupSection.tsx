import { Download, Upload } from 'lucide-react'
import { type ChangeEvent, useRef, useState } from 'react'
import { addMissing, type Copy, countMissing, makeCopy, readCopy } from '../../backup/backup'
import { dayLabel, localDate } from '../../domain/dates'
import { pushPending } from '../../sync/sync'
import { Sheet } from './Sheet'
import { primaryButton, SectionTitle, secondaryButton } from './ui'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const entries = (n: number) => `${n} ${n === 1 ? 'entry' : 'entries'}`

/** Hands the file to the phone's share sheet (Save to Files, AirDrop), or downloads it where a browser has none. */
async function handOver(file: File): Promise<void> {
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] })
    return
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000) // Safari still reads it after the click
}

/** Settings → Copy on this phone: everything in one file, and adding back what such a file has and the phone doesn't. */
export function BackupSection() {
  const picker = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  // Made, but the phone wants a fresh tap before it opens its share sheet.
  const [ready, setReady] = useState<File | null>(null)
  const [found, setFound] = useState<{ copy: Copy; count: number } | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  async function run(action: () => Promise<string | null>) {
    setBusy(true)
    setMessage(null)
    try {
      const text = await action()
      if (text) setMessage({ ok: true, text })
    } catch (e) {
      setMessage({ ok: false, text: errorText(e) })
    } finally {
      setBusy(false)
    }
  }

  const save = () => run(async () => {
    const file = ready ?? (await makeCopy())
    setReady(null)
    try {
      await handOver(file)
      return null
    } catch (e) {
      const name = e instanceof Error ? e.name : ''
      if (name === 'AbortError') return null // he closed the share sheet
      if (name !== 'NotAllowedError' || ready) throw e
      setReady(file)
      return 'The copy is ready. Tap once more to save it.'
    }
  })

  const open = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // or picking the same file again does nothing
    if (!file) return
    void run(async () => {
      const copy = readCopy(await file.text())
      const count = await countMissing(copy)
      if (count === 0) return 'Everything in this copy is already on this phone.'
      setFound({ copy, count })
      return null
    })
  }

  const add = (copy: Copy) => run(async () => {
    setFound(null)
    const added = await addMissing(copy)
    pushPending().catch(() => {})
    return `Added ${entries(added)}.`
  })

  return (
    <>
      <SectionTitle>Your own copy</SectionTitle>
      <div className="space-y-3">
        <p className="text-sm text-muted">One file with everything on this phone, without photos. Keep it wherever you like.</p>
        <button type="button" className={`${secondaryButton} w-full`} disabled={busy} onClick={() => void save()}>
          <Download size={16} aria-hidden="true" />Save a copy
        </button>
        <button type="button" className={`${secondaryButton} w-full`} disabled={busy} onClick={() => picker.current?.click()}>
          <Upload size={16} aria-hidden="true" />Add back from a copy
        </button>
        <input ref={picker} type="file" accept=".json,application/json" aria-label="Copy to add back from" className="hidden" onChange={open} />
        {message && <p role={message.ok ? 'status' : 'alert'} className={`text-sm ${message.ok ? 'text-good' : 'text-bad'}`}>{message.text}</p>}
      </div>
      {found && (
        <Sheet title="Add back from a copy" onClose={() => setFound(null)}>
          <p>{`Add ${entries(found.count)} that ${found.count === 1 ? 'is' : 'are'} in this copy but not on this phone?`}</p>
          <p className="mt-2 text-sm text-muted">
            {`${copyDate(found.copy)}Entries you deleted since then come back too. What is on this phone stays as it is.`}
          </p>
          <div className="mt-5 flex gap-3">
            <button type="button" className={`${secondaryButton} flex-1`} onClick={() => setFound(null)}>Cancel</button>
            <button type="button" className={`${primaryButton} flex-1`} onClick={() => void add(found.copy)}>Add</button>
          </div>
        </Sheet>
      )}
    </>
  )
}

function copyDate({ made_at }: Copy): string {
  const made = new Date(made_at)
  return isNaN(made.getTime()) ? '' : `Made ${dayLabel(localDate(made), localDate())}. `
}
