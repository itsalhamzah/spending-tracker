import { describe, expect, test } from 'vitest'
import { asLoan, parseDebtText } from '../../src/entry/parseDebt'

const TODAY = '2026-12-28' // a Monday
const read = (text: string) => {
  const d = parseDebtText(text, { today: TODAY })
  if (!d) return 'no'
  return [d.type, d.person, `${d.currency === 'USD' ? '$' : ''}${d.amount}`, d.date && `on ${d.date.slice(5)}`, d.due && `due ${d.due.slice(5)}`, d.paid_from ? null : 'no cash', d.note && `(${d.note})`]
    .filter(Boolean).join(' ')
}

describe('debts said in the entry box', () => {
  test.each([
    // he lends
    ['I lent Ali 20,000', 'lent Ali 20000'],
    ['i lent ali 20000', 'lent Ali 20000'],
    ['lent Ali 20,000', 'lent Ali 20000'],
    ['I lent 20,000 to Ali', 'lent Ali 20000'],
    ['I lent my friend Ali 20,000', 'lent Ali 20000'],
    ['I lent my friend 20,000', 'lent My friend 20000'],
    ['I lent my brother twenty thousand dinars', 'lent My brother 20000'],
    ['So I lent, um, Ali like 20,000 yesterday', 'lent Ali 20000 on 12-27'],
    ['Yesterday I lent Ali 20,000', 'lent Ali 20000 on 12-27'],
    ['I lent Ali $50', 'lent Ali $50'],
    ['I lent Ali 50 dollars', 'lent Ali $50'],
    ['I lent Ali 20k for lunch', 'lent Ali 20000 (Lunch)'],
    ['I lent Ali 20,000 for his phone bill.', 'lent Ali 20000 (His phone bill)'],
    ['I lent Ali Hassan 20,000', 'lent Ali Hassan 20000'],
    ['I lent Ali 20 thousand, for the rent', 'lent Ali 20000 (The rent)'],
    ['I lent Ali 20,000 in cash', 'lent Ali 20000'],
    ['I lent my cousin Omar 250,000 until the 15th', 'lent Omar 250000 due 01-15'],
    ['I lent Omar 250,000 until 5 January', 'lent Omar 250000 due 01-05'],
    ['I loaned Sara 100,000', 'lent Sara 100000'],
    ['I just lent Ali 5,000', 'lent Ali 5000'],
    ['I have lent Ali 5,000', 'lent Ali 5000'],
    ['I gave Ali 20,000 as a loan', 'lent Ali 20000'],
    ['I gave 20,000 to Ali as a loan', 'lent Ali 20000'],
    ['I gave Ali a loan of 20,000', 'lent Ali 20000'],
    ['Ali borrowed 20,000 from me', 'lent Ali 20000'],
    ['My friend Ali borrowed 20,000 from me two days ago', 'lent Ali 20000 on 12-26'],
    ['I lend Ali 20,000', 'lent Ali 20000'],
    ['I lended Ali 20,000', 'lent Ali 20000'],
    ['I borrowed Ali 20,000', 'no'], // which way?
    // he borrows
    ['I borrowed 50,000 from Ali', 'borrowed Ali 50000'],
    ['I borrowed from Ali 50,000', 'borrowed Ali 50000'],
    ['borrowed 50,000 from my dad', 'borrowed My dad 50000'],
    ['Ali lent me 5,000 dinars', 'borrowed Ali 5000'],
    ['My friend lent me like 5,000 dinars', 'borrowed My friend 5000'],
    ['Ali lent me 5,000 for the taxi', 'borrowed Ali 5000 (The taxi)'],
    ['Ali loaned me 5,000 last night', 'borrowed Ali 5000 on 12-27'],
    ['I took a loan of 50,000 from Ali', 'borrowed Ali 50000'],
    ['I took 50,000 from Ali as a loan', 'borrowed Ali 50000'],
    ['Ali gave me 50,000 as a loan', 'borrowed Ali 50000'],
    // a debt that is already there: no money moves now
    ['Ali owes me 50,000', 'lent Ali 50000 no cash'],
    ['ali owes me 50000', 'lent Ali 50000 no cash'],
    ['Ali still owes me 50,000 for the trip', 'lent Ali 50000 no cash (The trip)'],
    ['My friend Ali owe me 50,000', 'lent Ali 50000 no cash'],
    ['I owe Ali 20,000', 'borrowed Ali 20000 no cash'],
    ['I still owe Ali 20,000', 'borrowed Ali 20000 no cash'],
    ['I owe 20,000 to Ali', 'borrowed Ali 20000 no cash'],
    ['I owe my dad $200', 'borrowed My dad $200 no cash'],
    // paid back to him
    ['Ali paid me back 20,000', 'got_back Ali 20000'],
    ['Ali paid me back the 20,000', 'got_back Ali 20000'],
    ['Ali paid back 20,000', 'got_back Ali 20000'],
    ['Ali paid 20,000 back', 'got_back Ali 20000'],
    ['Ali paid me 20,000 back', 'got_back Ali 20000'],
    ['Ali gave me back 20,000', 'got_back Ali 20000'],
    ['Ali gave me my 20,000 back today', 'got_back Ali 20000 on 12-28'],
    ['Ali returned 20,000', 'got_back Ali 20000'],
    ['Ali returned my 20,000', 'got_back Ali 20000'],
    ['I got 20,000 back from Ali', 'got_back Ali 20000'],
    ['I got my 20,000 back from Ali', 'got_back Ali 20000'],
    ['I got back 20,000 from Ali', 'got_back Ali 20000'],
    // he pays back
    ['I paid Ali back 20,000', 'paid_back Ali 20000'],
    ['I paid back Ali 20,000', 'paid_back Ali 20000'],
    ['I paid back 20,000 to Ali', 'paid_back Ali 20000'],
    ['I paid Ali 20,000 back', 'paid_back Ali 20000'],
    ['I paid Ali his 20,000 back', 'paid_back Ali 20000'],
    ['I gave Ali back 20,000', 'paid_back Ali 20000'],
    ['I gave Ali his 20,000 back', 'paid_back Ali 20000'],
    ['I returned 20,000 to Ali', 'paid_back Ali 20000'],
    ['I returned Ali 20,000', 'paid_back Ali 20000'],
    ['I repaid Ali 20,000', 'paid_back Ali 20000'],
    // when it should come back
    ['I lent Ali 20,000 until Friday', 'lent Ali 20000 due 01-01'],
    ['I lent Ali 20,000 for lunch until tomorrow', 'lent Ali 20000 due 12-29 (Lunch)'],
    ['I borrowed 50,000 from Ali until next week', 'borrowed Ali 50000 due 01-04'],
    ['I lent Ali 20,000 for two weeks', 'lent Ali 20000 due 01-11'],
    ['I lent Ali 20,000, he will pay me back next month', 'lent Ali 20000 due 01-28'],
    ["I lent Ali 20,000 and he'll pay me back on Friday", 'lent Ali 20000 due 01-01'],
    ['I owe Ali 20,000 by Thursday', 'borrowed Ali 20000 due 12-31 no cash'],
  ])('%s', (text, want) => { expect(read(text)).toBe(want) })
})

describe('dictated debts', () => {
  test.each([
    ['I lent Ali 20,000 no 30,000', 'lent Ali 30000'],
    ['I lent Ali 20,000, sorry, 30,000 until Friday', 'lent Ali 30000 due 01-01'],
    ['I lent 20,000 no 30,000 to Ali', 'lent Ali 30000'],
    ['I lent 20,000 to Ali, no, 30,000', 'lent Ali 30000'],
    ['I lent Ali 20 no 30 thousand', 'lent Ali 30000'],
    ['I lent Ali 20,000 no 25,000 no 30,000 for lunch', 'lent Ali 30000 (Lunch)'],
    ['I lent Ali 50 dollars no 60', 'lent Ali $60'],
    ['Ali owes me 20,000 I mean 30,000', 'lent Ali 30000 no cash'],
    ['Ali paid me back 20,000 no wait 30,000', 'got_back Ali 30000'],
    ['I borrowed 50,000 sorry 60,000 from Ali', 'borrowed Ali 60000'],
    ['I lent Ali, sorry, Omar 20,000', 'lent Omar 20000'],
    ['I lent Ali 20,000 no Omar 20,000', 'lent Omar 20000'],
    ['I lent my brother sorry my sister 20,000', 'lent My sister 20000'],
    ['I lent Ali for thousand', 'lent Ali 4000'],
    ['I lent Ali 5000 dinner', 'lent Ali 5000'],
    // who, or how much?
    ['I lent Ali no Omar 20,000', 'no'],
    ['I lent Ali 20,000 no Omar 30,000', 'no'],
    ['I lent Ali 20,000 not 30,000', 'no'],
    ['I lent Ali 20,000 sorry', 'no'],
    ['I lent Ali sorry 20,000', 'no'],
    ['I lent Ali for hundred thousand', 'no'],
    ['Ali Hassan sorry Omar owes me 20,000', 'no'],
  ])('%s', (text, want) => { expect(read(text)).toBe(want) })
})

describe('left alone: not a debt, or not clear enough', () => {
  test.each([
    'taxi 5000', 'I went to KFC. I spent 5,000 and bought three pieces of fried chicken', 'I gave Ali 20,000', 'I paid Ali 20,000', 'Ali gave me 20,000', 'Ali paid me 20,000',
    'I lent Ali', 'I lent 20,000', 'Ali owes me', 'Ali owes me money', 'I lent him 20,000', 'He owes me 20,000', 'I lent Ali 20,000 and Sara 10,000', 'I will lend Ali 20,000', "I didn't lend Ali 20,000",
    'I lent Ali 20,000 and bought lunch for 5,000', 'Ali owes Sara 20,000', 'I returned the jacket, 65,000', 'I returned the shoes for 45,000', 'I got 20,000 back from the shop', 'Did I lend Ali 20,000', 'Ali lent me a book',
    'I borrowed a book from Ali', 'loan 20,000', '', 'back rent 20,000', 'I lent Ali 0', 'I paid back rent 300,000', 'I returned jacket 65,000', 'Ali paid for lunch, 8,000',
    'Loan payment 200,000', 'loan installment 200,000', 'loan bank 200,000', 'Loan 200,000 to Rafidain Bank', 'loan interest 5,000', 'loan monthly payment 200,000', 'loan fees 5,000',
  ])('%s', (text) => { expect(read(text)).toBe('no') })
})

test('a price too small to be real is still read, so the screen can offer thousands', () => {
  expect(read('I lent Ali 50')).toBe('lent Ali 50')
  expect(read('I lent Ali 50 alf')).toBe('lent Ali 50000')
})

describe('money given, which may be a loan', () => {
  test.each([
    ['I gave Ali 20,000', 'I lent Ali 20,000'],
    ['Yesterday I gave my brother $50', 'Yesterday I lent my brother $50'],
    ['Ali gave me 20,000', 'Ali lent me 20,000'],
  ])('%s', (text, loan) => { expect(asLoan(text, { today: TODAY })).toBe(loan) })
  test.each(['I lent Ali 20,000', 'Ali gave me back 50,000', 'I gave the taxi driver 5,000', 'taxi 5,000', 'I gave Ali a book', ''])('not %s', (text) => {
    expect(asLoan(text, { today: TODAY })).toBeNull()
  })
})
