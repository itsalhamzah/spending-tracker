import { CircleCheck, Download, ExternalLink, RefreshCw, Tags } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ApiError, callApi } from '../api/client'
import { dayLabel, localDate } from '../domain/dates'
import { parseAmount } from '../domain/money'
import { CURRENCIES, type Currency, PAYMENT_METHOD_LABELS, PAYMENT_METHODS, type PaymentMethod } from '../domain/types'
import { usePendingCount } from '../hooks/usePendingCount'
import { useScriptWaits } from '../hooks/useScriptWaits'
import { useSettings } from '../hooks/useSettings'
import { MIN_SENSIBLE_RATE } from '../money/exchange'
import { loadSettings, saveSettings } from '../settings'
import { pullAll, syncNow } from '../sync/sync'
import { BackupSection } from './components/BackupSection'
import { RateAgeLine } from './components/RateAge'
import { Screen } from './components/Screen'
import { Sheet } from './components/Sheet'
import { SheetWarning } from './components/SheetWarning'
import { cardClass, dangerButton, Field, inputClass, SectionTitle, secondaryButton, selectClass } from './components/ui'

type Message = { kind: 'ok' | 'error'; text: string } | null

const RATE_FORMAT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
const pad = (n: number) => String(n).padStart(2, '0')
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

function lastSyncText(iso: string | null): string {
  if (!iso) return 'Never'
  const d = new Date(iso)
  return `${dayLabel(localDate(d), localDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function SettingsScreen() {
  const settings = useSettings()
  const pending = usePendingCount()
  const scriptWaits = useScriptWaits()
  const [url, setUrl] = useState(settings.apiUrl)
  const [token, setToken] = useState(settings.token)
  const [rate, setRate] = useState(settings.usdToIqd === null ? '' : RATE_FORMAT.format(settings.usdToIqd))
  const rateTyped = useRef(false)
  const field = useLocation().state?.field // what the line that led here is about: the 'rate' on Money, the 'connection' on Home
  const connectionFields = useRef<HTMLDivElement>(null)
  const [connection, setConnection] = useState<Message>(null)
  const [rateError, setRateError] = useState<string | null>(null)
  const [dataMessage, setDataMessage] = useState<Message>(null)
  const [busy, setBusy] = useState<'test' | 'sync' | 'restore' | null>(null)
  const [confirmRestore, setConfirmRestore] = useState(false)

  // It is at the bottom, and every screen opens at its top.
  useEffect(() => { if (field === 'connection') connectionFields.current?.scrollIntoView() }, [field])

  const saveConnection = () => saveSettings({ apiUrl: url.trim(), token: token.trim() })

  async function testConnection() {
    saveConnection()
    setBusy('test')
    setConnection(null)
    try {
      const info = await callApi<{ sheetId: string; sheetUrl: string; folderUrl: string }>('ping')
      saveSettings({ sheetId: info.sheetId, sheetUrl: info.sheetUrl })
      setConnection({ kind: 'ok', text: 'Connected' })
    } catch (e) {
      setConnection({ kind: 'error', text: errorText(e) })
    } finally {
      setBusy(null)
    }
  }

  function commitRate() {
    // Only looking at the field doesn't save the rate again: that would say it is still right.
    if (!rateTyped.current) return
    rateTyped.current = false
    setRateError(null)
    if (rate.trim() === '') {
      saveSettings({ usdToIqd: null })
      return
    }
    const value = parseAmount(rate, 'USD')
    if (value === null || value < MIN_SENSIBLE_RATE) {
      setRateError('Enter the IQD for 1 USD, like 1,310.')
      setRate(settings.usdToIqd === null ? '' : RATE_FORMAT.format(settings.usdToIqd))
      return
    }
    saveSettings({ usdToIqd: value })
    setRate(RATE_FORMAT.format(value))
  }

  async function runSync() {
    setBusy('sync')
    setDataMessage(null)
    try {
      const r = await syncNow()
      setDataMessage(r.failed > 0
        ? { kind: 'error', text: `${r.failed} ${r.failed === 1 ? "entry couldn't" : "entries couldn't"} be sent yet. They will be tried again.` }
        : { kind: 'ok', text: r.pushed > 0 ? `Synced ${r.pushed} ${r.pushed === 1 ? 'entry' : 'entries'}.` : 'Up to date.' })
    } catch (e) {
      setDataMessage({ kind: 'error', text: errorText(e) })
    } finally {
      setBusy(null)
    }
  }

  async function restore() {
    setConfirmRestore(false)
    setBusy('restore')
    setDataMessage(null)
    try {
      await pullAll()
      // Many missing entries aren't removed before he says so: the line above asks.
      if (!loadSettings().sheetTrouble?.held) setDataMessage({ kind: 'ok', text: 'Restored from the Sheet.' })
    } catch (e) {
      setDataMessage({ kind: 'error', text: e instanceof ApiError || e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(null)
    }
  }

  return (
    <Screen title="Settings" back={{ to: '/money', label: 'Money' }}>
      <SectionTitle>Money</SectionTitle>
      <div className="space-y-3">
        <Field label="USD → IQD rate">
          <input className={`${inputClass} tabular-nums`} inputMode="decimal" placeholder="e.g. 1,310" value={rate} autoFocus={field === 'rate'}
            onChange={(e) => { rateTyped.current = true; setRate(e.target.value) }} onBlur={commitRate} />
        </Field>
        <p className="-mt-1 text-xs text-muted">IQD for 1 USD. Needed before you can save a USD entry.</p>
        <RateAgeLine />
        {rateError && <p role="alert" className="text-sm text-bad">{rateError}</p>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Default currency">
            <select className={selectClass} value={settings.defaultCurrency}
              onChange={(e) => saveSettings({ defaultCurrency: e.target.value as Currency })}>
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Default payment">
            <select className={selectClass} value={settings.defaultPayment}
              onChange={(e) => saveSettings({ defaultPayment: e.target.value as PaymentMethod })}>
              {PAYMENT_METHODS.map((p) => <option key={p} value={p}>{PAYMENT_METHOD_LABELS[p]}</option>)}
            </select>
          </Field>
        </div>
      </div>

      <SectionTitle>Categories</SectionTitle>
      <Link to="/categories" className={`${secondaryButton} w-full`}><Tags size={16} aria-hidden="true" />Add or change categories</Link>

      <SectionTitle>Sync</SectionTitle>
      <dl className={`${cardClass} divide-y divide-line px-3 text-sm`}>
        <StatusRow label="Last sync">{lastSyncText(settings.lastSyncAt)}</StatusRow>
        {settings.lastBackup !== undefined && (
          <StatusRow label="Monthly copy in Drive">
            {settings.lastBackup
              ? <a href={settings.lastBackup.url} target="_blank" rel="noreferrer" className="-my-3 inline-block py-3 underline underline-offset-2">{dayLabel(settings.lastBackup.date, localDate())}</a>
              : 'None yet'}
          </StatusRow>
        )}
        <StatusRow label="Waiting to sync">{pending === 0 ? 'Nothing waiting' : `${pending} ${pending === 1 ? 'entry' : 'entries'}`}</StatusRow>
      </dl>
      {scriptWaits && (
        <p className="mt-3 text-sm text-warn">{`Your Google script needs an update before ${scriptWaits} reach the Sheet. Everything else is synced.`}</p>
      )}
      <SheetWarning />
      <button type="button" className={`${secondaryButton} mt-3 w-full`} disabled={busy !== null} onClick={() => void runSync()}>
        <RefreshCw size={16} className={busy === 'sync' ? 'animate-spin' : ''} aria-hidden="true" />Sync now
      </button>
      {dataMessage?.kind === 'ok' && <p role="status" className="mt-3 text-sm text-good">{dataMessage.text}</p>}
      {dataMessage?.kind === 'error' && <p role="alert" className="mt-3 text-sm text-bad">{dataMessage.text}</p>}

      <SectionTitle>Your Sheet</SectionTitle>
      <div className="space-y-3">
        {settings.sheetUrl && settings.sheetId ? (
          <>
            <a href={settings.sheetUrl} target="_blank" rel="noreferrer" className={`${secondaryButton} w-full`}>
              <ExternalLink size={16} aria-hidden="true" />Open Sheet
            </a>
            <a href={`https://docs.google.com/spreadsheets/d/${settings.sheetId}/export?format=xlsx`} className={`${secondaryButton} w-full`}>
              <Download size={16} aria-hidden="true" />Download as Excel
            </a>
          </>
        ) : (
          <p className="text-sm text-muted">Test the connection below to link your Sheet here.</p>
        )}
        <button type="button" className={`${secondaryButton} w-full`} disabled={busy !== null} onClick={() => setConfirmRestore(true)}>Restore from Sheet</button>
      </div>

      <BackupSection />

      <SectionTitle>Connection</SectionTitle>
      <div ref={connectionFields} className="scroll-mt-28 space-y-3">
        <Field label="Apps Script URL">
          <input type="url" className={inputClass} placeholder="https://script.google.com/macros/s/…/exec" autoComplete="off"
            autoCapitalize="off" spellCheck={false} value={url} onChange={(e) => setUrl(e.target.value)} onBlur={saveConnection} />
        </Field>
        <Field label="App token">
          <input type="password" className={inputClass} autoComplete="off" autoCapitalize="off" spellCheck={false}
            value={token} onChange={(e) => setToken(e.target.value)} onBlur={saveConnection} />
        </Field>
        <button type="button" className={`${secondaryButton} w-full`} disabled={busy === 'test'} onClick={() => void testConnection()}>
          {busy === 'test' ? 'Testing…' : 'Test connection'}
        </button>
        {connection?.kind === 'ok' && (
          <p className="flex items-center gap-2 text-sm text-good"><CircleCheck size={16} aria-hidden="true" />{connection.text}</p>
        )}
        {connection?.kind === 'error' && <p role="alert" className="text-sm text-bad">{connection.text}</p>}
      </div>

      {confirmRestore && (
        <Sheet title="Restore from Sheet" onClose={() => setConfirmRestore(false)}>
          <p>Replace this phone's synced entries with what is in the Sheet?</p>
          <p className="mt-2 text-sm text-muted">Entries waiting to sync are kept.</p>
          <div className="mt-5 flex gap-3">
            <button type="button" className={`${secondaryButton} flex-1`} onClick={() => setConfirmRestore(false)}>Cancel</button>
            <button type="button" className={`${dangerButton} flex-1`} onClick={() => void restore()}>Restore</button>
          </div>
        </Sheet>
      )}
    </Screen>
  )
}

function StatusRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 py-3">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  )
}
