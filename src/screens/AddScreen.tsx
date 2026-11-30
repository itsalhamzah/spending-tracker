import { useLiveQuery } from 'dexie-react-hooks'
import { Camera, ChevronRight, FileText, Keyboard, Loader2, Mic, Square, Upload, WifiOff, X } from 'lucide-react'
import { type ChangeEvent, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { recordVoice } from '../capture/audio'
import { discardCapture, enqueueCapture, retryCapture } from '../capture/queue'
import { db } from '../db/db'
import { formatAmount } from '../domain/money'
import type { Capture } from '../domain/types'
import { itemsTotal } from '../domain/validate'
import { useOnline } from '../hooks/useOnline'
import { loadSettings } from '../settings'
import { BudgetBanner } from './components/BudgetBanner'
import { Screen } from './components/Screen'
import { cardClass, SectionTitle, smallButton } from './components/ui'

const KIND_LABEL: Record<Capture['kind'], string> = { photo: 'Receipt photo', file: 'File', voice: 'Voice note' }
const KIND_ICON = { photo: Camera, file: FileText, voice: Mic }
const bigButton = `${cardClass} flex flex-col items-center justify-center gap-2 py-5 text-sm font-medium active:bg-line`

type Recording = { stop(): Promise<Blob>; cancel(): void }

function micMessage(e: unknown): string {
  if (e instanceof Error && (e.name === 'NotAllowedError' || e.name === 'SecurityError'))
    return 'Microphone access is blocked. Allow it for this app in Settings, then try again.'
  if (!navigator.mediaDevices) return "Voice recording isn't available in this browser."
  return e instanceof Error ? e.message : String(e)
}

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function AddScreen() {
  const location = useLocation()
  const online = useOnline()
  const captures = useLiveQuery(() => db.captures.orderBy('created_at').toArray(), [], [] as Capture[])
  const waitingToSync = useLiveQuery(
    async () => (await db.receipts.where('sync_status').equals('pending').count()) + (await db.budgets.where('sync_status').equals('pending').count()),
    [], 0)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>((location.state as { toast?: string } | null)?.toast ?? null)
  const [recording, setRecording] = useState<Recording | null>(null)
  const recordingRef = useRef<Recording | null>(null)
  const [startedAt, setStartedAt] = useState(0)
  const [now, setNow] = useState(0)

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 2500)
    return () => clearTimeout(t)
  }, [toast])

  useEffect(() => {
    if (!recording) return
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [recording])

  useEffect(() => () => recordingRef.current?.cancel(), [])

  async function onFile(kind: 'photo' | 'file', e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // so picking the same file again still fires
    if (!file) return
    setError(null)
    try {
      await enqueueCapture(kind, file)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  async function stopVoice() {
    const r = recordingRef.current
    if (!r) return
    recordingRef.current = null
    setRecording(null)
    try {
      await enqueueCapture('voice', await r.stop())
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  async function toggleVoice() {
    if (recordingRef.current) return stopVoice()
    setError(null)
    try {
      // Called straight from the tap so iOS allows the microphone.
      const r = await recordVoice({ onLimit: () => void stopVoice() })
      recordingRef.current = r
      setRecording(r)
      setStartedAt(Date.now())
      setNow(Date.now())
    } catch (err) {
      setError(micMessage(err))
    }
  }

  function cancelVoice() {
    recordingRef.current?.cancel()
    recordingRef.current = null
    setRecording(null)
  }

  const ready = captures.filter((c) => c.status === 'ready')
  const waiting = captures.filter((c) => c.status === 'queued' || c.status === 'parsing')
  const failed = captures.filter((c) => c.status === 'failed')

  return (
    <Screen title="Add spending">
      {(!online || waitingToSync > 0) && (
        <div className="-mt-2 mb-4 flex flex-wrap gap-2 text-xs">
          {!online && (
            <span className="inline-flex items-center gap-1 rounded-full bg-line px-2.5 py-1 text-muted">
              <WifiOff size={12} aria-hidden="true" />Offline
            </span>
          )}
          {waitingToSync > 0 && <span className="rounded-full bg-line px-2.5 py-1 text-muted">{waitingToSync} waiting to sync</span>}
        </div>
      )}

      <BudgetBanner />

      <div className="grid grid-cols-2 gap-3">
        <label className={bigButton}>
          <Camera size={26} className="text-accent" aria-hidden="true" />
          Scan receipt
          <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => void onFile('photo', e)} />
        </label>
        <label className={bigButton}>
          <Upload size={26} className="text-accent" aria-hidden="true" />
          Upload
          <input type="file" accept="image/*,application/pdf" className="sr-only" onChange={(e) => void onFile('file', e)} />
        </label>
        <button type="button" className={`${bigButton} ${recording ? 'border-accent' : ''}`} onClick={() => void toggleVoice()}>
          {recording ? (
            <>
              <Square size={26} className="fill-accent text-accent" aria-hidden="true" />
              {`Stop recording ${clock(now - startedAt)}`}
            </>
          ) : (
            <>
              <Mic size={26} className="text-accent" aria-hidden="true" />
              Voice
            </>
          )}
        </button>
        <Link to="/review" className={bigButton}>
          <Keyboard size={26} className="text-accent" aria-hidden="true" />
          Type it
        </Link>
      </div>
      {recording && (
        <button type="button" className={`${smallButton} mt-3 w-full`} onClick={cancelVoice}>
          <X size={14} aria-hidden="true" /> Cancel recording
        </button>
      )}
      {error && <p role="alert" className="mt-3 rounded-xl bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}

      {ready.length > 0 && (
        <>
          <SectionTitle>Ready to review</SectionTitle>
          <ul className="space-y-2">
            {ready.map((c) => <ReadyCard key={c.id} capture={c} />)}
          </ul>
        </>
      )}

      {waiting.length > 0 && (
        <>
          <SectionTitle>Waiting</SectionTitle>
          <ul className="space-y-2">
            {waiting.map((c) => {
              const Icon = KIND_ICON[c.kind]
              return (
                <li key={c.id} className={`${cardClass} flex items-center gap-3 p-3`}>
                  <Icon size={20} className="text-muted" aria-hidden="true" />
                  <span className="flex-1">{KIND_LABEL[c.kind]}</span>
                  <span className="inline-flex items-center gap-1.5 text-sm text-muted">
                    {c.status === 'parsing' ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" />Reading…</>
                      : online ? 'In line' : 'Waiting for connection'}
                  </span>
                </li>
              )
            })}
          </ul>
        </>
      )}

      {failed.length > 0 && (
        <>
          <SectionTitle>Failed</SectionTitle>
          <ul className="space-y-2">
            {failed.map((c) => {
              const Icon = KIND_ICON[c.kind]
              return (
                <li key={c.id} className={`${cardClass} p-3`}>
                  <div className="flex items-center gap-3">
                    <Icon size={20} className="text-muted" aria-hidden="true" />
                    <span className="flex-1">{KIND_LABEL[c.kind]}</span>
                  </div>
                  <p className="mt-2 text-sm text-red-200">{c.error}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" className={smallButton} onClick={() => void retryCapture(c.id)}>Retry</button>
                    <Link to={`/review?capture=${c.id}`} className={smallButton}>Enter manually</Link>
                    <button type="button" className={smallButton} onClick={() => void discardCapture(c.id)}>Discard</button>
                  </div>
                </li>
              )
            })}
          </ul>
        </>
      )}

      {toast && (
        <div role="status" className="toast fixed inset-x-0 z-40 mx-auto w-fit rounded-full bg-text px-4 py-2 text-sm font-semibold text-bg shadow-lg">
          {toast}
        </div>
      )}
    </Screen>
  )
}

function ReadyCard({ capture }: { capture: Capture }) {
  const draft = capture.draft!
  const currency = draft.currency ?? loadSettings().defaultCurrency
  const total = itemsTotal(draft.items, currency)
  const Icon = KIND_ICON[capture.kind]
  return (
    <li>
      <Link to={`/review?capture=${capture.id}`} className={`${cardClass} flex items-center gap-3 p-3 active:bg-line`}>
        <Icon size={20} className="text-accent" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{draft.store || KIND_LABEL[capture.kind]}</span>
          <span className="block text-sm text-muted">
            {draft.items.length} {draft.items.length === 1 ? 'item' : 'items'} · {formatAmount(total, currency)}
          </span>
        </span>
        <ChevronRight size={18} className="text-muted" aria-hidden="true" />
      </Link>
    </li>
  )
}
