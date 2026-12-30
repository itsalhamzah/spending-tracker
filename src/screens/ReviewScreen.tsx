import { useLiveQuery } from 'dexie-react-hooks'
import { AlertTriangle, CircleX, FileText, Image as ImageIcon, Paperclip, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { compressImage } from '../capture/image'
import { listRecords } from '../db/records'
import { getReceipt, knownItemNames, knownStores, saveReceipt } from '../db/repo'
import { localDate } from '../domain/dates'
import { formatAmount, round2, roundMoney } from '../domain/money'
import { isRefund, turnedRound } from '../domain/refund'
import {
  CURRENCIES, type Currency, type DraftItem, type Item, type ParsedDraft, PAYMENT_METHOD_LABELS, PAYMENT_METHODS,
  type PaymentMethod, type Receipt, type SavingsPlace, type Source as ReceiptSource, type Trip,
} from '../domain/types'
import { completeDraft, draftErrors, draftWarnings, itemsTotal, totalsMatch } from '../domain/validate'
import { useObjectUrl } from '../hooks/useObjectUrl'
import { whyItStays } from '../money/counts'
import type { DueChange } from '../money/due-again'
import { RATE_MESSAGE } from '../money/moves'
import { methodOf, placeFor } from '../money/paid-from'
import { removeReceipt, undoRemove } from '../money/payments'
import { loadSettings, type Settings } from '../settings'
import { pushPending } from '../sync/sync'
import { chosenFor, tripOf } from '../trips/list'
import { Amount, AmountText } from './components/Amount'
import { BuyAgain } from './components/BuyAgain'
import { deletedPayment } from './components/deleted-payment'
import { DueAgainSheet } from './components/DueAgainSheet'
import { type ReviewedEntry, savingReviewed, useReviewedEntry } from './components/entry-review'
import { type FormItem, ItemRow } from './components/ItemRow'
import { deletedWithUndo } from './components/saved-toast'
import { PaidFromField } from './components/PaidFrom'
import { Screen } from './components/Screen'
import { toastOnNextScreen } from './components/toast-store'
import { TripField } from './components/TripChips'
import { lineNumbers } from './components/typing'
import { dangerButton, Field, inputClass, primaryButton, secondaryButton, selectClass, smallButton } from './components/ui'

interface Form {
  store: string
  date: string
  currency: Currency
  payment_method: PaymentMethod
  paid_from: string
  receipt_total: number | null
  items: FormItem[]
  warnings: string[]
  /** The money came back. Its amounts are typed and checked above zero, and saved below it. */
  refund: boolean
}

type Source = { receipt: Receipt } | { receipt?: undefined }

const newKey = () => crypto.randomUUID()

function emptyItem(currency: Currency): FormItem {
  return { key: newKey(), item: '', original_text: null, unit: 'pc', category: 'Other', ...lineNumbers({ quantity: 1, unit_price: null, line_total: null }, currency) }
}

function emptyForm(settings: Settings, today: string, places: SavingsPlace[]): Form {
  return { store: '', date: today, currency: settings.defaultCurrency, payment_method: settings.defaultPayment, paid_from: placeFor(settings.defaultPayment, places)?.id ?? 'everyday', receipt_total: null, items: [emptyItem(settings.defaultCurrency)], warnings: [], refund: false }
}

const asTyped = (amount: number | null, refund: boolean) => (refund && amount !== null ? 0 - amount : amount)

function formFromReceipt(r: Receipt, items: Item[]): Form {
  const refund = isRefund(items)
  return {
    store: r.store, date: r.date, currency: r.currency, payment_method: r.payment_method, paid_from: r.paid_from, receipt_total: asTyped(r.receipt_total, refund), warnings: [], refund,
    items: items.map((i) => ({
      key: i.id, item: i.item, original_text: i.original_text, unit: i.unit, category: i.category,
      ...lineNumbers({ quantity: i.quantity, unit_price: asTyped(i.unit_price, refund), line_total: asTyped(i.line_total, refund) }, r.currency),
    })),
  }
}

function formFromDraft(d: ParsedDraft, paid_from: string, today: string, settings: Settings): Form {
  const currency = d.currency ?? settings.defaultCurrency
  const refund = isRefund(d.items)
  return {
    store: d.store ?? '', date: d.date ?? today, currency, payment_method: d.payment_method ?? settings.defaultPayment, paid_from,
    receipt_total: asTyped(d.receipt_total, refund), warnings: d.warnings, refund,
    items: d.items.length === 0 ? [emptyItem(currency)] : d.items.map((i) => ({
      key: newKey(), item: i.item, original_text: i.original_text, unit: i.unit, category: i.category,
      ...lineNumbers({ quantity: i.quantity ?? 1, unit_price: asTyped(i.unit_price, refund), line_total: asTyped(i.line_total, refund) }, currency),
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
      item: i.item, original_text: i.original_text?.trim() || null, unit: i.unit, category: i.category,
      ...i.exact, line_total: i.exact.line_total === null ? null : roundMoney(i.exact.line_total, f.currency),
    })),
  }
}

/** Whether a line's numbers are fine as they are: a unit price can be rounded, like $0.42 for 12 at $5.00. A quantity of 0 is an error already. */
const fits = (i: DraftItem) => !i.quantity || (i.line_total !== null && i.unit_price === round2(i.line_total / i.quantity))

function Warnings({ label, messages, className }: { label: string; messages: string[]; className: string }) {
  if (messages.length === 0) return null
  return (
    <section aria-label={label} className={`${className} space-y-1 rounded-xl border border-line bg-surface p-3 text-sm text-text`}>
      {messages.map((m) => (
        <p key={m} className="flex gap-2"><AlertTriangle size={16} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" /><span className="min-w-0"><AmountText>{m}</AmountText></span></p>
      ))}
    </section>
  )
}

export function ReviewScreen() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const startState = location.state as { draft?: ParsedDraft; source?: ReceiptSource; from?: string; paid_from?: string; trip?: string; entry?: ReviewedEntry } | null
  const receiptId = params.get('receipt')
  const settings = useMemo(() => loadSettings(), [])
  const [source, setSource] = useState<Source | 'missing' | null>(null)
  const stillHere = useReviewedEntry(startState?.entry)
  const [form, setForm] = useState<Form | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [asking, setAsking] = useState<DueChange | null>(null)
  // A blank form doesn't open with a list of errors: they show once something has been typed.
  const [touched, setTouched] = useState(false)
  const [attached, setAttached] = useState<Blob | null>(null)
  const [attachError, setAttachError] = useState<string | null>(null)
  const itemNames = useLiveQuery(() => knownItemNames(), [], [])
  const stores = useLiveQuery(() => knownStores(), [], [])
  const [places, setPlaces] = useState<SavingsPlace[]>([])
  const [trips, setTrips] = useState<Trip[]>([])
  const [chosenTrip, setChosenTrip] = useState<string | null>(null) // null: as its day says

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const today = localDate()
      const [places, trips] = await Promise.all([listRecords('savings'), listRecords('trips')])
      let next: Source | 'missing'
      let nextForm: Form | null = null
      let nextTrip = startState?.trip ?? null
      if (receiptId) {
        const found = await getReceipt(receiptId)
        next = found ? { receipt: found.receipt } : 'missing'
        if (found) { nextForm = formFromReceipt(found.receipt, found.items); nextTrip = chosenFor(found.receipt, trips) }
      } else {
        next = {}
        nextForm = startState?.draft ? formFromDraft(startState.draft, startState.paid_from ?? 'everyday', today, settings) : emptyForm(settings, today, places)
      }
      if (!cancelled) {
        setPlaces(places)
        setTrips(trips)
        setChosenTrip(nextTrip)
        setSource(next)
        setForm(nextForm)
      }
    })()
    return () => {
      cancelled = true
    }
  // startState is the navigation state at arrival; it must not restart the form if the router re-renders
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [receiptId, settings])

  // Back to where the receipt was opened, with its filters and its place in the list. One opened by its address goes to History.
  const from = startState?.from ?? '/history'
  const leave = () => (location.key === 'default' ? navigate(from, { replace: true }) : navigate(-1))

  if (source === 'missing' || !stillHere)
    return (
      <Screen title="Review">
        <p className="text-muted">This entry isn't here any more.</p>
        <Link to="/" className={`${secondaryButton} mt-4`}>Back to Home</Link>
      </Screen>
    )
  if (!source || !form) return <Screen title="Review" />

  const existing = source.receipt
  // An edited USD receipt keeps the rate it was saved with; a new one takes today's rate from Settings.
  const usdRate = existing?.currency === 'USD' ? existing.fx_rate : settings.usdToIqd
  const completed = completeDraft(toDraft(form), { today: localDate(), currency: settings.defaultCurrency, payment_method: settings.defaultPayment })
  const errors = draftErrors(completed, { usdRateSet: usdRate !== null && usdRate > 0 })
  // A place that counts dollars needs the rate too, to know how many the dinars were.
  if (places.some((p) => p.id === form.paid_from && p.currency === 'USD') && !settings.usdToIqd && !errors.includes(RATE_MESSAGE)) errors.push(RATE_MESSAGE)
  const found = draftWarnings({ ...completed, items: completed.items.map((i) => (fits(i) ? { ...i, unit_price: null } : i)) })
  // "Line 2: …" is shown in that line, the rest below the total.
  const lineWarnings = (index: number) => found.filter((w) => w.startsWith(`Line ${index + 1}: `)).map((w) => w.replace(/^Line \d+: /, ''))
  const warnings = found.filter((w) => !/^Line \d+: /.test(w))
  const currency = completed.currency!
  const total = itemsTotal(completed.items, currency)
  const totalsOk = form.receipt_total !== null && totalsMatch(total, form.receipt_total, currency)

  const update = (patch: Partial<Form>) => { setTouched(true); setForm({ ...form, ...patch }) }
  const updateItem = (index: number, patch: Partial<FormItem>) =>
    update({ items: form.items.map((it, i) => (i === index ? { ...it, ...patch } : it)) })
  const { paid_from, refund } = form
  const trip = chosenTrip ?? (existing?.recurring_id ? '' : tripOf(completed.date!, trips))
  const hasPlaces = paid_from !== 'everyday' || places.some((p) => !p.archived)
  /** Paying by Qi Card takes the money from the place of that name, and the other way round. Both can be changed after. */
  const payBy = (payment_method: PaymentMethod) => {
    const before = placeFor(form.payment_method, places), now = placeFor(payment_method, places)
    update({ payment_method, paid_from: now?.id ?? (form.paid_from === before?.id ? 'everyday' : form.paid_from) })
  }
  const payFrom = (paid_from: string) => {
    const place = places.find((p) => p.id === paid_from)
    update({ paid_from, payment_method: (place && methodOf(place)) ?? form.payment_method })
  }
  const switchCurrency = (to: Currency) => update({ currency: to, items: form.items.map((it) => ({ ...it, ...lineNumbers(it.exact, to, it.leads) })) })

  async function save() {
    if (errors.length || saving) return
    setSaving(true)
    setSaveError(null)
    try {
      const saved = await savingReviewed(startState?.entry, () => saveReceipt(refund ? turnedRound(completed) : completed, {
        id: existing?.id,
        source: existing?.source ?? startState?.source ?? 'manual',
        fx_rate: currency === 'USD' ? usdRate! : 1,
        paid_from,
        trip,
        note: existing?.note,
        local_image: attached ?? (existing ? undefined : null),
      }))
      pushPending().catch(() => {})
      const note = await whyItStays({ before: existing && { table: 'receipts', row: existing }, after: { table: 'receipts', row: saved } })
      const toast = note ? { text: 'Saved', note } : 'Saved'
      if (existing) {
        toastOnNextScreen(toast)
        leave()
      } else navigate('/', { replace: true, state: { toast } }) // Back doesn't open what was just saved
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e))
      setSaving(false)
    }
  }

  async function attach(file: File | undefined) {
    if (!file) return
    setAttachError(null)
    if (file.type === 'application/pdf') {
      if (file.size > 10 * 1024 * 1024) return setAttachError('PDF is larger than 10 MB')
      return setAttached(file)
    }
    try {
      setAttached(await compressImage(file))
    } catch {
      setAttachError("Couldn't read that image")
    }
  }

  /** `dueAgain` answers the question that deleting a regular payment can lead to. */
  async function remove(dueAgain?: boolean) {
    if (saving) return
    setSaving(true)
    setAsking(null)
    setSaveError(null)
    try {
      const before = existing && (await getReceipt(existing.id))
      if (!before) return setSource('missing') // a sync has removed it meanwhile
      const { receipt, items } = before
      const change = await removeReceipt(receipt, dueAgain)
      if (change?.kind === 'ask') {
        setAsking(change)
        return setSaving(false)
      }
      pushPending().catch(() => {})
      const undo = () => undoRemove(before, change)
      const note = await whyItStays({ before: { table: 'receipts', row: receipt } })
      toastOnNextScreen({
        ...(change ? deletedPayment(change, localDate(), undo)
          : deletedWithUndo(`${receipt.store || items[0]?.item || 'Receipt'} · ${formatAmount(receipt.items_total, receipt.currency)}`, undo)),
        note,
      })
      leave()
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e))
      setSaving(false)
    }
  }

  /** "Line 2: line total is missing" → "Bread: line total is missing", for lines that have a name. */
  const named = (text: string) => text.replace(/^Line (\d+)/, (line, n) => completed.items[Number(n) - 1]?.item.trim() || line)

  return (
    <Screen title={existing ? 'Edit receipt' : 'Review'} back={existing && { to: from, label: from.startsWith('/history') ? 'History' : from.startsWith('/payments') ? 'Payments' : from.startsWith('/insights') ? 'Insights' : 'Home', go: leave }}
      action={existing && !touched && !attached && !refund && !existing.recurring_id && <BuyAgain receipt={existing} />}>
      {/* What the entry box couldn't read comes first: below the items it would be out of sight while Save works. */}
      <Warnings label="Not read" messages={form.warnings} className="mb-4" />
      <Attachment receipt={existing} attached={attached} />
      <label className={`${smallButton} mb-4 cursor-pointer`}>
        <Paperclip size={16} aria-hidden="true" /> Attach photo or PDF
        <input type="file" accept="image/*,application/pdf" className="sr-only" aria-label="Attach photo or PDF"
          onChange={(e) => { void attach(e.target.files?.[0]); e.target.value = '' }} />
      </label>
      {attachError && <p role="alert" className="mb-3 text-sm text-bad">{attachError}</p>}

      <div className="space-y-3">
        <Field label="Store">
          <input className={inputClass} list="store-names" value={form.store} placeholder="Store" autoCapitalize="words"
            onChange={(e) => update({ store: e.target.value })} />
        </Field>
        <div className="grid grid-cols-[1fr_7rem] gap-3">
          <Field label="Date">
            <input type="date" className={inputClass} value={form.date} onChange={(e) => update({ date: e.target.value })} />
          </Field>
          <Field label="Currency">
            <select className={selectClass} value={form.currency} onChange={(e) => switchCurrency(e.target.value as Currency)}>
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
        </div>
        <div className={hasPlaces ? 'grid grid-cols-2 gap-3' : ''}>
          <Field label="Payment">
            <select className={selectClass} value={form.payment_method} onChange={(e) => payBy(e.target.value as PaymentMethod)}>
              {PAYMENT_METHODS.map((p) => <option key={p} value={p}>{PAYMENT_METHOD_LABELS[p]}</option>)}
            </select>
          </Field>
          {hasPlaces && <PaidFromField places={places} value={form.paid_from} onChange={payFrom} refund={form.refund} />}
        </div>
        <TripField trips={trips} day={completed.date!} value={trip} onChange={(id) => { setTouched(true); setChosenTrip(id) }} />
      </div>

      <datalist id="store-names">{stores.map((s) => <option key={s} value={s} />)}</datalist>
      <datalist id="item-names">{itemNames.map((s) => <option key={s} value={s} />)}</datalist>

      <div className="mt-5 space-y-3">
        {form.items.map((it, i) => (
          <ItemRow key={it.key} index={i} value={it} currency={form.currency} itemNamesListId="item-names" warnings={lineWarnings(i)}
            onChange={(patch) => updateItem(i, patch)}
            onRemove={() => update({ items: form.items.filter((_, j) => j !== i) })} />
        ))}
        <button type="button" className={`${secondaryButton} w-full`} onClick={() => update({ items: [...form.items, emptyItem(form.currency)] })}>
          <Plus size={16} aria-hidden="true" />Add item
        </button>
      </div>

      <div className="mt-4 flex items-baseline justify-between gap-3 px-1">
        <span className="font-medium">{form.refund ? 'Money back' : 'Total'}</span>
        <span className="text-xl font-semibold"><Amount value={total} currency={currency} /></span>
      </div>
      {/* When the two differ, the warning below says so. */}
      {form.receipt_total !== null && totalsOk && (
        <p className="mt-1 px-1 text-right text-sm text-muted">
          <AmountText>{`Items ${formatAmount(total, currency)} · Receipt ${formatAmount(form.receipt_total, currency)} ✓`}</AmountText>
        </p>
      )}

      <label className="mt-1 flex min-h-11 items-center gap-3 px-1 text-sm">
        <input type="checkbox" className="h-5 w-5 accent-text" checked={form.refund} onChange={(e) => update({ refund: e.target.checked })} />
        Refund: I got this money back
      </label>

      <Warnings label="Warnings" messages={warnings} className="mt-3" />
      {errors.length > 0 && (touched || !!existing || !!startState?.draft?.items.length) && (
        <section aria-label="Before you can save" className="mt-3 space-y-1 rounded-xl border border-line bg-surface p-3 text-sm text-text">
          {errors.map((e) => (
            <p key={e} className="flex gap-2"><CircleX size={16} className="mt-0.5 shrink-0 text-bad" aria-hidden="true" /><span className="min-w-0">{named(e)}</span></p>
          ))}
        </section>
      )}
      {saveError && <p role="alert" className="mt-3 text-sm text-bad">{saveError}</p>}

      {existing && (
        <button type="button" className={`${dangerButton} mt-5 w-full`} disabled={saving} onClick={() => void remove()}>
          <Trash2 size={16} aria-hidden="true" />Delete receipt
        </button>
      )}
      {asking && <DueAgainSheet change={asking} onAnswer={(dueAgain) => void remove(dueAgain)} onClose={() => setAsking(null)} />}

      <div className="action-bar -mx-4 mt-5 flex gap-3 bg-bg px-4 py-3">
        <button type="button" className={`${secondaryButton} flex-1`} onClick={() => (existing ? leave() : navigate('/', { replace: true }))}>
          {existing ? 'Cancel' : 'Discard'}
        </button>
        <button type="button" className={`${primaryButton} flex-[2]`} disabled={errors.length > 0 || saving} onClick={() => void save()}>
          Save
        </button>
      </div>
    </Screen>
  )
}

/** The receipt image or PDF being reviewed. Tapping an image opens it full size. */
function Attachment({ receipt, attached }: { receipt?: Receipt; attached: Blob | null }) {
  const blob = attached ?? receipt?.local_image ?? null
  const mime = blob?.type ?? ''
  const url = useObjectUrl(blob)
  const [open, setOpen] = useState(false)

  if (!url) {
    if (!attached && receipt?.receipt_image)
      return (
        <a href={receipt.receipt_image} target="_blank" rel="noreferrer" className={`${smallButton} mb-4`}>
          <ImageIcon size={16} aria-hidden="true" /> Receipt image
        </a>
      )
    return null
  }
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
