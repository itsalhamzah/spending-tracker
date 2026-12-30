import { createRequire } from 'node:module'
import { beforeEach, expect, test } from 'vitest'
import { Google } from './google'

const B = createRequire(import.meta.url)('../../apps-script/Backup.js')

let google: Google
beforeEach(async () => {
  google = new Google()
  await google.fetch('', { body: JSON.stringify({ token: 'secret', action: 'pull' }) }) // makes the tabs
})
const on = (day: string) => { google.now = new Date(`${day}T08:00:00+03:00`); google.dailyCheck() }
const pulled = async () => JSON.parse(await (await google.fetch('', { body: JSON.stringify({ token: 'secret', action: 'pull' }) })).text()).data
const copies = () => Object.values(google.folders)

test('a copy is due when this month has none', () => {
  expect(B.backupDue(null, '2026-12-30')).toBe(true)
  expect(B.backupDue('2026-12-01', '2026-12-31')).toBe(false)
  expect(B.backupDue('2026-12-31', '2027-01-01')).toBe(true)
  expect(B.backupDue('2027-01-01', '2026-12-31')).toBe(false)
})

test('the daily check copies the Sheet once a month, and the app hears of the newest copy', async () => {
  expect((await pulled()).backup).toBeNull()
  for (const day of ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-02-03']) on(day)
  expect(copies()).toEqual([['Spending Tracker 2026-12-30', 'Spending Tracker 2027-01-01', 'Spending Tracker 2027-02-03']])
  expect((await pulled()).backup).toEqual({ date: '2027-02-03', url: expect.stringContaining('https://drive.google.com/drive/folders/Spending Tracker Backups') })
  expect(google.mail).toEqual([])
})

test('a copy that fails is said in the email and tried again the next day', () => {
  google.copyFails = 'Service error: Drive'
  on('2027-01-01')
  expect(google.mail).toEqual([{ subject: 'Spending Tracker: no monthly copy', body: expect.stringContaining('Service error: Drive') }])
  google.copyFails = null
  on('2027-01-02')
  expect(copies()).toEqual([['Spending Tracker 2027-01-02']])
  expect(google.mail).toHaveLength(1)
})

test('a deleted folder is made again', () => {
  on('2026-12-30')
  google.folders = {}
  on('2027-01-01')
  expect(copies()).toEqual([['Spending Tracker 2027-01-01']])
})
