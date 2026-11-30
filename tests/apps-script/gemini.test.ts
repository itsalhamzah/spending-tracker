import { createRequire } from 'node:module'
import { expect, test } from 'vitest'
import { CATEGORIES, CURRENCIES, PAYMENT_METHODS, UNITS } from '../../src/domain/types'

const require = createRequire(import.meta.url)
const G = require('../../apps-script/Gemini.js')
const S = require('../../apps-script/Sheet.js')

const ctx = { today: '2026-11-30', default_currency: 'IQD', known_items: ['Tomato'], known_stores: ['Corner Shop'] }
const promptOf = (body: { contents: { parts: { text?: string }[] }[] }) => body.contents[0].parts.find((p) => p.text)!.text!
function codeOf(fn: () => unknown): string | undefined {
  try { fn() } catch (e) { return (e as { code?: string }).code }
  return undefined
}

test('builds a photo request', () => {
  const body = G.buildParseRequest('photo', 'image/jpeg', 'AAAA', ctx)
  const parts = body.contents[0].parts
  expect(parts).toContainEqual({ inline_data: { mime_type: 'image/jpeg', data: 'AAAA' } })
  const prompt = parts.find((p: { text?: string }) => p.text).text
  expect(prompt).toContain('2026-11-30'); expect(prompt).toContain('Tomato')
  expect(prompt).toContain('"3.000" and "3,000" both mean three thousand')
  expect(body.generationConfig.responseMimeType).toBe('application/json')
})

test('voice request mentions speech', () => {
  const body = G.buildParseRequest('voice', 'audio/wav', 'AAAA', ctx)
  expect(body.contents[0].parts.find((p: { text?: string }) => p.text).text).toContain('spoken')
})

test('only voice requests are introduced as speech; files as receipts', () => {
  expect(promptOf(G.buildParseRequest('voice', 'audio/wav', 'AAAA', ctx))).toContain('This is a spoken English description of purchases.')
  expect(promptOf(G.buildParseRequest('photo', 'image/jpeg', 'AAAA', ctx))).not.toContain('This is a spoken English description')
  expect(promptOf(G.buildParseRequest('file', 'application/pdf', 'AAAA', ctx))).toContain('PDF')
})

test('the prompt carries the context and every §7.5 rule', () => {
  const prompt = promptOf(G.buildParseRequest('photo', 'image/jpeg', 'AAAA', ctx))
  for (const text of ['Corner Shop', 'Café', 'zaincash', 'IQD', 'singular English', 'Reuse a known item name',
    'Arabic-Indic digits', 'unless the user says "each", "per kilo", "a kilo"', 'If there is no date, return null',
    '"yesterday"', 'never invent items', 'warnings'])
    expect(prompt).toContain(text)
})

test('the response schema enforces the fixed lists', () => {
  const schema = G.buildParseRequest('photo', 'image/jpeg', 'AAAA', ctx).generationConfig.responseJsonSchema
  const item = schema.properties.items.items
  expect(item.properties.category.enum).toEqual([...CATEGORIES])
  expect(item.properties.unit.enum).toEqual([...UNITS])
  expect(schema.properties.currency.enum).toEqual([...CURRENCIES, null])
  expect(schema.properties.payment_method.enum).toEqual([...PAYMENT_METHODS, null])
  expect(schema.required).toEqual(['store', 'date', 'currency', 'payment_method', 'receipt_total', 'items', 'warnings'])
})

test('Apps Script lists match the app lists', () => {
  expect(S.CATEGORY_LIST).toEqual([...CATEGORIES])
  expect(S.UNIT_LIST).toEqual([...UNITS])
  expect(S.PAYMENT_METHOD_LIST).toEqual([...PAYMENT_METHODS])
  expect(S.CURRENCY_LIST).toEqual([...CURRENCIES])
})

test('parseModelText rejects non-JSON', () => {
  expect(() => G.parseModelText('Sorry, I cannot read this')).toThrow('AI_FAILED')
  expect(() => G.parseModelText('')).toThrow('AI_FAILED')
})

test('parseModelText reads fenced JSON and marks failures AI_FAILED', () => {
  expect(G.parseModelText('```json\n{"store":"X"}\n```')).toEqual({ store: 'X' })
  expect(codeOf(() => G.parseModelText('nope'))).toBe('AI_FAILED')
})

test('normalizeParsed cleans model output', () => {
  const d = G.normalizeParsed({ store: 'X', date: '30/11/2026', currency: 'EUR', items: [
    { item: '', quantity: 1 },
    { item: 'Bread', quantity: '2', line_total: '1,000', category: 'Bakery', unit: 'loaf' }] })
  expect(d.date).toBeNull(); expect(d.currency).toBeNull(); expect(d.warnings).toEqual([])
  expect(d.items).toEqual([{ item: 'Bread', original_text: null, quantity: 2, unit: 'pc',
    unit_price: null, line_total: 1000, category: 'Other' }])
})

test('normalizeParsed keeps good values and rejects impossible ones', () => {
  const d = G.normalizeParsed({
    store: '  Mazi ', date: '2026-11-29', currency: 'USD', payment_method: 'qi', receipt_total: 12.5,
    items: [{ item: ' Tomato ', original_text: 'طماطة', quantity: 1.5, unit: 'kg', unit_price: 2, line_total: 3, category: 'Groceries' },
            { item: 'Discount', quantity: 1, unit: 'pc', line_total: -0.5, category: 'Groceries' },
            { item: 'Odd', quantity: 'many', unit_price: '1.2.3', line_total: 'free', category: 'Food', unit: 'pc' }],
    warnings: ['Line 3 is blurry', '', 7],
  })
  expect(d).toMatchObject({ store: 'Mazi', date: '2026-11-29', currency: 'USD', payment_method: 'qi', receipt_total: 12.5,
    warnings: ['Line 3 is blurry'] })
  expect(d.items[0]).toEqual({ item: 'Tomato', original_text: 'طماطة', quantity: 1.5, unit: 'kg', unit_price: 2, line_total: 3, category: 'Groceries' })
  expect(d.items[1].line_total).toBe(-0.5)
  expect(d.items[2]).toMatchObject({ quantity: null, unit_price: null, line_total: null })
  expect(G.normalizeParsed({ date: '2026-02-30', items: [] }).date).toBeNull()
  expect(codeOf(() => G.normalizeParsed(['not', 'an', 'object']))).toBe('AI_FAILED')
  expect(codeOf(() => G.normalizeParsed(null))).toBe('AI_FAILED')
})

test('draftFromModelText fails when nothing could be read', () => {
  expect(codeOf(() => G.draftFromModelText('{"items":[],"warnings":["Not a receipt"]}'))).toBe('AI_FAILED')
  expect(G.draftFromModelText('{"items":[{"item":"Tea","quantity":1,"unit":"pc","line_total":500,"category":"Café"}]}').items)
    .toHaveLength(1)
})

test('modelTextFromResponse joins the answer parts and skips thoughts', () => {
  expect(G.modelTextFromResponse({ candidates: [{ content: { parts: [{ text: 'plan', thought: true }, { text: '{"a":' }, { text: '1}' }] } }] }))
    .toBe('{"a":1}')
  expect(codeOf(() => G.modelTextFromResponse({ promptFeedback: { blockReason: 'SAFETY' } }))).toBe('AI_FAILED')
  expect(codeOf(() => G.modelTextFromResponse({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [] } }] }))).toBe('AI_FAILED')
})

test('classifyGeminiError', () => {
  expect(G.classifyGeminiError(429, '')).toBe('RATE_LIMIT')
  expect(G.classifyGeminiError(503, '')).toBe('AI_FAILED')
  expect(G.classifyGeminiError(400, 'bad')).toBe('AI_FAILED')
})

test('checkParseData validates the request and trims the context', () => {
  const ok = G.checkParseData({ kind: 'photo', mime: 'image/jpeg', base64: 'AAAA',
    context: { today: '2026-11-30', default_currency: 'EUR', known_items: Array(400).fill('x'), known_stores: 'nope' } })
  expect(ok.context).toEqual({ today: '2026-11-30', default_currency: 'IQD', known_items: Array(300).fill('x'), known_stores: [] })
  expect(codeOf(() => G.checkParseData({ kind: 'fax', mime: 'image/jpeg', base64: 'AAAA', context: ctx }))).toBe('BAD_REQUEST')
  expect(codeOf(() => G.checkParseData({ kind: 'photo', mime: 'image/jpeg', base64: '', context: ctx }))).toBe('BAD_REQUEST')
  expect(codeOf(() => G.checkParseData({ kind: 'photo', mime: 'image/jpeg', base64: 'AAAA', context: { today: 'today' } }))).toBe('BAD_REQUEST')
})
