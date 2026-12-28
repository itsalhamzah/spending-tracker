import { expect, test } from 'vitest'
import type { Debt, DebtType, SavingsPlace } from '../../src/domain/types'
import { type DebtPreview, askWords, clearsWords, debtTitle, describeDebt, dueLine, dueWords, letGoAsk, movedWords, owesWords, personRowTitle, plain, previewWords, withoutWords } from '../../src/money/debt-words'
import { type DebtInput, personBalances } from '../../src/money/debts'

const TODAY = '2026-12-29' // a Tuesday
const place = (id: string, name: string, currency: 'IQD' | 'USD') => ({ id, name, currency }) as SavingsPlace
const places = [place('S1', 'Emergency fund', 'IQD'), place('S2', 'Travel', 'USD')]
const preview = (type: DebtType, amount: number, before: number, over: Partial<DebtPreview> = {}) => {
  const p: DebtPreview = { type, person: 'Ali', amount, currency: 'IQD', paid_from: 'everyday', let_go: false, amount_iqd: amount, before, after: before, places, usdToIqd: 1310, ...over }
  const sign = type === 'lent' || type === 'paid_back' ? 1 : -1
  return plain(previewWords({ ...p, after: before + sign * amount }))
}
const row = (type: DebtType, over: Partial<Debt> = {}) => ({ type, person: 'Ali', let_go: false, paid_from: 'everyday', amount: 1000, currency: 'IQD', ...over }) as Debt

test('the sentence says what happened, what it does to his money, and who then owes whom', () => {
  expect(preview('lent', 20000, 50000)).toBe('You lent Ali 20,000 IQD. Everyday money goes down by 20,000. Ali will owe you 70,000 IQD in all.')
  expect(preview('lent', 20000, 0)).toBe('You lent Ali 20,000 IQD. Everyday money goes down by 20,000. Ali will owe you 20,000 IQD.')
  expect(preview('borrowed', 20000, 0)).toBe('You borrowed 20,000 IQD from Ali. Everyday money goes up by 20,000, which is held back from Safe to spend. You will owe Ali 20,000 IQD.')
  expect(preview('got_back', 20000, 50000)).toBe('Ali paid you back 20,000 IQD. Everyday money goes up by 20,000. Ali will still owe you 30,000 IQD.')
  expect(preview('got_back', 50000, 50000)).toBe('Ali paid you back 50,000 IQD. Everyday money goes up by 50,000. You will be settled with Ali.')
  expect(preview('paid_back', 20000, -50000)).toBe('You paid Ali back 20,000 IQD. Everyday money goes down by 20,000. You will still owe Ali 30,000 IQD.')
})

test('borrowing from someone who owes him works as a payback, so nothing is held back', () => {
  expect(preview('borrowed', 20000, 50000)).toBe('You borrowed 20,000 IQD from Ali. Everyday money goes up by 20,000. Ali will still owe you 30,000 IQD.')
  expect(preview('lent', 20000, -5000)).toBe('You lent Ali 20,000 IQD. Everyday money goes down by 20,000. Ali will owe you 15,000 IQD.')
})

test('a debt that was already there', () => {
  expect(preview('lent', 50000, 0, { paid_from: '' })).toBe("Ali owes you 50,000 IQD. Everyday money doesn't change.")
  expect(preview('borrowed', 50000, 0, { paid_from: '' })).toBe("You owe Ali 50,000 IQD. Everyday money doesn't change.")
  expect(preview('lent', 50000, 20000, { paid_from: '' })).toBe("Ali owes you 50,000 IQD. Everyday money doesn't change. Ali will owe you 70,000 IQD in all.")
  expect(preview('got_back', 5000, 20000, { paid_from: '' })).toBe("Ali paid you back 5,000 IQD. Everyday money doesn't change. Ali will still owe you 15,000 IQD.")
})

test('dollars, and savings places', () => {
  const usd = { currency: 'USD', amount_iqd: 131000 } as const
  expect(preview('lent', 100, 0, usd)).toBe('You lent Ali $100.00. Everyday money goes down by 131,000 IQD. Ali will owe you $100.00.')
  expect(preview('lent', 100, 0, { ...usd, paid_from: 'S2' })).toBe('You lent Ali $100.00. Travel goes down by $100.00. Ali will owe you $100.00.')
  expect(preview('lent', 100, 0, { ...usd, paid_from: 'S1' })).toBe('You lent Ali $100.00. Emergency fund goes down by 131,000 IQD. Ali will owe you $100.00.')
  expect(preview('lent', 13100, 0, { paid_from: 'S2' })).toBe('You lent Ali 13,100 IQD. Travel goes down by $10.00. Ali will owe you 13,100 IQD.')
  expect(preview('got_back', 100, 100, { ...usd, amount_iqd: 150000, handed: { amount: 150000, currency: 'IQD' } }))
    .toBe('Ali paid you back $100.00 with 150,000 IQD. Everyday money goes up by 150,000 IQD. You will be settled with Ali.')
})

test('while a question is open, the result waits for the answer', () => {
  expect(preview('got_back', 25000, 20000, { open: true })).toBe('Ali paid you back 25,000 IQD. Everyday money goes up by 25,000.')
})

test('an edit says only what changes', () => {
  const old = row('lent', { amount: 20000, amount_iqd: 20000 })
  expect(preview('lent', 30000, 0, { old })).toBe('You lent Ali 30,000 IQD. Everyday money goes down by 10,000. Ali will owe you 30,000 IQD.')
  expect(preview('lent', 20000, 0, { old })).toBe('You lent Ali 20,000 IQD. Ali will owe you 20,000 IQD.')
  expect(preview('lent', 20000, 0, { old, paid_from: 'S1' })).toBe('You lent Ali 20,000 IQD. Everyday money goes up by 20,000. Emergency fund goes down by 20,000. Ali will owe you 20,000 IQD.')
})

test('letting go', () => {
  expect(preview('got_back', 20000, 20000, { let_go: true, paid_from: '' })).toBe('You let Ali off 20,000 IQD. No money moves. You will be settled with Ali.')
  expect(preview('paid_back', 5000, -20000, { let_go: true, paid_from: '' })).toBe('Ali let you off 5,000 IQD. No money moves. You will still owe Ali 15,000 IQD.')
})

test('the questions', () => {
  const ask = (type: DebtType, kind: 'too_much' | 'nothing_owed') => {
    const a = askWords({ type, person: 'Ali', currency: 'IQD', amount: 25000, question: { kind, owed: kind === 'too_much' ? 20000 : 0, extra: 5000 } })
    return [plain(a.text), ...a.answers.map((x) => `${x.answer}: ${plain(x.text)}`)]
  }
  expect(ask('got_back', 'too_much')).toEqual(['Ali owed you 20,000 and gave you 25,000.', 'owe: I owe Ali 5,000', 'keep: Mine to keep'])
  expect(ask('paid_back', 'too_much')).toEqual(['You owed Ali 20,000 and gave 25,000.', 'owe: Ali owes me 5,000', 'keep: Ali can keep it'])
  expect(ask('got_back', 'nothing_owed')).toEqual(["There's no debt from Ali here.", 'older: It was an older debt', 'owe: I owe Ali this now'])
  expect(ask('paid_back', 'nothing_owed')).toEqual(["There's no debt to Ali here.", 'older: It was an older debt', 'owe: Ali owes me this now'])
})

test('who owes whom, in every list', () => {
  expect([5, -5, 0].map((n) => plain(owesWords('Ali', n)))).toEqual(['Ali owes you', 'You owe Ali', "You're settled with Ali"])
  const all = [row('lent'), row('borrowed'), row('got_back'), row('paid_back'), row('got_back', { let_go: true }), row('paid_back', { let_go: true })]
  expect(all.map((d) => plain(debtTitle(d)))).toEqual(['Lent to Ali', 'Borrowed from Ali', 'Ali paid you back', 'Paid Ali back', 'You let Ali off', 'Ali let you off'])
  expect(all.map((d) => plain(personRowTitle(d)))).toEqual(['You lent', 'You borrowed', 'Ali paid you back', 'You paid Ali back', 'You let Ali off', 'Ali let you off'])
  expect(plain(withoutWords('Ali', -20000, 'IQD'))).toBe("Without this, you'd owe Ali 20,000 IQD. Delete it?")
  expect(plain(withoutWords('Ali', 20000, 'IQD'))).toBe('Without this, Ali would owe you 20,000 IQD. Delete it?')
})

test('how the money moved', () => {
  const moved = (d: Debt) => plain(movedWords(d, places))
  expect([row('lent'), row('got_back'), row('borrowed', { paid_from: 'S1' }), row('paid_back', { paid_from: 'S2' }), row('lent', { paid_from: 'gone' })].map(moved))
    .toEqual(['From everyday', 'To everyday', 'To Emergency fund', 'From Travel', 'From savings'])
  expect(moved(row('lent', { paid_from: '' }))).toBe('Already counted')
  expect(moved(row('got_back', { paid_from: '', let_go: true }))).toBe('No money moved')
})

test('due dates in words', () => {
  const due = (d: string) => dueWords(d, TODAY)
  expect(['2026-12-28', '2026-12-26', '2026-12-29', '2026-12-30', '2027-01-01', '2027-01-04', '2027-01-05', '2027-06-15', '2028-01-15'].map(due))
    .toEqual(['1 day late', '3 days late', 'Due today', 'Due tomorrow', 'Due Friday', 'Due Monday', 'Due 5 Jan', 'Due 15 Jun', 'Due 15 Jan 2028'])
})

test('an Arabic name is set apart, so the amount after it stays in place', () => {
  expect(plain(owesWords('علي', -1))).toBe('You owe \u2068علي\u2069')
})

/** A saved row, `n` keeping the order. */
const saved = (n: number, type: DebtType, amount: number, over: Partial<Debt> = {}): Debt => ({
  ...row(type), id: `D${n}`, date: '2026-12-01', amount, fx_rate: over.currency === 'USD' ? 1310 : 1, amount_iqd: amount * (over.currency === 'USD' ? 1310 : 1), due: null, note: '',
  created_at: `2026-12-01T10:00:0${n}.000Z`, updated_at: '', deleted: false, sync_status: 'synced', ...over,
})
const balances = (...debts: Debt[]) => personBalances(debts, TODAY, 1310).people

test('the most pressing date, and how much of the debt it is about', () => {
  const line = (...debts: Debt[]) => plain(dueLine(balances(...debts)[0], TODAY))
  expect(line(saved(1, 'lent', 20000))).toBe('')
  expect(line(saved(1, 'lent', 20000, { due: '2027-01-01' }))).toBe('Due Friday')
  expect(line(saved(1, 'lent', 20000, { due: '2027-01-01' }), saved(2, 'lent', 5000))).toBe('20,000 IQD of it is due Friday')
  expect(line(saved(1, 'lent', 20000, { due: '2026-12-26' }), saved(2, 'lent', 5000), saved(3, 'got_back', 8000))).toBe('12,000 IQD of it is 3 days late')
})

test('letting go says what stays open', () => {
  const [iqd, usd] = balances(saved(1, 'lent', 30000), saved(2, 'lent', 10, { currency: 'USD' }))
  expect(plain(letGoAsk('Ali', [iqd]))).toBe("Let Ali off 30,000 IQD? No money moves, and Ali won't owe you anything.")
  expect(plain(letGoAsk('Ali', [iqd], usd))).toBe('Let Ali off 30,000 IQD? No money moves, and Ali will still owe you $10.00.')
  expect(plain(letGoAsk('Ali', [iqd, usd]))).toBe("Let Ali off 30,000 IQD and $10.00? No money moves, and Ali won't owe you anything.")
  const [owed] = balances(saved(1, 'borrowed', 30000))
  expect(plain(letGoAsk('Ali', [owed]))).toBe("Ali let you off 30,000 IQD? No money moves, and you won't owe Ali anything.")
})

test('a payback in the other currency', () => {
  expect(plain(clearsWords('Ali', 100, 'USD', 75000))).toBe('Ali owes you $100.00. How much do these 75,000 IQD clear?')
  expect(plain(clearsWords('Ali', -131000, 'IQD', 50))).toBe('You owe Ali 131,000 IQD. How much does this $50.00 clear?')
})

test('what is about to be saved: the sentence, the question, or nothing without the dollar rate', () => {
  const described = (input: Partial<DebtInput>, usdToIqd: number | null = 1310) => {
    const d = describeDebt({ debts: [saved(1, 'lent', 20000)], places, usdToIqd }, {
      date: TODAY, person: ' ali ', type: 'got_back', amount: 20000, currency: 'IQD', due: null, paid_from: 'everyday', note: '', usdToIqd, ...input,
    })
    return d && [plain(d.words), d.ask && plain(d.ask.text)]
  }
  expect(described({})).toEqual(['ali paid you back 20,000 IQD. Everyday money goes up by 20,000. You will be settled with ali.', null])
  expect(described({ amount: 25000 })).toEqual(['ali paid you back 25,000 IQD. Everyday money goes up by 25,000.', 'ali owed you 20,000 and gave you 25,000.'])
  expect(described({ currency: 'USD' }, null)).toBeNull()
  expect(described({ paid_from: 'S2' }, null)).toBeNull() // dinars into a place that counts dollars
  expect(described({}, null)).not.toBeNull()
})
