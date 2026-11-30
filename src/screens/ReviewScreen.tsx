import { useLiveQuery } from 'dexie-react-hooks'
import { AlertTriangle, CircleX, FileText, Image as ImageIcon, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { discardCapture } from '../capture/queue'
import { db } from '../db/db'
import { deleteReceipt, getReceipt, knownItemNames, knownStores, saveReceipt } from '../db/repo'
import { localDate } from '../domain/dates'
import { formatAmount, formatForInput, parseAmount, parseQuantity } from '../domain/money'
import {
  CURRENCIES, type Capture, type Currency, type Item, type ParsedDraft, PAYMENT_METHOD_LABELS, PAYMENT_METHODS,
  type PaymentMethod, type Receipt,
} from '../domain/types'
import { completeDraft, draftErrors, draftWarnings, itemsTotal, totalsMatch } from '../domain/validate'
import { useObjectUrl } from '../hooks/useObjectUrl'
import { loadSettings, type Settings } from '../settings'
import { pushPending } from '../sync/sync'
import { type FormItem, ItemRow } from './components/ItemRow'
import { Screen } from './components/Screen'
import { Field, inputClass, primaryButton, secondaryButton, smallButton } from './components/ui'

interface Form {
  store: string
  date: string
  currency: Currency
  payment_method: PaymentMethod
  receipt_total: number | null
  items: FormItem[]
  warnings: string[]
}

type Source = { capture: Capture; receipt?: undefined } | { receipt: Receipt; capture?: undefined } | { capture?: undefined; receipt?: undefined }

const newKey = () => crypto.randomUUID()

function emptyItem(): FormItem {
  return { key: newKey(), item: '', original_text: null, quantity: '1', unit: 'pc', unit_price: '', line_total: '', category: 'Other' }
}

function emptyForm(settings: Settings, today: string): Form {
  return { store: '', date: today, currency: settings.defaultCurrency, payment_method: settings.defaultPayment, receipt_total: null, items: [emptyItem()], warnings: [] }
}

const amountText = (v: number | null, currency: Currency) => (v === null ? '' : formatForInput(v, currency))

function formFromDraft(d: ParsedDraft, settings: Settings, today: string): Form {
  const currency = d.currency ?? settings.defaultCurrency
  return {
    store: d.store ?? '',
    date: d.date ?? today,
    currency,
    payment_method: d.payment_method ?? settings.defaultPayment,
    receipt_total: d.receipt_total,
    warnings: d.warnings,
    items: d.items.map((i) => ({
      key: newKey(), item: i.item, original_text: i.original_text, quantity: String(i.quantity ?? 1), unit: i.unit,
      unit_price: amountText(i.unit_price, currency), line_total: amountText(i.line_total, currency), category: i.category,
    })),
  }
}

function formFromReceipt(r: Receipt, items: Item[]): Form {
  return {
    store: r.store, date: r.date, currency: r.currency, payment_method: r.payment_method, receipt_total: r.receipt_total, warnings: [],
    items: items.map((i) => ({
      key: i.id, item: i.item, original_text: i.original_text, quantity: String(i.quantity), unit: i.unit,
      unit_price: formatForInput(i.unit_price, r.currency), line_total: formatForInput(i.line_total, r.currency), category: i.category,
    })),
  }
}

function toDraft(f: Form): ParsedDraft {
  return {
    store: f.store.trim() || null,
    date: f.date || null,
    currency: f.currency,
    payment_method: f.payment_method,
    receipt_total: f.receipt_total,
    warnings: f.warnings,
    items: f.items.map((i) => ({
      item: i.item, original_text: i.original_text?.trim() || null, quantity: parseQuantity(i.quantity), unit: i.unit,
      unit_price: parseAmount(i.unit_price, f.currency), line_total: parseAmount(i.line_total, f.currency), category: i.category,
    })),
  }
}

export function ReviewScreen() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const captureId = params.get('capture')
  const receiptId = params.get('receipt')
  const settings = useMemo(() => loadSettings(), [])
  const [source, setSource] = useState<Source | 'missing' | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const itemNames = useLiveQuery(() => knownItemNames(), [], [])
  const stores = useLiveQuery(() => knownStores(), [], [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const today = localDate()
      let next: Source | 'missing'
      let nextForm: Form | null = null
      if (captureId) {
        const capture = await db.captures.get(captureId)
        next = capture ? { capture } : 'missing'
        if (capture) nextForm = capture.draft ? formFromDraft(capture.draft, settings, today) : emptyForm(settings, today)
      } else if (receiptId) {
        const found = await getReceipt(receiptId)
        next = found ? { receipt: found.receipt } : 'missing'
        if (found) nextForm = formFromReceipt(found.receipt, found.items)
      } else {
        next = {}
        nextForm = emptyForm(settings, today)
      }
      if (!cancelled) {
        setSource(next)
        setForm(nextForm)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [captureId, receiptId, settings])

  if (source === 'missing')
    return (
      <Screen title="Review">
        <p className="text-muted">This entry isn't here any more.</p>
        <Link to="/add" className={`${secondaryButton} mt-4`}>Back to Add</Link>
      </Screen>
    )
  if (!source || !form) return <Screen title="Review" />

  const existing = source.receipt
  const capture = source.capture
  // An edited USD receipt keeps the rate it was saved with; a new one takes today's rate from Settings.
  const usdRate = existing?.currency === 'USD' ? existing.fx_rate : settings.usdToIqd
  const completed = completeDraft(toDraft(form), { today: localDate(), currency: settings.defaultCurrency, payment_method: settings.defaultPayment })
  const errors = draftErrors(completed, { usdRateSet: usdRate !== null && usdRate > 0 })
  const warnings = [...form.warnings, ...draftWarnings(completed)]
  const currency = completed.currency!
  const total = itemsTotal(completed.items, currency)
  const totalsOk = form.receipt_total !== null && totalsMatch(total, form.receipt_total, currency)

  const update = (patch: Partial<Form>) => setForm({ ...form, ...patch })
  const updateItem = (index: number, patch: Partial<FormItem>) =>
    update({ items: form.items.map((it, i) => (i === index ? { ...it, ...patch } : it)) })

  async function save() {
    if (errors.length || saving) return
    setSaving(true)
    setSaveError(null)
    try {
      await saveReceipt(completed, {
        id: existing?.id,
        source: existing?.source ?? capture?.kind ?? 'manual',
        fx_rate: currency === 'USD' ? usdRate! : 1,
        note: existing?.note,
        // Photos and files keep their image until it is uploaded; an edit keeps whatever it had.
        local_image: existing ? undefined : capture && capture.kind !== 'voice' ? capture.blob : null,
      })
      if (capture) await discardCapture(capture.id)
      pushPending().catch(() => {})
      navigate('/add', { state: { toast: 'Saved' } })
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e))
      setSaving(false)
    }
  }

  async function remove() {
    if (!existing) return
    await deleteReceipt(existing.id)
    pushPending().catch(() => {})
    navigate('/history')
  }

  async function discard() {
    if (capture) await discardCapture(capture.id)
    navigate(existing ? '/history' : '/add')
  }

  return (
    <Screen title={existing ? 'Edit receipt' : 'Review'}>
      <Attachment capture={capture} receipt={existing} />

      <div className="space-y-3">
        <Field label="Store">
          <input className={inputClass} list="store-names" value={form.store} placeholder="Store" autoCapitalize="words"
            onChange={(e) => update({ store: e.target.value })} />
        </Field>
        <div className="grid grid-cols-[1fr_6.5rem] gap-3">
          <Field label="Date">
            <input type="date" className={inputClass} value={form.date} onChange={(e) => update({ date: e.target.value })} />
          </Field>
          <Field label="Currency">
            <select className={inputClass} value={form.currency} onChange={(e) => update({ currency: e.target.value as Currency })}>
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Payment">
          <select className={inputClass} value={form.payment_method} onChange={(e) => update({ payment_method: e.target.value as PaymentMethod })}>
            {PAYMENT_METHODS.map((p) => <option key={p} value={p}>{PAYMENT_METHOD_LABELS[p]}</option>)}
          </select>
        </Field>
      </div>

      <datalist id="store-names">{stores.map((s) => <option key={s} value={s} />)}</datalist>
      <datalist id="item-names">{itemNames.map((s) => <option key={s} value={s} />)}</datalist>

      <div className="mt-5 space-y-3">
        {form.items.map((it, i) => (
          <ItemRow key={it.key} index={i} value={it} currency={form.currency} itemNamesListId="item-names"
            onChange={(patch) => updateItem(i, patch)}
            onRemove={() => update({ items: form.items.filter((_, j) => j !== i) })} />
        ))}
        <button type="button" className={`${smallButton} w-full py-2.5`} onClick={() => update({ items: [...form.items, emptyItem()] })}>
          <Plus size={16} aria-hidden="true" /> Add item
        </button>
      </div>

      <p className="mt-4 text-sm text-muted">
        {`Items ${formatAmount(total, currency)}`}
        {form.receipt_total !== null && ` · Receipt ${formatAmount(form.receipt_total, currency)}`}
        {totalsOk && ' ✓'}
      </p>

      {warnings.length > 0 && (
        <section aria-label="Warnings" className="mt-3 space-y-1 rounded-xl border border-accent/30 bg-accent/10 p-3 text-sm text-amber-200">
          {warnings.map((w) => (
            <p key={w} className="flex gap-2"><AlertTriangle size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />{w}</p>
          ))}
        </section>
      )}
      {errors.length > 0 && (
        <section aria-label="Before you can save" className="mt-3 space-y-1 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">
          {errors.map((e) => (
            <p key={e} className="flex gap-2"><CircleX size={16} className="mt-0.5 shrink-0 text-red-400" aria-hidden="true" />{e}</p>
          ))}
        </section>
      )}
      {saveError && <p role="alert" className="mt-3 text-sm text-red-300">{saveError}</p>}

      {existing && (
        <button type="button" className="mt-5 inline-flex items-center gap-2 text-sm font-medium text-red-300 active:opacity-70"
          onClick={() => setConfirmDelete(true)}>
          <Trash2 size={16} aria-hidden="true" /> Delete receipt
        </button>
      )}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 pb-[calc(env(safe-area-inset-bottom)+16px)]">
          <div role="dialog" aria-modal="true" aria-labelledby="delete-question" className="w-full max-w-[448px] rounded-2xl border border-line bg-surface p-5">
            <p id="delete-question" className="font-medium">Delete this receipt? It will also be removed from the Sheet.</p>
            <div className="mt-5 flex gap-3">
              <button type="button" className={`${secondaryButton} flex-1`} onClick={() => setConfirmDelete(false)}>Cancel</button>
              <button type="button" className="flex-1 rounded-xl bg-red-600 px-4 py-3 font-semibold text-white active:opacity-80"
                onClick={() => void remove()}>
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="action-bar -mx-4 mt-5 flex gap-3 bg-bg/95 px-4 py-3 backdrop-blur">
        <button type="button" className={`${secondaryButton} flex-1`} onClick={() => void discard()}>
          {existing ? 'Cancel' : 'Discard'}
        </button>
        <button type="button" className={`${primaryButton} flex-[2]`} disabled={errors.length > 0 || saving} onClick={() => void save()}>
          Save
        </button>
      </div>
    </Screen>
  )
}

/** The receipt image, PDF or voice note being reviewed. Tapping an image opens it full size. */
function Attachment({ capture, receipt }: { capture?: Capture; receipt?: Receipt }) {
  const blob = capture?.blob ?? receipt?.local_image ?? null
  const mime = capture?.mime ?? blob?.type ?? ''
  const url = useObjectUrl(blob)
  const [open, setOpen] = useState(false)

  if (!url) {
    if (receipt?.receipt_image)
      return (
        <a href={receipt.receipt_image} target="_blank" rel="noreferrer" className={`${smallButton} mb-4`}>
          <ImageIcon size={16} aria-hidden="true" /> Receipt image
        </a>
      )
    return null
  }
  if (mime.startsWith('audio/')) return <audio controls src={url} className="mb-4 w-full" />
  if (mime === 'application/pdf')
    return (
      <a href={url} target="_blank" rel="noreferrer" className={`${smallButton} mb-4`}>
        <FileText size={16} aria-hidden="true" /> Open PDF
      </a>
    )
  return (
    <>
      <button type="button" aria-label="Show the receipt full size" className="mb-4 block overflow-hidden rounded-xl border border-line"
        onClick={() => setOpen(true)}>
        <img src={url} alt="" className="h-28 w-auto object-cover object-top" />
      </button>
      {open && (
        <div role="dialog" aria-label="Receipt" className="fixed inset-0 z-50 overflow-auto bg-black/95 p-4" onClick={() => setOpen(false)}>
          <img src={url} alt="Receipt" className="mx-auto w-full max-w-[480px]" />
        </div>
      )}
    </>
  )
}
