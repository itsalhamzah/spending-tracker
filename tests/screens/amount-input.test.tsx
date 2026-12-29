import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import type { Currency } from '../../src/domain/types'
import { AmountInput } from '../../src/screens/components/AmountInput'
import { Sheet } from '../../src/screens/components/Sheet'
import { cursorAfter, groupWhileTyping } from '../../src/screens/components/typing'

function Box({ currency = 'IQD', start = '' }: { currency?: Currency; start?: string }) {
  const [text, setText] = useState(start)
  return <AmountInput label="Amount" value={text} currency={currency} onChange={setText} />
}
const box = () => screen.getByLabelText<HTMLInputElement>('Amount')

test.each([
  ['50000', 'IQD', '50,000'], ['5', 'IQD', '5'], ['', 'IQD', ''], ['1250000', 'IQD', '1,250,000'], ['5.000', 'IQD', '5,000'], ['٥٠٠٠', 'IQD', '5,000'],
  ['-5000', 'IQD', '-5,000'], ['007', 'IQD', '7'], ['5 000 IQD', 'IQD', '5,000'], ['12.5', 'USD', '12.5'], ['12.', 'USD', '12.'], ['1234.567', 'USD', '1,234.56'],
] as const)('typed %s (%s) shows %s', (typed, currency, shown) => { expect(groupWhileTyping(typed, currency)).toBe(shown) })

test('the cursor stays after the same digits', () => {
  expect(cursorAfter('50,000', 0)).toBe(6)
  expect(cursorAfter('50,000', 3)).toBe(3)
  expect(cursorAfter('50,000', 5)).toBe(0)
})

test('commas appear while typing', async () => {
  render(<Box />)
  await userEvent.type(box(), '250000')
  expect(box()).toHaveValue('250,000')
})

test('a digit added in the middle goes where the cursor is', async () => {
  render(<Box start="50,000" />)
  await userEvent.type(box(), '7', { initialSelectionStart: 1, initialSelectionEnd: 1 })
  expect(box()).toHaveValue('570,000')
  expect(box().selectionStart).toBe(2)
})

test('000 adds the thousands, for dinars only, once there is a number', async () => {
  const { unmount } = render(<Box />)
  expect(screen.getByRole('button', { name: 'Add three zeros' })).toBeDisabled()
  await userEvent.type(box(), '25')
  await userEvent.click(screen.getByRole('button', { name: 'Add three zeros' }))
  expect(box()).toHaveValue('25,000')
  unmount()
  render(<Box currency="USD" />)
  expect(screen.queryByRole('button', { name: 'Add three zeros' })).toBeNull()
})

test('000 leaves the cursor at the end, so the next digit goes there', async () => {
  render(<Box />)
  await userEvent.type(box(), '25')
  await userEvent.click(screen.getByRole('button', { name: 'Add three zeros' }))
  await userEvent.keyboard('0')
  expect(box()).toHaveValue('250,000')
})

test('a tap on an amount selects it all, so typing replaces it', async () => {
  render(<Box start="4,000" />)
  await userEvent.pointer({ target: box(), offset: 0, keys: '[MouseLeft]' })
  await userEvent.keyboard('4500')
  expect(box()).toHaveValue('4,500')
})

test('letters over a selected amount leave it there, still selected', async () => {
  render(<Box start="4,000" />)
  await userEvent.click(box())
  await userEvent.keyboard('x')
  expect(box()).toHaveValue('4,000')
  await userEvent.keyboard('4500')
  expect(box()).toHaveValue('4,500')
})

test('a second tap places the cursor, to change one digit', async () => {
  render(<Box start="4,000" />)
  await userEvent.click(box())
  await userEvent.pointer({ target: box(), offset: 1, keys: '[MouseLeft]' })
  expect([box().selectionStart, box().selectionEnd]).toEqual([1, 1])
  await userEvent.keyboard('5')
  expect(box()).toHaveValue('45,000')
})

test('Backspace after a comma takes the digit before it', async () => {
  render(<Box start="4,500" />)
  await userEvent.type(box(), '{Backspace}7', { initialSelectionStart: 2, initialSelectionEnd: 2 })
  expect(box()).toHaveValue('7,500')
})

test('Tab selects the amount too, and a tap after it places the cursor', async () => {
  render(<Box start="4,000" />)
  await userEvent.tab()
  expect([box().selectionStart, box().selectionEnd]).toEqual([0, 5])
  await userEvent.pointer({ target: box(), offset: 5, keys: '[MouseLeft]' })
  await userEvent.keyboard('0')
  expect(box()).toHaveValue('40,000')
})

test('a sheet closes with its X, Escape or a tap outside, not a tap inside', async () => {
  const close = vi.fn()
  render(<Sheet title="Lent to Ali" onClose={close}><p>inside</p></Sheet>)
  expect(screen.getByRole('dialog', { name: 'Lent to Ali' })).toHaveFocus()
  await userEvent.click(screen.getByText('inside'))
  expect(close).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Close' }))
  await userEvent.keyboard('{Escape}')
  await userEvent.click(screen.getByRole('dialog').parentElement!)
  expect(close).toHaveBeenCalledTimes(3)
})
