import type { ParsedDraft } from '../../domain/types'
import { nearShop, type Shop } from '../../entry/nearShop'
import { typeEntry } from './entry-draft'

/** Offers the shop that a misspelled one is close to. Only a tap puts it in the text. */
export function DidYouMean({ text, draft, shops }: { text: string; draft: ParsedDraft; shops: Shop[] }) {
  const near = nearShop(text, draft, shops)
  if (!near) return null
  return (
    <button type="button" className="-my-1.5 block min-h-11 max-w-full text-left text-sm break-words text-muted active:text-text" onClick={() => typeEntry(near.text)}>
      Did you mean <span className="text-text underline underline-offset-2">{near.name}</span>?
    </button>
  )
}
