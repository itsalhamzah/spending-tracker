import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, test } from 'vitest'
import { copyDue, oldestEntry } from '../../src/backup/copy-due'
import { db } from '../../src/db/db'
import { deleteRecord, saveRecord } from '../../src/db/records'

const TODAY = '2026-12-30'

describe('copyDue', () => {
  test('90 days after the last one', () => {
    expect(copyDue({ copySavedOn: '2026-10-02' }, null, TODAY)).toBeNull() // 89
    expect(copyDue({ copySavedOn: '2026-10-01' }, null, TODAY)).toEqual({ days: 90 })
    expect(copyDue({ copySavedOn: TODAY }, '2020-01-01', TODAY)).toBeNull()
  })
  test('without one, when the oldest entry is 30 days old', () => {
    expect(copyDue({}, null, TODAY)).toBeNull()
    expect(copyDue({}, '2026-12-01', TODAY)).toBeNull() // 29
    expect(copyDue({}, '2026-11-30', TODAY)).toEqual({ days: null })
  })
  test('not before the day it was put off to', () => {
    expect(copyDue({ copyLater: '2026-12-31' }, '2026-01-01', TODAY)).toBeNull()
    expect(copyDue({ copyLater: TODAY }, '2026-01-01', TODAY)).toEqual({ days: null })
    expect(copyDue({ copySavedOn: '2026-01-01', copyLater: '2026-12-31' }, null, TODAY)).toBeNull()
  })
})

describe('oldestEntry', () => {
  beforeEach(async () => {
    await db.delete()
    await db.open()
  })
  const income = (date: string) => saveRecord('income', { date, amount: 1000, currency: 'IQD', fx_rate: 1, amount_iqd: 1000, note: '' })

  test('looks at everything with a day, and not at what was deleted', async () => {
    expect(await oldestEntry()).toBeNull()
    await income('2026-12-05')
    const first = await income('2026-11-01')
    await saveRecord('moves', { date: '2026-11-20', type: 'update', savings_id: null, amount: 0, currency: 'IQD', fx_rate: 1, amount_iqd: 0, note: '' })
    expect(await oldestEntry()).toBe('2026-11-01')
    await deleteRecord('income', first.id)
    expect(await oldestEntry()).toBe('2026-11-20')
  })
})
