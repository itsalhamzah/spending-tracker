// The real apps-script/*.js running over a pretend Google: a Sheet, a Drive folder and mail that live in memory.
import { existsSync, readFileSync } from 'node:fs'
import vm from 'node:vm'

type Cell = unknown
const blank = (c: Cell) => c === '' || c === undefined

export class Tab {
  rows: Cell[][] = [] // the first one is the header
  name: string
  #size = 1000
  constructor(name: string) { this.name = name }
  setName(name: string) { this.name = name; return this }
  setFrozenRows() { return this }
  getMaxRows() { return Math.max(this.#size, this.rows.length) }
  getMaxColumns() { return 26 }
  deleteColumns() {}
  insertColumnsAfter() {}
  insertRowsAfter(_after: number, n: number) { this.#size += n }
  insertRowAfter() { this.#size++ }
  getLastRow() { return this.rows.findLastIndex((r) => !r.every(blank)) + 1 }
  getLastColumn() { return this.rows[0]?.length ?? 0 }
  deleteRows(at: number, n: number) { this.rows.splice(at - 1, n); this.#size -= n }
  getRange(row: number, col: number, height = 1, width = 1) {
    const range = {
      getValues: () => Array.from({ length: height }, (_, i) => Array.from({ length: width }, (_, j) => this.rows[row - 1 + i]?.[col - 1 + j] ?? '')),
      getValue: () => range.getValues()[0][0],
      setValues: (values: Cell[][]) => {
        while (this.rows.length < row - 1 + values.length) this.rows.push([])
        values.forEach((cells, i) => cells.forEach((cell, j) => { this.rows[row - 1 + i][col - 1 + j] = cell }))
        return range
      },
      setFontWeight: () => range,
      setNumberFormat: () => range,
    }
    return range
  }
}

export class Google {
  tabs: Tab[] = []
  props: Record<string, string> = { APP_TOKEN: 'secret', SHEET_ID: 'sheet1', RECEIPTS_FOLDER_ID: 'receipts' }
  mail: Array<{ subject: string; body: string }> = []
  /** Files copied into each Drive folder, by the folder's id. */
  folders: Record<string, string[]> = {}
  now = new Date('2026-12-30T08:00:00+03:00')
  /** What each request asked for, with the reason when it failed. */
  log: string[] = []
  /** Set to make copying the Sheet fail. */
  copyFails: string | null = null
  /** Set to make sending an email fail. */
  mailFails: string | null = null
  #context: vm.Context
  /** Where the script comes from. A file that isn't there is taken from apps-script/. Set it to update the script. */
  scripts: string

  constructor(scripts = 'apps-script') {
    this.scripts = scripts
    const now = () => this.now
    const folder = (id: string) => ({ getId: () => id, getUrl: () => `drive://${id}`, isTrashed: () => false })
    const book = {
      getSheetByName: (name: string) => this.tabs.find((t) => t.name === name) ?? null,
      insertSheet: (name: string) => { const tab = new Tab(name); this.tabs.push(tab); return tab },
      getUrl: () => 'sheet://sheet1',
    }
    this.#context = vm.createContext({
      console: { log() {}, error() {} }, JSON,
      // A date cell comes from outside the script, so `instanceof Date` has to know those too.
      Date: class extends Date { constructor(...a: []) { super(...(a.length ? a : ([now()] as unknown as []))) } static now() { return now().getTime() } static [Symbol.hasInstance](d: unknown) { return Object.prototype.toString.call(d) === '[object Date]' } },
      PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => this.props[k] ?? null, setProperty: (k: string, v: string) => { this.props[k] = v } }) },
      SpreadsheetApp: { openById: () => book, flush() {} },
      LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
      Session: { getScriptTimeZone: () => 'Asia/Baghdad', getEffectiveUser: () => ({ getEmail: () => 'me@example.com' }) },
      // In Sweden a day is written as the script asks for it: yyyy-MM-dd.
      Utilities: { formatDate: (d: Date, zone: string) => d.toLocaleDateString('sv-SE', { timeZone: zone }) },
      ContentService: { MimeType: {}, createTextOutput: (text: string) => ({ setMimeType: () => ({ text }) }) },
      MailApp: { sendEmail: (_to: string, subject: string, body: string) => { if (this.mailFails) throw new Error(this.mailFails); this.mail.push({ subject, body }) } },
      CalendarApp: { getCalendarById: () => null, createCalendar: () => ({ getId: () => 'money', getEvents: () => [], createEvent: () => ({ setTag() {}, getPopupReminders: () => [4320, 0] }) }) },
      DriveApp: {
        getFolderById: (id: string) => { if (id !== 'receipts' && !this.folders[id]) throw new Error('No item with the given ID could be found.'); return folder(id) },
        createFolder: (name: string) => { const id = `${name} ${Object.keys(this.folders).length + 1}`; this.folders[id] = []; return folder(id) },
        getFileById: () => ({ makeCopy: (name: string, into: { getId: () => string }) => { if (this.copyFails) throw new Error(this.copyFails); this.folders[into.getId()].push(name) } }),
      },
    })
  }

  /** Every request is a new run of the script, so what it remembers between its functions starts empty. */
  #run(code: string, more: object = {}): unknown {
    const from = (f: string) => (existsSync(`${this.scripts}/${f}`) ? this.scripts : 'apps-script')
    const source = ['Sheet.js', 'Drive.js', 'Reminders.js', 'Quiet.js', 'Backup.js', 'Code.js'].map((f) => readFileSync(`${from(f)}/${f}`, 'utf8')).join('\n')
    return vm.runInContext(`(function () { ${source}\n return ${code} })()`, Object.assign(this.#context, more))
  }
  dailyCheck() { this.#run('dailyCheck()') }

  /** Stands in for fetch(): the phone talks to the script's doPost. */
  fetch = async (_url: string, init: { body: string }) => {
    const text = this.#run('doPost({ postData: { contents: BODY } }).text', { BODY: init.body }) as string
    const reply = JSON.parse(text)
    this.log.push(JSON.parse(init.body).action + (reply.ok ? '' : ` failed: ${reply.message}`))
    return { ok: true, status: 200, text: async () => text }
  }

  tab(name: string): Tab { return this.tabs.find((t) => t.name === name)! }
  /** The row with this id, or undefined. */
  row(tab: string, id: string) { return this.tab(tab).rows.find((r) => r[0] === id) }
  /** Changes one cell by hand. */
  type(tab: string, id: string, column: string, value: Cell) { this.row(tab, id)![this.tab(tab).rows[0].indexOf(column)] = value }
}
