import { describe, expect, test } from 'vitest'
import type { Receipt, Trip } from '../../src/domain/types'
import { afterTap, chosenFor, daysLabel, isQuiet, lengthOf, nearestTo, newTripId, NO_LAST_DAY, ofDays, offerAfter, type Said, stillOffered, takesAll, tripOf, tripPath, tripProblem, tripsFor } from '../../src/trips/list'

const TODAY = '2026-12-30'
const trip = (id: string, start: string, end: string | null, auto = true): Trip => ({
  id, name: id, start, end, auto, created_at: `${start}T08:00:00.000Z`, updated_at: '', sync_status: 'synced', deleted: false,
})
const receipt = (date: string, over: Partial<Receipt> = {}) => ({ id: date, date, recurring_id: null, deleted: false, ...over }) as Receipt
const istanbul = trip('Istanbul', '2026-12-20', '2026-12-25')
const wedding = trip('Wedding', '2026-10-01', null, false)

describe('the trip a purchase goes in by its day', () => {
  test('from the first day to the last, both of them too', () => {
    const days = ['2026-12-19', '2026-12-20', '2026-12-23', '2026-12-25', '2026-12-26']
    expect(days.map((d) => tripOf(d, [istanbul]))).toEqual(['', 'Istanbul', 'Istanbul', 'Istanbul', ''])
    expect(tripOf('2026-12-20', [trip('Day out', '2026-12-20', '2026-12-20')])).toBe('Day out')
  })
  test('over New Year', () => {
    const over = [trip('Erbil', '2026-12-30', '2027-01-02')]
    expect(['2026-12-31', '2027-01-01', '2027-01-03'].map((d) => tripOf(d, over))).toEqual(['Erbil', 'Erbil', ''])
  })
  test('never an event, and never a trip whose last day was taken out in the Sheet', () => {
    const open = trip('Forgotten', '2020-01-01', null)
    expect(takesAll(open)).toBe(false)
    expect(tripOf('2026-12-23', [wedding, open])).toBe('')
  })
  test('of two the one that began later, whatever the order, and then the shorter one', () => {
    const stay = trip('Long stay', '2026-12-01', '2026-12-31')
    expect([tripOf('2026-12-21', [stay, istanbul]), tripOf('2026-12-21', [istanbul, stay]), tripOf('2026-12-26', [stay, istanbul])]).toEqual(['Istanbul', 'Istanbul', 'Long stay'])
    const weekend = trip('Weekend', '2026-12-01', '2026-12-02')
    expect([tripOf('2026-12-02', [stay, weekend]), tripOf('2026-12-02', [weekend, stay])]).toEqual(['Weekend', 'Weekend'])
  })
})

describe('what the entry box offers', () => {
  const trips = [istanbul, wedding]
  const ids = (day: string, said: Said = new Map()) => { const { offered, trip, said: by } = tripsFor(day, trips, said); return [offered.map((t) => t.id).join(), trip, by] }
  /** Taps on the chips, one after another, each as the box shows them then. */
  const taps = (day: string, ...names: string[]) => names.reduce<Said>((said, id) => afterTap(id, tripsFor(day, trips, said), said), new Map())

  test('those of that day, with the one that its day puts it in', () => {
    expect(ids('2026-12-22')).toEqual(['Istanbul,Wedding', 'Istanbul', false])
    expect(ids('2026-12-28')).toEqual(['Wedding', '', false])
    expect(ids('2026-09-30')).toEqual(['', '', false])
  })
  test('a tap takes it out, another one puts it back', () => {
    expect(ids('2026-12-22', taps('2026-12-22', 'Istanbul'))).toEqual(['Istanbul,Wedding', '', true])
    expect(ids('2026-12-22', taps('2026-12-22', 'Istanbul', 'Istanbul'))).toEqual(['Istanbul,Wedding', 'Istanbul', true])
  })
  test('a purchase is in one at most, and a wrong tap that is taken back leaves it where it was', () => {
    expect(ids('2026-12-22', taps('2026-12-22', 'Wedding'))).toEqual(['Istanbul,Wedding', 'Wedding', true])
    expect(ids('2026-12-22', taps('2026-12-22', 'Wedding', 'Wedding'))).toEqual(['Istanbul,Wedding', 'Istanbul', true])
  })
  test('what he said holds for that trip only: another day has its own', () => {
    const out = taps('2026-12-22', 'Istanbul')
    const next = trip('Basra', '2026-12-28', '2026-12-29')
    expect(tripsFor('2026-12-28', [...trips, next], out).trip).toBe('Basra')
    // Picked by hand, it stays with the purchase and in sight when the day is changed.
    expect(ids('2026-12-28', taps('2026-12-22', 'Istanbul', 'Istanbul'))).toEqual(['Istanbul,Wedding', 'Istanbul', true])
  })
  test('an event without a last day is offered until nothing was put in it for three months', () => {
    const all = [istanbul, wedding]
    const offered = (receipts: Receipt[], today: string) => stillOffered(all, receipts, today).map((t) => t.id)
    expect(offered([], '2026-12-30')).toEqual(['Istanbul', 'Wedding'])
    expect(offered([], '2026-12-31')).toEqual(['Istanbul'])
    expect(offered([receipt('2026-12-01', { trip: 'Wedding' })], '2027-03-01')).toEqual(['Istanbul', 'Wedding'])
    expect(offered([receipt('2026-12-01', { trip: 'Wedding' })], '2027-03-02')).toEqual(['Istanbul'])
    expect(offered([receipt('2027-02-01', { trip: 'Wedding', deleted: true }), receipt('2027-02-01')], '2027-03-02')).toEqual(['Istanbul'])
    // With a last day it is only offered until then anyway.
    expect(isQuiet({ start: '2020-01-01', end: '2030-01-01' }, undefined, TODAY)).toBe(false)
    // An old purchase that is put in it, from before its days, doesn't end it.
    expect(isQuiet(wedding, '2026-01-01', '2026-12-01')).toBe(false)
  })
})

test('a saved purchase follows its day when its trip came from the day, and keeps what was chosen by hand', () => {
  const trips = [istanbul, wedding]
  expect(chosenFor(receipt('2026-12-22', { trip: 'Istanbul' }), trips)).toBeNull()
  expect(chosenFor(receipt('2026-12-28'), trips)).toBeNull()
  expect(chosenFor(receipt('2026-12-22'), trips)).toBe('') // left out
  expect(chosenFor(receipt('2026-12-22', { trip: 'Wedding' }), trips)).toBe('Wedding')
  expect(chosenFor(receipt('2026-10-22', { trip: 'Istanbul' }), trips)).toBe('Istanbul') // a flight, two months before
  expect(chosenFor(receipt('2026-10-22', { trip: 'Gone' }), trips)).toBe('Gone')
  expect(chosenFor(receipt('2026-12-22', { recurring_id: 'rent' }), trips)).toBeNull()
  expect(chosenFor(receipt('2026-12-22', { recurring_id: 'rent', trip: 'Istanbul' }), trips)).toBe('Istanbul')
})

test('Review lists those that are on first, then the nearest, before or after', () => {
  const trips = [trip('Next year', '2027-06-01', '2027-06-05'), trip('Long ago', '2020-01-01', '2020-01-05'), wedding, istanbul, trip('Basra', '2026-12-28', '2026-12-29')]
  expect(nearestTo('2026-12-26', trips).map((t) => t.id)).toEqual(['Wedding', 'Istanbul', 'Basra', 'Next year', 'Long ago'])
})

describe('what can be saved', () => {
  const problem = (over: Partial<Trip>, others: Trip[] = [], kept = false) => tripProblem({ ...istanbul, ...over }, others, kept)
  test('names', () => {
    expect(['', '   ', 'x'.repeat(31), '=1+1', '+Sara', '-', 'x'.repeat(30), '2027', 'إسطنبول', '🌍 tour', "Sara's wedding", 'a/b?c=1&d.e%'].map((name) => problem({ name }))).toEqual([
      'Enter a name', 'Enter a name', 'Use 30 letters or fewer', 'Start with a letter or a number', 'Start with a letter or a number', 'Start with a letter or a number',
      null, null, null, null, null, null,
    ])
    // One from the Sheet that couldn't be typed here can still have its days changed.
    expect(problem({ name: '=1+1' }, [], true)).toBeNull()
  })
  test('days', () => {
    expect(problem({ start: '' })).toBe('Pick the first day')
    expect(problem({ end: '2026-12-19' })).toBe('The last day is before the first')
    expect(problem({ end: '2026-12-20' })).toBeNull()
    expect(problem({ end: null })).toBe(NO_LAST_DAY)
    expect(problem({ end: null, auto: false })).toBeNull()
    expect(problem({ end: '2027-12-20' })).toBeNull() // 366 days
    expect(problem({ end: '2027-12-21' })).toBe('That is more than a year. Check the last day.')
    expect(problem({ end: '2036-12-20', auto: false })).toBeNull()
  })
  test('the same name twice on the same days, not on others', () => {
    expect(problem({ name: ' ISTANBUL ' }, [istanbul])).toBe('You have Istanbul on these days already')
    expect(problem({ start: '2026-12-25', end: '2026-12-28' }, [istanbul])).toBe('You have Istanbul on these days already')
    expect(problem({ start: '2026-12-26', end: '2026-12-28' }, [istanbul])).toBeNull()
    expect(problem({ name: 'wedding', auto: false }, [wedding])).toBe('You have Wedding on these days already')
    expect(problem({ name: 'Wedding', start: '2026-09-01', end: '2026-09-30' }, [wedding])).toBeNull()
  })
})

test('an id is the name; a second one has its year, and a third in that year a number', () => {
  expect(newTripId('Istanbul', '2026-12-20', [])).toBe('Istanbul')
  expect(newTripId('istanbul', '2031-05-01', ['Istanbul'])).toBe('istanbul 2031')
  expect(newTripId('Istanbul', '2031-09-01', ['Istanbul', 'istanbul 2031'])).toBe('Istanbul 2031 2')
  expect(newTripId('Istanbul', '2031-09-01', ['Istanbul', 'Istanbul 2031', 'Istanbul 2031 2'])).toBe('Istanbul 2031 3')
  expect(newTripId('2027', '2027-01-01', ['2027'])).toBe('2027 2')
  expect(newTripId('Istanbul 2027', '2027-01-01', ['Istanbul 2027'])).toBe('Istanbul 2027 2')
})

test('days in words', () => {
  const say = (start: string, end: string | null, today = TODAY) => [daysLabel({ start, end }, today), ofDays({ start, end }, today)]
  expect(say('2026-12-20', '2026-12-25')).toEqual(['20 to 25 Dec', 'from 20 to 25 Dec'])
  expect(say('2026-11-28', '2026-12-03')).toEqual(['28 Nov to 3 Dec', 'from 28 Nov to 3 Dec'])
  expect(say('2026-11-28', '2026-12-03', '2027-01-01')).toEqual(['28 Nov to 3 Dec 2026', 'from 28 Nov to 3 Dec 2026'])
  expect(say('2026-12-28', '2027-01-03')).toEqual(['28 Dec 2026 to 3 Jan 2027', 'from 28 Dec 2026 to 3 Jan 2027'])
  expect(say('2026-12-20', '2026-12-20')).toEqual(['20 Dec', 'of 20 Dec'])
  expect(say('2026-11-03', null)).toEqual(['Since 3 Nov', 'since 3 Nov'])
  expect(say('2027-02-03', null)[0]).toBe('From 3 Feb 2027')
  expect([lengthOf(istanbul), lengthOf(wedding), lengthOf({ start: '2026-12-28', end: '2027-01-03' })]).toEqual([6, null, 7])
})

test('after a change only its new days are asked about, or all of them when it takes everything from now on', () => {
  const to = (over: Partial<Trip>) => offerAfter(istanbul, { ...istanbul, ...over })
  const but = { start: '2026-12-20', end: '2026-12-25' }
  expect([to({ name: 'Turkey' }), to({ end: '2026-12-24' }), to({ start: '2026-12-21' }), to({ auto: false })]).toEqual([null, null, null, null])
  expect([to({ end: '2026-12-26' }), to({ start: '2026-12-19' }), to({ end: null, auto: false })]).toEqual([{ but }, { but }, { but }])
  expect(offerAfter(wedding, { ...wedding, end: '2026-12-25' })).toBeNull()
  expect(offerAfter(wedding, { ...wedding, end: '2026-12-25', auto: true })).toEqual({ but: null })
})

test('any name can stand in an address', () => {
  for (const id of ['Istanbul', 'a/b?c=1&d#e', '100% fun', 'إسطنبول', '..', 'Dr. No'])
    expect([tripPath(id).slice(7).includes('/'), tripPath(id).includes('.'), decodeURIComponent(tripPath(id).slice(7))]).toEqual([false, false, id])
})
