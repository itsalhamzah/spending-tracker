import { createRequire } from 'node:module'
import { beforeEach, describe, expect, test } from 'vitest'
import { Google } from './google'

const Q = createRequire(import.meta.url)('../../apps-script/Quiet.js')
const LINK = 'https://itsalhamzah.github.io/spending-tracker/'
const HELP = 'Open the app and type what you remember, or count your cash and let the difference show as Unexplained.\nEntries that are still waiting on the phone don\'t show here.'

let google: Google
const call = async (action: string, data?: object) => JSON.parse(await (await google.fetch('', { body: JSON.stringify({ token: 'secret', action, data }) })).text())
beforeEach(async () => {
  google = new Google()
  await call('pull') // makes the tabs
  google.props.LAST_BACKUP = '9999-01-01' // no copies here
})

let made = 0
const stamps = (at: string) => ({ created_at: new Date(at).toISOString(), updated_at: new Date(at).toISOString() })
const money = { amount: 1000, currency: 'IQD', fx_rate: 1, amount_iqd: 1000, note: '' }
/** A purchase made at this moment, for this day. */
async function bought(at: string, date = at.slice(0, 10), over: object = {}) {
  const id = `r${++made}`
  const receipt = { id, date, store: 'Mazi', currency: 'IQD', fx_rate: 1, payment_method: 'cash', items_total: 1000, receipt_total: null, source: 'text', receipt_image: null, note: '', paid_from: 'everyday', recurring_id: null, ...stamps(at), ...over }
  expect(await call('upsertReceipts', { receipts: [{ receipt, items: [] }] })).toMatchObject({ ok: true })
  return id
}
async function record(tab: string, at: string, over: object = {}) {
  const id = `x${++made}`
  expect(await call('saveRecords', { tab, records: [{ id, date: at.slice(0, 10), ...money, ...stamps(at), ...over }] })).toMatchObject({ ok: true })
  return id
}
const payment = (next_due: string) => record('Recurring', '2026-11-01T09:00:00+03:00', { name: 'Internet', category: 'Bills', varies: false, every_months: 1, due_day: 5, next_due, pay_from: 'everyday', active: true })

const at = (moment: string) => { google.now = new Date(moment); google.dailyCheck() }
const on = (day: string) => at(`${day}T08:00:00+03:00`)
const plus = (day: string, n: number) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10)
/** Runs the check every morning of these days after `from` and says on which of them an email went out. */
function mornings(from: string, days: number[]) {
  return days.filter((n) => {
    const before = google.mail.length
    on(plus(from, n))
    return google.mail.length > before
  })
}
const upTo = (n: number, first = 0) => Array.from({ length: n - first + 1 }, (_, i) => first + i)
const LAST = '2026-12-26' // a Saturday
const evening = `${LAST}T21:00:00+03:00`

describe('when a note goes out', () => {
  test('after 3, 10 and 30 days, and then never again in a year of silence', async () => {
    await bought(evening)
    expect(mornings(LAST, upTo(400))).toEqual([3, 10, 30])
  })

  test('the words, with the year only when it is another one', async () => {
    await bought(evening)
    mornings(LAST, upTo(10))
    expect(google.mail).toEqual([
      { subject: 'Nothing added since Sat 26 Dec', body: `${HELP}\n\n${LINK}` },
      { subject: 'Nothing added since Sat 26 Dec 2026', body: `${HELP}\n\n${LINK}` },
    ])
  })

  test('something added in between starts it again', async () => {
    await bought(evening)
    expect(mornings(LAST, upTo(5))).toEqual([3])
    await bought('2026-12-31T12:00:00+03:00', '2026-12-28') // catching up: it counts on the day it was added
    expect(mornings('2026-12-31', upTo(40, 1))).toEqual([3, 10, 30])
    await bought('2027-02-10T12:00:00+03:00')
    expect(mornings('2027-02-10', upTo(40, 1))).toEqual([3, 10, 30])
  })

  test('a missed check only delays it, and several missed ones make one note', async () => {
    await bought(evening)
    expect(mornings(LAST, [0, 1, 2, 4, 5, 9, 12, 13, 29, 45, 46])).toEqual([4, 12, 45])
    google.props = { ...google.props, QUIET_NOTE_SENT: '' }
    google.mail = []
    expect(mornings(LAST, [200, 201])).toEqual([200])
  })

  test('two checks on one day send one note', async () => {
    await bought(evening)
    on(plus(LAST, 3)); on(plus(LAST, 3)); at(`${plus(LAST, 3)}T23:30:00+03:00`)
    expect(google.mail).toHaveLength(1)
  })

  test('a note that could not be sent is tried again the next day', async () => {
    await bought(evening)
    google.mailFails = 'Service invoked too many times'
    expect(() => on(plus(LAST, 3))).toThrow('too many times')
    google.mailFails = null
    expect(mornings(LAST, [4, 5])).toEqual([4])
  })

  test('taking the newest entry out again brings no second note for the same silence', async () => {
    await bought(evening)
    expect(mornings(LAST, upTo(3))).toEqual([3])
    const slip = await bought('2026-12-30T12:00:00+03:00')
    expect(mornings('2026-12-30', upTo(3, 1))).toEqual([3])
    await call('deleteReceipts', { ids: [slip] })
    expect(mornings(LAST, [8, 9, 10, 11])).toEqual([10])
  })

  test('nothing at all while the Sheet is empty, also with payments and savings places in it', async () => {
    expect(mornings(LAST, [0, 3, 10, 30, 400])).toEqual([])
    await payment('2028-12-05')
    await record('Savings', '2026-11-01T09:00:00+03:00', { name: 'Bank', goal: null, archived: false })
    await call('pull', { nothingUntil: '2026-12-30' })
    expect(mornings(LAST, [31, 60])).toEqual([])
    expect(google.props.QUIET_NOTE_SENT).toBeUndefined()
  })
})

describe('what counts as the newest entry', () => {
  test('money received, a move, a debt or a payment marked Paid as much as a purchase', async () => {
    const later = '2026-12-29T09:00:00+03:00'
    for (const add of [
      () => record('Income', later), () => record('Moves', later, { type: 'update', savings_id: null }),
      () => record('Debts', later, { person: 'Ali', type: 'lent', due: null, paid_from: 'everyday', let_go: false }),
      () => bought(later, undefined, { source: 'recurring', recurring_id: 'x1' }),
    ]) {
      for (const tab of ['Receipts', 'Income', 'Moves', 'Debts']) google.tab(tab).rows.length = 1
      delete google.props.QUIET_NOTE_SENT
      await bought(evening)
      await add()
      expect(mornings(LAST, upTo(9, 4))).toEqual([6])
      expect(google.mail.at(-1)!.subject).toBe('Nothing added since Tue 29 Dec 2026')
    }
  })

  test('the day turns at midnight in Baghdad', async () => {
    const id = await bought('2026-12-25T23:59:59+03:00', '2026-12-25')
    google.type('Receipts', id, 'created_at', '2026-12-25T20:59:59.000Z')
    on('2026-12-28')
    expect(google.mail.map((m) => m.subject)).toEqual(['Nothing added since Fri 25 Dec'])
    google.mail = []
    google.type('Receipts', id, 'created_at', '2026-12-25T21:00:00.000Z') // one second later it is the 26th there
    on('2026-12-28')
    expect(google.mail).toEqual([])
    at('2026-12-28T23:59:00+03:00')
    expect(google.mail).toEqual([])
    at('2026-12-29T00:01:00+03:00')
    expect(google.mail.map((m) => m.subject)).toEqual(['Nothing added since Sat 26 Dec'])
  })

  test('a real date cell is read as well', async () => {
    const id = await bought('2026-12-01T09:00:00+03:00')
    google.type('Receipts', id, 'created_at', new Date(evening))
    expect(mornings(LAST, upTo(3, 1))).toEqual([3])
  })

  test('a row without a readable created_at counts by its date, and a row with neither not at all', async () => {
    const id = await bought('2026-12-01T09:00:00+03:00', LAST)
    for (const cell of ['', 'yesterday', '26/12/2026', 5, new Date(NaN)]) {
      delete google.props.QUIET_NOTE_SENT
      google.mail = []
      google.type('Receipts', id, 'created_at', cell)
      google.type('Receipts', id, 'date', new Date(`${LAST}T00:00:00+03:00`))
      expect(mornings(LAST, upTo(4))).toEqual([3])
      expect(google.mail[0].subject).toBe('Nothing added since Sat 26 Dec')
    }
    google.type('Receipts', id, 'date', 'soon')
    delete google.props.QUIET_NOTE_SENT
    expect(mornings(LAST, [3, 10, 30])).toEqual([])
  })

  test('a moment still to come, from a clock that was wrong, does not keep it quiet for years', async () => {
    await bought(evening)
    await bought('2062-01-01T09:00:00+03:00')
    expect(mornings(LAST, upTo(30))).toEqual([3, 10, 30])
    expect(Q.newestMoment([['2062-01-01T09:00:00Z', '2026-12-26']], Date.parse('2026-12-30'))).toBe(Date.parse('2026-12-26'))
    expect(Q.newestMoment([], 0)).toBeNull()
  })
})

describe('the other emails', () => {
  test('a payment due the same day keeps its email as it is, with the note below it', async () => {
    const compare = async (quiet: boolean) => {
      google = new Google()
      await call('pull')
      google.props.LAST_BACKUP = '9999-01-01'
      await payment('2026-12-31')
      if (quiet) await bought(evening)
      on('2026-12-29')
      return google.mail
    }
    const [plain] = await compare(false)
    expect(plain).toEqual({ subject: 'Due soon: Internet 1,000 IQD in 2 days', body: `Internet — 1,000 IQD — due Thu 31 Dec (in 2 days)\n\n${LINK}` })
    expect(await compare(true)).toEqual([{ subject: plain.subject, body: `${plain.body}\n\nNothing added since Sat 26 Dec.\n${HELP}` }])
    expect(google.props.QUIET_NOTE_SENT).toBe('2026-12-26 3')
    // The next day the payment is still due, and its email is the same as without a note again.
    on('2026-12-30')
    expect(google.mail[1]).toEqual({ subject: 'Due soon: Internet 1,000 IQD tomorrow', body: `Internet — 1,000 IQD — due Thu 31 Dec (tomorrow)\n\n${LINK}` })
  })

  test('an email about a failed copy takes the note along, with the link that it lacks', async () => {
    await bought(evening)
    delete google.props.LAST_BACKUP
    google.copyFails = 'Drive is full'
    on('2026-12-29')
    expect(google.mail).toEqual([{ subject: 'Spending Tracker: no monthly copy', body: expect.stringMatching(/tried again tomorrow\.\n\nNothing added since Sat 26 Dec\.\nOpen the app[^]+\n\nhttps:/) }])
  })

  test('when the note fails, the payments, the calendar and the copy go on', async () => {
    await payment('2026-12-31')
    await bought(evening)
    delete google.props.LAST_BACKUP
    google.tab('Moves').rows[0][1] = 'My own column' // sheet_ refuses this tab
    on('2026-12-29')
    expect(google.mail).toEqual([{ subject: 'Due soon: Internet 1,000 IQD in 2 days', body: `Internet — 1,000 IQD — due Thu 31 Dec (in 2 days)\n\n${LINK}` }])
    expect(Object.values(google.folders)).toEqual([['Spending Tracker 2026-12-29']])
    expect(google.props.MONEY_CALENDAR_ID).toBe('money')
    expect(google.props.QUIET_NOTE_SENT).toBeUndefined()
  })

  test('without a note nothing about an email changes', () => {
    const email = { subject: 'Due soon: 2 payments', body: 'lines' }
    expect(Q.withQuietNote(email, null, LINK)).toBe(email)
    expect(Q.withQuietNote(null, null, LINK)).toBeNull()
  })
})

test('the script property QUIET_NOTES turns the notes off, and only them', async () => {
  await bought(evening)
  await payment('2027-01-28')
  for (const off of ['off', ' Off ']) {
    google.props.QUIET_NOTES = off
    expect(mornings(LAST, upTo(29))).toEqual([])
  }
  expect(mornings(LAST, [30])).toEqual([30]) // the payment
  expect(google.mail[0].body).not.toContain('Nothing added')
  google.props.QUIET_NOTES = 'on'
  expect(mornings(LAST, [30])).toEqual([30])
  expect(google.mail[1].body).toContain('Nothing added since Sat 26 Dec 2026.')
})

describe('Nothing spent in the app', () => {
  test('counts from that day, and starts over after it', async () => {
    await bought(evening)
    expect(mornings(LAST, upTo(4))).toEqual([3])
    await call('pull', { nothingUntil: '2026-12-30' })
    expect(mornings('2026-12-30', upTo(12))).toEqual([3, 10])
    expect(google.mail.at(-1)!.subject).toBe('Nothing added since Wed 30 Dec 2026')
  })

  test('an entry after it counts instead, and an older day never replaces a later one', async () => {
    await bought('2026-12-20T09:00:00+03:00')
    google.now = new Date('2026-12-26T10:00:00+03:00')
    await call('pull', { nothingUntil: '2026-12-26' })
    await call('pull', { nothingUntil: '2026-12-22' })
    await call('pull')
    expect(google.props.NOTHING_UNTIL).toBe('2026-12-26')
    expect(mornings(LAST, upTo(3))).toEqual([3])
    await bought('2026-12-29T09:00:00+03:00')
    expect(mornings('2026-12-29', upTo(3))).toEqual([3])
  })

  test('a day that cannot be right is not kept, and the pull is answered all the same', async () => {
    google.now = new Date('2026-12-30T10:00:00+03:00')
    for (const nothingUntil of ['2027-01-01', '2062-12-30', '30 Dec', '2026-13-45', '', null, 20261230, { day: 1 }])
      expect(await call('pull', { nothingUntil })).toMatchObject({ ok: true, data: { receipts: [], skipped: 0 } })
    expect(google.props.NOTHING_UNTIL).toBeUndefined()
    await call('pull', { nothingUntil: '2026-12-31' }) // the phone is further east, where it is tomorrow
    expect(google.props.NOTHING_UNTIL).toBe('2026-12-31')
  })
})

test('which note is due', () => {
  const step = (days: number, sent: string | null = null) => Q.quietStep('2026-12-26', days, sent)
  expect([-1, 0, 2, 3, 9, 10, 29, 30, 9999].map((d) => step(d))).toEqual([null, null, null, 3, 3, 10, 10, 30, 30])
  expect([3, 9, 10, 29, 30].map((d) => step(d, '2026-12-26 3'))).toEqual([null, null, 10, 10, 30])
  expect([10, 30, 9999].map((d) => step(d, '2026-12-26 30'))).toEqual([null, null, null])
  expect(step(3, '2026-12-20 30')).toBe(3) // that was for another silence
})
