import { useEffect, useRef, useState } from 'react'
import { formatForInput, parseAmount, toIqd } from '../../domain/money'
import { useRested } from '../../hooks/useRested'
import { isFar, meantDinars, priceOf, rateSet, rateToOffer } from '../../money/exchange'
import type { MoveInput } from '../../money/moves'

const LEAVING_MS = 300

export type Exchange = ReturnType<typeof useExchange>

/**
 * The dinars of a move to or from a dollar place, for both forms that move money. They follow the dollars typed (`dollarText`) at
 * the rate in Settings until he changes them; from then on they are his.
 */
export function useExchange(dollarText: string, usdToIqd: number | null) {
  const [typed, setTyped] = useState<string | null>(null) // null while they follow
  const [kept, setKept] = useState<number | null>(null) // a far-off price he said is right
  const [ticked, setTicked] = useState<number | null>(null) // the rate he wants from now on: another price needs another tick
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(leaving.current), [])

  const set = rateSet(usdToIqd)
  const amount = parseAmount(dollarText.replace(/\.$/, ''), 'USD') // "12." is on its way to 12.50
  const dollars = amount !== null && amount > 0 ? amount : null
  const worth = dollars !== null && set !== null ? toIqd(dollars, 'USD', set) : null
  const text = typed ?? (worth === null ? '' : formatForInput(worth, 'IQD'))
  const iqd = parseAmount(text, 'IQD')
  const price = dollars !== null && iqd !== null && iqd > 0 ? priceOf(dollars, typed === null ? undefined : iqd, usdToIqd) : null
  const far = price !== null && price !== kept && isFar(price, usdToIqd)
  const rested = useRested(`${dollarText}/${text}`)
  const offered = price === null || far ? null : rateToOffer(price, usdToIqd)
  const wanted = offered !== null && ticked === offered

  function type(next: string) {
    clearTimeout(leaving.current)
    setTyped(next)
  }

  return {
    text, type, touched: typed !== null,
    /**
     * Left empty, they follow the dollars again. Not at once: the tap that takes the focus away becomes a click only after that, and
     * would add a figure he hasn't seen, or put zeros behind it.
     */
    leave: () => { if (typed === '') leaving.current = setTimeout(() => setTyped((now) => now || null), LEAVING_MS) },
    /** Back in the empty field in that moment, it stays empty for him to type in. */
    enter: () => clearTimeout(leaving.current),
    reset: () => { clearTimeout(leaving.current); setTyped(null); setKept(null); setTicked(null) },
    /** What to show as the price: that of the figures, or before there are any, the rate in Settings. */
    price: price ?? (typed === null ? set : null),
    /** Asked before the move can be added. */
    question: far && rested ? { iqd: iqd!, dollars: dollars!, meant: meantDinars(dollars!, iqd!, usdToIqd), keep: () => setKept(price) } : null,
    /** A rate worth keeping for everything else, and whether he wants that. */
    offered, ticked: wanted,
    tick: (on: boolean) => setTicked(on ? offered : null),
    ready: price !== null && !far,
    /** For recordMove. */
    input: { iqd: typed === null ? undefined : iqd ?? undefined, newRate: wanted ? offered : undefined } satisfies Partial<MoveInput>,
  }
}
