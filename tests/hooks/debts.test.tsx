import 'fake-indexeddb/auto'
import { render, screen } from '@testing-library/react'
import { beforeEach, test } from 'vitest'
import { db } from '../../src/db/db'
import { useBalances } from '../../src/hooks/useBalances'
import { usePendingCount } from '../../src/hooks/usePendingCount'
import { recordDebt } from '../../src/money/debts'

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
})

function Show() {
  const b = useBalances()
  return <p>{`${b?.everyday} ${b?.owedToYou} ${b?.youOwe} ${usePendingCount()}`}</p>
}

test('a new debt reaches the balances and the count of entries waiting to sync', async () => {
  render(<Show />)
  await screen.findByText('0 0 0 0')
  await recordDebt({ date: '2026-12-01', person: 'Ali', type: 'lent', amount: 20000, currency: 'IQD', due: null, paid_from: 'everyday', note: '', usdToIqd: null })
  await screen.findByText('-20000 20000 0 1')
})
