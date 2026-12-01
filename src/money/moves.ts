import { saveRecord } from '../db/records'
import { toIqd } from '../domain/money'
import type { Move, MoveType, SavingsPlace } from '../domain/types'

export const RATE_MESSAGE = 'Set the USD → IQD rate in Settings first'

export interface MoveInput {
  type: MoveType
  place: SavingsPlace
  /** In the place's own currency. For 'update' it may be negative. */
  amount: number
  note: string
  usdToIqd: number | null
  date: string
}

/** The one place a savings move is written: works out the rate and the IQD value, and saves it. */
export async function recordMove({ type, place, amount, note, usdToIqd, date }: MoveInput): Promise<Move> {
  if (place.currency === 'USD' && (usdToIqd === null || usdToIqd <= 0)) throw new Error(RATE_MESSAGE)
  const fx = place.currency === 'USD' ? (usdToIqd ?? 1) : 1
  return saveRecord('moves', {
    date, type, savings_id: place.id, amount, currency: place.currency, fx_rate: fx,
    amount_iqd: toIqd(amount, place.currency, fx), note: note.trim(),
  })
}
