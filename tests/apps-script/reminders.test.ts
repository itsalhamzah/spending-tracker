import { createRequire } from 'node:module'
import { expect, test } from 'vitest'

const R = createRequire(import.meta.url)('../../apps-script/Reminders.js')

function rec(over: Record<string, unknown> = {}) {
  return {
    id: 'r1', name: 'Internet', category: 'Bills', amount: 25000, varies: false, currency: 'IQD',
    every_months: 1, due_day: 4, next_due: '2026-12-04', pay_from: 'Cash', active: true,
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', ...over,
  }
}

test('eventSpec', () => {
  expect(R.eventSpec(rec({ name: 'Internet', amount: 25000, next_due: '2026-12-04' }), '2026-12-01'))
    .toEqual({ title: 'Pay Internet — 25,000 IQD', date: '2026-12-04', reminders: [4320, 0] })
  expect(R.eventSpec(rec({ name: 'Netflix', amount: 12.5, currency: 'USD' }), '2026-12-01').title).toBe('Pay Netflix — $12.50')
  expect(R.eventSpec(rec({ active: false }), '2026-12-01')).toBeNull()
})

test('dueDigest', () => {
  expect(R.dueDigest([rec({ next_due: '2026-12-10' })], '2026-12-01')).toBeNull()
  expect(R.dueDigest([rec({ next_due: '2026-12-02', active: false })], '2026-12-01')).toBeNull()
  const one = R.dueDigest([rec({ name: 'Internet', amount: 25000, next_due: '2026-12-04' })], '2026-12-01')
  expect(one.subject).toBe('Due soon: Internet 25,000 IQD in 3 days')
  expect(one.body).toContain('Internet — 25,000 IQD — due Fri 4 Dec (in 3 days)')
  expect(one.body).toContain('https://itsalhamzah.github.io/spending-tracker/')
  const many = R.dueDigest([rec({ next_due: '2026-11-29' }), rec({ next_due: '2026-12-01' }), rec({ next_due: '2026-12-02' })], '2026-12-01')
  expect(many.subject).toBe('Due soon: 3 payments')
  expect(many.body.indexOf('overdue by 2 days')).toBeLessThan(many.body.indexOf('today'))
})

test('due wording for single payments', () => {
  const s = (d: string) => R.dueDigest([rec({ next_due: d })], '2026-12-01').subject
  expect(s('2026-12-01')).toBe('Due soon: Internet 25,000 IQD today')
  expect(s('2026-12-02')).toBe('Due soon: Internet 25,000 IQD tomorrow')
  expect(s('2026-11-30')).toBe('Due soon: Internet 25,000 IQD overdue by 1 day')
  expect(s('2026-11-29')).toBe('Due soon: Internet 25,000 IQD overdue by 2 days')
})

test('withoutBlocking never throws', () => {
  expect(R.withoutBlocking(() => { throw new Error('Calendar permission needed') })).toEqual({ ok: false, message: 'Calendar permission needed' })
  expect(R.withoutBlocking(() => {})).toEqual({ ok: true })
})
