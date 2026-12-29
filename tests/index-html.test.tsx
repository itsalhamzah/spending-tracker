import 'fake-indexeddb/auto'
import { render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { expect, test, vi } from 'vitest'
import { App } from '../src/App'

vi.mock('../src/sync/sync', async (importOriginal) => ({ ...(await importOriginal<object>()), installSyncTriggers: () => () => {} }))

const html = readFileSync('index.html', 'utf8')
const page = () => new DOMParser().parseFromString(html, 'text/html')

/** An element as one line per tag, with only what decides how it looks. */
function looks(el: Element | null | undefined): string[] {
  if (!el) return ['missing']
  const classes = [...el.classList].filter((c) => !c.startsWith('lucide')).join(' ')
  const drawn = ['href', 'd', 'width', 'height', 'stroke-width', 'aria-label'].map((a) => el.getAttribute(a) ?? '').join(',')
  const text = el.children.length === 0 ? el.textContent : ''
  return [`${el.tagName === 'BUTTON' ? 'A' : el.tagName.toUpperCase()} ${classes} ${drawn} ${text}`, ...[...el.children].flatMap(looks)]
}

test('the frame shown before the app has loaded looks the same as the app on Home', async () => {
  const { container } = render(<App />)
  await screen.findByRole('heading', { name: 'Home' })
  const frame = page().getElementById('root')!
  for (const part of ['nav', '.add-button > svg', 'h1']) {
    expect(looks(frame.querySelector(part)), part).toEqual(looks(container.querySelector(part)))
  }
  // These three hold other things in the app, so only the boxes themselves are compared.
  for (const box of ['.add-button', 'main', 'div:has(> main)', 'div:has(> div > h1)', 'div:has(> h1)']) {
    expect(frame.querySelector(box)?.className.trim(), box).toBe(container.querySelector(box)?.className.trim())
  }
})

test('reopening on another screen, the frame does not say Home', () => {
  const script = /<script>([\s\S]+?)<\/script>/.exec(html)![1]
  const titleAt = (hash: string) => {
    document.body.innerHTML = page().body.innerHTML
    window.location.hash = hash
    new Function(script)()
    return [document.querySelector('h1')!.textContent, document.querySelectorAll('.text-accent').length]
  }
  for (const home of ['', '#/', '#/add']) expect(titleAt(home)).toEqual(['Home', 1])
  for (const other of ['#/history', '#/history?month=2026-12', '#/debts/Ali']) expect(titleAt(other)).toEqual(['', 0])
  document.body.innerHTML = ''
})
