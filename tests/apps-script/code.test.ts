import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'

const C = createRequire(import.meta.url)('../../apps-script/Code.js')

function deps(actions: Record<string, { lock: boolean; run: (data: unknown) => unknown }>, token: string | null = 'secret') {
  const locked: string[] = []
  return {
    locked,
    deps: {
      token,
      actions,
      withLock: (fn: () => unknown) => { locked.push('lock'); return fn() },
    },
  }
}
const ping = { lock: false, run: () => ({ sheetId: 's1' }) }
const body = (o: object) => JSON.stringify(o)

test('a body that is not JSON or has no action is a bad request', () => {
  const { deps: d } = deps({ ping })
  expect(C.handleRequest('not json', d)).toMatchObject({ ok: false, code: 'BAD_REQUEST' })
  expect(C.handleRequest('', d)).toMatchObject({ ok: false, code: 'BAD_REQUEST' })
  expect(C.handleRequest(body({ token: 'secret' }), d)).toMatchObject({ ok: false, code: 'BAD_REQUEST' })
})

test('a wrong or missing token is refused, even when no token is configured', () => {
  expect(C.handleRequest(body({ token: 'nope', action: 'ping' }), deps({ ping }).deps)).toMatchObject({ ok: false, code: 'AUTH' })
  expect(C.handleRequest(body({ action: 'ping' }), deps({ ping }).deps)).toMatchObject({ ok: false, code: 'AUTH' })
  expect(C.handleRequest(body({ action: 'ping' }), deps({ ping }, null).deps)).toMatchObject({ ok: false, code: 'AUTH' })
})

test('a known action returns its data; an unknown one is a bad request', () => {
  const { deps: d } = deps({ ping })
  expect(C.handleRequest(body({ token: 'secret', action: 'ping' }), d)).toEqual({ ok: true, data: { sheetId: 's1' } })
  expect(C.handleRequest(body({ token: 'secret', action: 'drop' }), d)).toMatchObject({ ok: false, code: 'BAD_REQUEST' })
})

test('thrown errors become SERVER unless they carry their own code', () => {
  const boom = { lock: false, run: () => { throw new Error('boom') } }
  const limited = { lock: false, run: () => { throw Object.assign(new Error('slow down'), { code: 'RATE_LIMIT' }) } }
  const { deps: d } = deps({ boom, limited })
  expect(C.handleRequest(body({ token: 'secret', action: 'boom' }), d)).toEqual({ ok: false, code: 'SERVER', message: 'boom' })
  expect(C.handleRequest(body({ token: 'secret', action: 'limited' }), d))
    .toEqual({ ok: false, code: 'RATE_LIMIT', message: 'slow down' })
})

test('locked actions run under the script lock and get {} when data is missing', () => {
  let seen: unknown
  const write = { lock: true, run: (data: unknown) => { seen = data; return { saved: 0 } } }
  const { deps: d, locked } = deps({ ping, write })
  C.handleRequest(body({ token: 'secret', action: 'ping' }), d)
  expect(locked).toEqual([])
  expect(C.handleRequest(body({ token: 'secret', action: 'write' }), d)).toEqual({ ok: true, data: { saved: 0 } })
  expect(locked).toEqual(['lock'])
  expect(seen).toEqual({})
})

test('badRequest errors carry the BAD_REQUEST code', () => {
  const strict = { lock: false, run: () => { throw C.badRequest('ids must be a list') } }
  expect(C.handleRequest(body({ token: 'secret', action: 'strict' }), deps({ strict }).deps))
    .toEqual({ ok: false, code: 'BAD_REQUEST', message: 'ids must be a list' })
})

test('the app no longer reads captures', () => {
  expect(existsSync(resolve(__dirname, '../../apps-script/Gemini.js'))).toBe(false)
})

test('record actions only accept the record tabs', () => {
  const { deps: d } = deps({ saveRecords: C.recordAction('save', () => 0), deleteRecords: C.recordAction('delete', () => 2) })
  expect(C.handleRequest(body({ token: 'secret', action: 'saveRecords', data: { tab: 'Items', records: [] } }), d)).toMatchObject({ code: 'BAD_REQUEST' })
  expect(C.handleRequest(body({ token: 'secret', action: 'saveRecords', data: { tab: 'Income', records: [] } }), d)).toEqual({ ok: true, data: { saved: 0 } })
  expect(C.handleRequest(body({ token: 'secret', action: 'saveRecords', data: { tab: 'Income' } }), d)).toMatchObject({ code: 'BAD_REQUEST' })
  expect(C.handleRequest(body({ token: 'secret', action: 'deleteRecords', data: { tab: 'Moves', ids: ['a'] } }), d)).toEqual({ ok: true, data: { deleted: 2 } })
  expect(C.handleRequest(body({ token: 'secret', action: 'deleteRecords', data: { tab: 'Moves', ids: 'a' } }), d)).toMatchObject({ code: 'BAD_REQUEST' })
})

test('a tab the script does not know is refused in words the phone recognises', () => {
  const { deps: d } = deps({ saveRecords: C.recordAction('save', () => 1) })
  const save = (tab: string) => C.handleRequest(body({ token: 'secret', action: 'saveRecords', data: { tab, records: [{}] } }), d)
  expect(save('Debts')).toEqual({ ok: true, data: { saved: 1 } })
  // sync.ts looks for these words to tell an old script from a real failure: keep them.
  expect(save('Nope')).toMatchObject({ code: 'BAD_REQUEST', message: expect.stringMatching(/^tab must be one of /) })
})

test('a Recurring save still returns its count when the reminder sync fails', () => {
  const R = createRequire(import.meta.url)('../../apps-script/Reminders.js')
  const action = C.recordAction('save', (_tab: string, list: unknown[]) => {
    R.withoutBlocking(() => { throw new Error('Calendar permission needed') })
    return list.length
  })
  expect(action.run({ tab: 'Recurring', records: [{ id: 'r1' }] })).toEqual({ saved: 1 })
})
