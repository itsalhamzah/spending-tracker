import { saveRecord } from '../db/records'
import { toIqd } from '../domain/money'
import type { Move, MoveType, SavingsPlace } from '../domain/types'
import { saveSettings } from '../settings'
import { priceOf } from './exchange'

export const RATE_MESSAGE = 'Set the USD → IQD rate in Settings first'

export interface MoveInput {
  type: MoveType
  place: SavingsPlace
  /** In the place's own currency. For 'update' it may be negative. */
  amount: number
  note: string
  usdToIqd: number | null
  date: string
  /** For a dollar place: the dinars that really changed hands. Without them it is what the rate in Settings makes of the amount. */
  iqd?: number
  /** The rate for Settings from now on, when he wants the price he paid to be it. Undoing the move leaves it. */
  newRate?: number
}

/** The one place a savings move is written: works out the rate and the IQD value, and saves it. */
export async function recordMove({ type, place, amount, note, usdToIqd, date, iqd, newRate }: MoveInput): Promise<Move> {
  const dollars = place.currency === 'USD'
  if (dollars && iqd !== undefined && !(iqd > 0 && amount > 0)) throw new Error('Check the amount')
  const fx = dollars ? priceOf(amount, iqd, usdToIqd) : 1
  if (fx === null) throw new Error(RATE_MESSAGE)
  const saved = await saveRecord('moves', {
    date, type, savings_id: place.id, amount, currency: place.currency, fx_rate: fx,
    amount_iqd: toIqd(amount, place.currency, fx), note: note.trim(),
  })
  if (newRate !== undefined) saveSettings({ usdToIqd: newRate })
  return saved
}
