import { useState } from 'react'
import { westernDigits } from '../../domain/money'
import { MAX_MONTHS } from '../../domain/types'

export type Every = ReturnType<typeof useEvery>

/** How often something comes, in months: one of the `usual` schedules, or any other whole number that is typed. */
export function useEvery(start: number, usual: readonly number[]) {
  const [custom, setCustom] = useState(!usual.includes(start))
  const [listed, setListed] = useState(start)
  const [text, setText] = useState(custom ? String(listed) : '2')
  const every = custom ? Number(/^\d+$/.exec(westernDigits(text).trim())?.[0]) : listed
  return {
    every, usual, custom, text, setText,
    error: every >= (custom ? 1 : 0) && every <= MAX_MONTHS ? null : `Enter the months as a whole number from 1 to ${MAX_MONTHS}`,
    chosen: custom ? 'custom' : listed,
    choose(value: string) {
      setCustom(value === 'custom')
      if (value !== 'custom') setListed(Number(value))
    },
  }
}
