import { db } from '../db/db'
import type { Receipt } from '../domain/types'

/**
 * The receipts of one regular payment, newest first. There is no index for them: the whole table is read, as History does,
 * which stays quick after decades.
 */
export async function pastPayments(paymentId: string): Promise<Receipt[]> {
  const paid = (await db.receipts.toArray()).filter((r) => r.recurring_id === paymentId && !r.deleted)
  return paid.sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at))
}
