import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getReceipt } from '../../db/repo'
import type { Receipt } from '../../domain/types'
import { useCategories } from '../../hooks/useCategories'
import { useSettings } from '../../hooks/useSettings'
import { useToday } from '../../hooks/useToday'
import { forReview, isSame, writtenOut } from './buy-again'
import { entryDraft, setEntry } from './entry-draft'
import { readEntry, recall } from './QuickEntry'
import { showToast } from './toast-store'
import { smallButton } from './ui'

/** Puts what is on an old receipt into the entry box on Home. With text in the box already, or when it can't be written there, a new receipt opens in Review. */
export function BuyAgain({ receipt }: { receipt: Receipt }) {
  const navigate = useNavigate()
  const settings = useSettings()
  const today = useToday()
  const categories = useCategories()
  const [busy, setBusy] = useState(false)

  async function again() {
    setBusy(true)
    try {
      const [bought, known] = await Promise.all([getReceipt(receipt.id), recall()])
      if (!bought) throw new Error("This entry isn't here any more.")
      const written = entryDraft().text.trim() ? undefined
        : writtenOut(bought, known.places).find((entry) => isSame(readEntry(entry, known, settings, today, categories), bought, known.places, today))
      if (written) {
        setEntry(written)
        navigate('/')
      } else navigate('/review', { state: forReview(bought, known.places, today) })
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Something went wrong')
      setBusy(false)
    }
  }
  return <button type="button" className={`${smallButton} shrink-0`} disabled={busy} onClick={() => void again()}>Buy again</button>
}
