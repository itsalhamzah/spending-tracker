import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronRight } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { shortDate } from '../../domain/dates'
import { pastPayments } from '../../money/past-payments'
import { smallButton } from './ui'

/** The way from a payment's form to what was paid before. Off while something is typed, which would be lost. */
export function PastPaymentsButton({ paymentId, today, disabled }: { paymentId: string; today: string; disabled: boolean }) {
  const navigate = useNavigate()
  const paid = useLiveQuery(() => pastPayments(paymentId), [paymentId])
  const count = paid?.length
  return (
    <button type="button" className={`${smallButton} mb-4 w-full`} disabled={disabled} onClick={() => navigate(`/payments/${paymentId}`)}>
      <span>Past payments</span>
      <span className="min-w-0 flex-1 truncate text-right font-normal text-muted">
        {paid && (count ? `${count}, last on ${shortDate(paid[0].date, today)}` : 'None yet')}
      </span>
      <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden="true" />
    </button>
  )
}
