import { describe, expect, test } from 'vitest'
import { draftWarnings } from '../../src/domain/validate'
import { guessCategory } from '../../src/entry/categories'
import { parseEntryText } from '../../src/entry/parseText'
import { cardPurchase, isBankMessage, summaryLines } from '../../src/entry/pasted'

const read = (text: string) => parseEntryText(text, { today: '2026-12-28', categoryFor: (n) => guessCategory(n, new Map()) })
/** "Milk 3000, 2 Egg 6000 at Mazi". */
const said = (text: string) => {
  const { items, store } = read(text).draft
  return items.map((i) => `${i.quantity === 1 ? '' : `${i.quantity} `}${i.item} ${i.line_total}`).join(', ') + (store ? ` at ${store}` : '')
}

describe('the last lines of a receipt are no items', () => {
  const ITEMS = 'Milk 3,000\nBread 1,250\nEggs 6,000\n'
  test.each([
    'TOTAL IQD 10,250', 'Total 10,250', 'Total: 10,250', 'TOTAL: IQD 10,250.', 'total 10,250 IQD', 'TOTAL.....10,250', 'Total = 10250 dinars', 'Grand Total 10,250', 'GRAND TOTAL: 10,250 IQD',
    'Subtotal 10,250', 'Sub-total: 10,250', 'Sub Total IQD 10,250', 'Amount due 10,250', 'AMOUNT DUE: IQD 10,250', 'Total amount 10,250', 'Total due: 10,250', 'Balance due 10,250', 'Net total 10,250',
    'Net 10,250', 'NET: IQD 10,250', 'Total (3 items) 10,250', 'Total 10,250.00', 'Total ١٠٬٢٥٠',
    'Subtotal 10,250\nTotal 10,250', 'Total 10,250\nCash 15,000\nChange 4,750', 'Total 10,250 Cash 15,000 Change 4,750', 'Cash 15,000\nChange 4,750', 'Cash: IQD 10,250',
    'Tax 0\nDiscount 0\nTotal 10,250', 'VAT 5% 488\nTotal 10,250', 'Items: 3\nTotal 10,250\nYou saved 500',
  ])('%s', (end) => {
    expect(said(ITEMS + end)).toBe('Milk 3000, Bread 1250, Egg 6000')
    expect(read(ITEMS + end).problems).toEqual([])
  })
  test('how it was paid is read from them', () => {
    expect(read(`${ITEMS}Total 10,250\nCash 15,000\nChange 4,750`).draft.payment_method).toBe('cash')
    expect(read(`Carrefour\n${ITEMS}TOTAL IQD 10,250\nCARD 10,250`).draft).toMatchObject({ payment_method: 'card', store: 'Carrefour' })
  })
  test.each([
    ['Discount 250\nTotal 10,000', 'Discount -250'],
    ['Subtotal 10,250\nDISCOUNT: -250 IQD\nTotal 10,000\nCash 10,000', 'Discount -250'],
    ['Total 10,250\nDiscount 250\nNet 10,000', 'Discount -250'],
    ['Tax 500\nTotal 10,750', 'Tax 500'],
    ['Service charge 1,000\nDiscount 250\nGrand total 11,000\nCash 11,000', 'Service Charge 1000, Discount -250'],
  ])('what is added or taken off is a line of its own when the total says so: %s', (end, extra) => {
    expect(said(ITEMS + end)).toBe(`Milk 3000, Bread 1250, Egg 6000, ${extra}`)
    expect(read(ITEMS + end).problems).toEqual([])
  })
  test.each([
    ['TOTAL IQD 9,250', 'TOTAL IQD 9,250'], ['Grand total: 12,000', 'Grand total: 12,000'], ['Total 9,000\nCash 10,000\nChange 1,000', 'Total 9,000'],
    ['TOTAL $10.25', 'TOTAL $10.25'],
    ['Discount 500', 'Discount 500'], ['Change 750', 'Change 750'], // with nothing to tell what they changed
    ['Total 10,250\nDiscount 500', 'Discount 500'], ['Total 10,250\nTax 500', 'Tax 500'], // is it in the total or not?
  ])('one that does not add up is reported: %s', (end, problem) => {
    expect(said(ITEMS + end)).toBe('Milk 3000, Bread 1250, Egg 6000')
    expect(read(ITEMS + end).problems).toEqual([problem])
  })
  test('Review can show the difference, or that it adds up', () => {
    expect(draftWarnings(read(`${ITEMS}TOTAL IQD 9,250`).draft)).toEqual(['Items add up to 10,250 IQD but the receipt says 9,250 IQD'])
    expect(read(`${ITEMS}TOTAL IQD 10,250`).draft.receipt_total).toBe(10250)
    expect(read('taxi 5000').draft.receipt_total).toBeNull()
  })
  test('in dollars', () => {
    expect(read('Milk $3.50\nBread $1.25\nTOTAL USD 4.75\nCASH $5.00\nCHANGE $0.25')).toMatchObject({ problems: [], draft: { currency: 'USD', receipt_total: 4.75, items: [{ line_total: 3.5 }, { line_total: 1.25 }] } })
  })
  test.each([
    'Total 10,250 at Carrefour', 'TOTAL IQD 10,250 at Carrefour', 'Grand total: 10,250 IQD at Carrefour', 'the grand total was 10,250 at Carrefour', 'Carrefour: total 10,250', 'At Carrefour, total 10,250',
    'Carrefour\nTotal 10,250', 'Carrefour\nTOTAL IQD 10,250\nCash 15,000\nChange 4,750',
  ])('a total alone with a shop is what he spent there: %s', (text) => {
    expect(read(text)).toMatchObject({ problems: [], draft: { items: [{ item: 'Carrefour', line_total: 10250 }] } })
  })
  test.each([
    ['taxi 4000, net 35000', 'Taxi 4000, Net 35000'], ['net 5000\ntaxi 5000', 'Net 5000, Taxi 5000'], ['taxi 4000\nnet 35000\ntotal 39000', 'Taxi 4000, Net 35000'], // the internet
    ['tax 50000, taxi 4000', 'Tax 50000, Taxi 4000'], ['oil 20000\nservice 50000\ntotal 70000', 'Oil 20000, Service 50000'],
    ['oil change 25000', 'Oil Change 25000'], ['discount card 5000', 'Discount Card 5000'], ['taxi 5000 cash, coffee 3000', 'Taxi 5000, Coffee 3000'], ['cash 5000 taxi', 'Taxi 5000'],
    ['total wash 5000', 'Total Wash 5000'], ['fishing net 5000', 'Fishing Net 5000'],
  ])('the same words for something he bought: %s', (text, want) => {
    expect(read(text).problems).toEqual([])
    expect(said(text)).toBe(want)
  })
})

describe("a bank's message", () => {
  test.each([
    ['Your card was charged 23,500 IQD at Carrefour. Available balance 410,250 IQD', 'Carrefour', 23500, 'card', null],
    ['Purchase of IQD 23,500 at Family Mall. Balance: IQD 410,250', 'Family Mall', 23500, null, null],
    ['FIB: You paid 23,500 IQD to Careem. Your balance is 410,250 IQD.', 'Careem', 23500, 'fib', null],
    ['Card ending 1234 used for IQD 23,500.00 at CARREFOUR ERBIL on 27/12/2026. Avl Bal IQD 410,250.00', 'Carrefour Erbil', 23500, 'card', '2026-12-27'],
    ['Dear customer, your Qi card has been debited with 15,000 IQD at Talabat. Current balance is 395,250', 'Talabat', 15000, 'qi', null],
    ['Your card ****4432 was used at KFC for 12,000 IQD on 2026-12-26 14:33. Remaining balance: 310,250 IQD. Ref 998877', 'KFC', 12000, 'card', '2026-12-26'],
    ['POS Purchase IQD 9,000 at Mazi Supermarket\nBalance: 398,250 IQD', 'Mazi Supermarket', 9000, 'card', null],
    ['Purchase\nIQD 23,500.000 at Family Mall\nAvailable balance IQD 410,250.000', 'Family Mall', 23500, null, null],
    ['You have spent 23,500 IQD at Starbucks with your card ending 4432.', 'Starbucks', 23500, 'card', null],
    ['Approved: 7,500 IQD at Cafe 11 today. Avl limit 100,000 IQD', 'Cafe 11', 7500, null, null],
  ] as const)('is one purchase, and the balance is never counted: %s', (text, shop, amount, payment_method, date) => {
    const { draft, problems } = read(text)
    expect(problems).toEqual([])
    expect(draft).toMatchObject({ store: shop, currency: 'IQD', payment_method, date })
    expect(draft.items).toEqual([expect.objectContaining({ item: shop, quantity: 1, line_total: amount })])
  })
  test('in dollars', () => {
    expect(read('Payment of $12.99 to NETFLIX.COM was approved. Available limit $487.01')).toMatchObject({ problems: [], draft: { currency: 'USD', store: 'Netflix.com', items: [{ line_total: 12.99 }] } })
  })
  test.each([
    // money in, or moved
    'Your account has been credited with IQD 750,000. Salary.', 'Salary of IQD 750,000 has been deposited to your account. Balance 760,250 IQD', 'You received 50,000 IQD from Ali. Balance 460,250 IQD',
    'You have received a transfer of 200,000 IQD from Dad', 'Transfer of 100,000 IQD to Ahmed was successful. Remaining balance: 310,250 IQD', 'You sent 25,000 IQD to Ahmed. Your new balance is 100,000 IQD',
    'ATM withdrawal IQD 100,000 at Erbil. Balance IQD 310,250', 'Refund of 23,500 IQD from Carrefour. Available balance 433,750 IQD', 'Available balance 410,250 IQD',
    // not bought after all, or not clear
    'Declined: purchase of IQD 23,500 at Family Mall. Insufficient funds.', 'Your OTP is 482911 for purchase of IQD 23,500 at Carrefour', 'Your card was charged 23,500 IQD. Available balance 410,250 IQD',
    'POS purchase IQD 12,000 MAZI SUPERMARKET 28-12-2026 14:33 Bal 398,250', 'Purchase of IQD 23,500 at Carrefour. Fee IQD 250. Balance IQD 386,500', 'Purchase of AED 50.00 at Carrefour. Available balance AED 1,200.00',
    'Carrefour 23,500 IQD approved. Avl Bal 410,250 IQD', 'Your card was charged 23,500 IQD at Carrefour.\nYour card was charged 5,000 IQD at KFC.', 'Purchase of IQD 23,500 at Carrefour on 31/12/2026',
    'Your bill of 35,000 IQD is due on 30/12/2026',
  ])('that is no clear purchase is refused whole: %s', (text) => {
    expect(read(text).draft.items).toEqual([])
    expect(read(text).problems).toHaveLength(1)
  })
  test.each([
    ['Asiacell balance 5000', 'Asiacell Balance 5000'], ['Korek balance 5000, taxi 4000', 'Korek Balance 5000, Taxi 4000'], ['balance 5000\ntaxi 4000', 'Balance 5000, Taxi 4000'],
    ['new balance shoes 90000', 'New Balance Shoe 90000'], ['The taxi charged me 5,000', 'Taxi 5000'], ['I charged my phone 5000', 'Phone 5000'], ['I paid your lunch 5000', 'Your Lunch 5000'],
    ['bank account fee 5000', 'Bank Account Fee 5000'], ['wallet 25000', 'Wallet 25000'], ['yesterday I made a purchase of 5000 dinars at KFC', 'Purchase 5000 at KFC'],
  ])('is not what he says himself: %s', (text, want) => {
    expect(read(text).problems).toEqual([])
    expect(said(text)).toBe(want)
  })
})

test('long gaps in a pasted text are read at once', () => {
  // With several patterns for the same spaces, this took half a minute.
  const gap = ' '.repeat(5000)
  const started = performance.now()
  for (const text of [`milk 3000\ntotal${gap}x`, `milk 3000\ncash (${gap}5${gap}x`, `your card${gap}available balance${gap}x`, `${gap}bought at${gap}x`]) {
    summaryLines(text)
    isBankMessage(text)
    cardPurchase(text, '2026-12-29')
  }
  expect(performance.now() - started).toBeLessThan(2000)
  expect(summaryLines(`milk 3000\ntotal${' '.repeat(40)}IQD   3,000`)).toMatchObject([{ kind: 'total', num: '3,000', cur: 'IQD' }])
})
