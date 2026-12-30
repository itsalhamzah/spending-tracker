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

test('a note says which payment it is, in the calendar and the email', () => {
  const plan = rec({ name: 'Cellular plan', amount: 30000, next_due: '2026-12-02', note: 'Asiacell' })
  expect(R.eventSpec(plan, '2026-12-01').title).toBe('Pay Cellular plan (Asiacell) — 30,000 IQD')
  expect(R.dueDigest([plan], '2026-12-01').subject).toBe('Due soon: Cellular plan (Asiacell) 30,000 IQD tomorrow')
  expect(R.dueDigest([plan, rec({ note: '' })], '2026-12-01').body).toMatch(/^Cellular plan \(Asiacell\) — 30,000 IQD — due Wed 2 Dec \(tomorrow\)\nInternet — /)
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

test('withoutBlocking logs the failure', () => {
  const logged: string[] = []
  R.withoutBlocking(() => { throw new Error('quota') }, (m: string) => logged.push(m))
  expect(logged).toEqual(['Reminder sync failed: quota'])
})

test('scan window covers far-off next_due dates', () => {
  const now = Date.UTC(2026, 11, 1)
  const w = R.reminderScanWindow_([rec({ next_due: '2029-12-01' }), rec({ next_due: '2024-12-01' }), rec({ next_due: '2020-01-01', active: false })], now)
  expect(w.to.getTime()).toBeGreaterThan(new Date('2029-12-01T09:00:00+03:00').getTime())
  expect(w.from.getTime()).toBeLessThan(new Date('2024-12-01T09:00:00+03:00').getTime())
  expect(w.from.getTime()).toBeGreaterThan(new Date('2020-01-01T00:00:00Z').getTime())
  const plain = R.reminderScanWindow_([], now)
  expect(plain.from.getTime()).toBe(now - 366 * 86400000)
  expect(plain.to.getTime()).toBe(now + 731 * 86400000)
})

test('events of unreadable rows are never deleted', () => {
  expect(R.reminderIdsToDelete_(['a', 'b', 'c'], ['a'], ['b'])).toEqual(['c'])
})

test('reminders are rewritten only when they differ', () => {
  expect(R.reminderNeedsRewrite_([0, 4320], [4320, 0])).toBe(false)
  expect(R.reminderNeedsRewrite_([10], [4320, 0])).toBe(true)
  expect(R.reminderNeedsRewrite_([], [4320, 0])).toBe(true)
})

test('reminderEmail reports a calendar failure', () => {
  const digest = { subject: 'Due soon: 2 payments', body: 'lines' }
  expect(R.reminderEmail_(null, { ok: true })).toBeNull()
  expect(R.reminderEmail_(digest, { ok: true })).toEqual(digest)
  expect(R.reminderEmail_(digest, { ok: false, message: 'denied' }).body).toBe('Calendar reminders could not be updated: denied\n\nlines')
  expect(R.reminderEmail_(null, { ok: false, message: 'denied' }).body).toBe('Calendar reminders could not be updated: denied')
  // The monthly copy says so too when it fails.
  const noCopy = { ok: false, message: 'Drive is full' }
  expect(R.reminderEmail_(null, { ok: true }, { ok: true })).toBeNull()
  expect(R.reminderEmail_(null, { ok: true }, noCopy)).toEqual({
    subject: 'Spending Tracker: no monthly copy', body: 'The monthly copy of your Sheet could not be made: Drive is full\nIt will be tried again tomorrow.',
  })
  expect(R.reminderEmail_(digest, { ok: false, message: 'denied' }, noCopy).body)
    .toBe('Calendar reminders could not be updated: denied\n\nThe monthly copy of your Sheet could not be made: Drive is full\nIt will be tried again tomorrow.\n\nlines')
})

test('setupReminders_ installs the daily trigger even when the calendar fails', () => {
  const g = globalThis as Record<string, unknown>
  const created: string[] = []
  const builder = { timeBased: () => builder, atHour: () => builder, everyDays: () => builder, inTimezone: () => builder, create: () => created.push('dailyCheck') }
  g.ScriptApp = { getProjectTriggers: () => [], newTrigger: () => builder }
  g.PropertiesService = { getScriptProperties: () => ({ getProperty: () => null, setProperty: () => {} }) }
  g.CalendarApp = { createCalendar: () => { throw new Error('Calendar denied') }, getCalendarById: () => null }
  try {
    expect(() => R.setupReminders_()).toThrow('Calendar denied')
    expect(created).toEqual(['dailyCheck'])
  } finally {
    delete g.ScriptApp; delete g.PropertiesService; delete g.CalendarApp
  }
})

test('setupReminders_ still creates the calendar when the trigger cannot be installed', () => {
  const g = globalThis as Record<string, unknown>
  const made: string[] = []
  g.ScriptApp = { getProjectTriggers: () => { throw new Error('Trigger denied') } }
  g.PropertiesService = { getScriptProperties: () => ({ getProperty: () => null, setProperty: () => {} }) }
  g.CalendarApp = { createCalendar: () => { made.push('Money'); return { getId: () => 'cal1' } }, getCalendarById: () => null }
  try {
    expect(() => R.setupReminders_()).toThrow('Trigger denied')
    expect(made).toEqual(['Money'])
  } finally {
    delete g.ScriptApp; delete g.PropertiesService; delete g.CalendarApp
  }
})
