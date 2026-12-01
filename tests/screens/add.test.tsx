import 'fake-indexeddb/auto'
import { screen } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveReceipt } from '../../src/db/repo'
import { completeDraft } from '../../src/domain/validate'
import { renderAt, sampleDraft } from './helpers'

const online = (value: boolean) => Object.defineProperty(navigator, 'onLine', { value, configurable: true })

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.clearAllMocks()
  online(true)
})

test('Add screen shows how many entries wait to sync', async () => {
  await saveReceipt(completeDraft(sampleDraft(), { today: '2026-11-30', currency: 'IQD', payment_method: 'cash' }), { source: 'manual', fx_rate: 1 })
  renderAt('/add')
  expect(await screen.findByText('1 waiting to sync')).toBeInTheDocument()
})

test('an Offline badge shows when there is no connection', async () => {
  online(false)
  renderAt('/add')
  expect(await screen.findByText('Offline')).toBeInTheDocument()
})
