import type { PaymentMethod, SavingsPlace } from '../domain/types'

/** How each way of paying is found in the name of a savings place. "Card" only when that is the whole name: "QI Card" is Qi. */
const METHOD_NAMES: [PaymentMethod, RegExp][] = [
  ['qi', /(?:^| )qi(?: ?card)?(?: |$)/],
  ['fib', /(?:^| )fib(?: |$)/],
  ['zaincash', /(?:^| )zain ?cash(?: |$)/],
  ['card', /^(?:my )?(?:bank |debit |credit |visa |master )?card$/],
]
const plain = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** The way of paying that a place stands for: Qi Card for the place "QI Card", none for "Safe". */
export const methodOf = (place: SavingsPlace): PaymentMethod | null => METHOD_NAMES.find(([, name]) => name.test(plain(place.name)))?.[0] ?? null

/** The place whose money a way of paying takes. Null when there is none, or more than one: then it isn't guessed. */
export function placeFor(method: PaymentMethod | null, places: SavingsPlace[]): SavingsPlace | null {
  const found = method === null ? [] : places.filter((p) => !p.archived && methodOf(p) === method)
  return found.length === 1 ? found[0] : null
}

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Takes "from Safe" out of the text when Safe is one of his places: that is where the money was, not a shop. */
export function takePlace(text: string, places: SavingsPlace[]): { text: string; place: SavingsPlace | null } {
  const named = places.filter((p) => !p.archived && p.name.trim()).sort((a, b) => b.name.length - a.name.length)
  for (const place of named) {
    const name = place.name.trim().split(/\s+/).map(escaped).join('\\s+')
    const said = new RegExp(`(?<![\\p{L}\\p{N}])(?:from|out of)\\s+(?:my\\s+|the\\s+)?${name}(?![\\p{L}\\p{N}])`, 'iu').exec(text)
    if (said) return { text: `${text.slice(0, said.index)}${text.slice(said.index + said[0].length).replace(/^ /, '')}`, place }
  }
  return { text, place: null }
}
