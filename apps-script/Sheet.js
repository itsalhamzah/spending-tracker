/* Sheet access: the column layout (spec §7.3), row <-> record mapping, and batched reads and writes.
 * Pure functions are exported at the bottom for the Vitest tests; Apps Script ignores that line. */

const HEADERS = {
  Receipts: ['id', 'date', 'store', 'currency', 'fx_rate', 'payment_method', 'items_total',
    'receipt_total', 'source', 'receipt_image', 'note', 'created_at', 'updated_at', 'paid_from', 'recurring_id', 'trip'],
  Items: ['id', 'receipt_id', 'date', 'store', 'category', 'item', 'original_text', 'quantity', 'unit',
    'unit_price', 'line_total', 'currency', 'amount_iqd', 'payment_method', 'receipt_image', 'updated_at'],
  Budgets: ['category', 'monthly_limit_iqd', 'updated_at'],
  Income: ['id', 'date', 'amount', 'currency', 'fx_rate', 'amount_iqd', 'note', 'created_at', 'updated_at', 'kind', 'payday_id'],
  Savings: ['id', 'name', 'currency', 'goal', 'archived', 'created_at', 'updated_at'],
  Moves: ['id', 'date', 'type', 'savings_id', 'amount', 'currency', 'fx_rate', 'amount_iqd', 'note',
    'created_at', 'updated_at'],
  Recurring: ['id', 'name', 'category', 'amount', 'varies', 'currency', 'every_months', 'due_day', 'next_due',
    'pay_from', 'active', 'created_at', 'updated_at', 'note'],
  Debts: ['id', 'date', 'person', 'type', 'amount', 'currency', 'fx_rate', 'amount_iqd', 'due', 'paid_from',
    'let_go', 'note', 'created_at', 'updated_at'],
  // id is what the category column of the other tabs says; name is what the app shows for it.
  Categories: ['id', 'name', 'color', 'icon', 'position', 'hidden', 'created_at', 'updated_at'],
  // id is what the trip column of Receipts says; name is what the app shows for it. auto: a new purchase goes in it while it is on.
  Trips: ['id', 'name', 'start', 'end', 'auto', 'created_at', 'updated_at'],
  // Income that comes again, such as a salary. A row of Income that came from one has its id in payday_id.
  Paydays: ['id', 'name', 'kind', 'amount', 'currency', 'every_months', 'due_day', 'next_due', 'active', 'created_at', 'updated_at'],
}

// Tabs the generic saveRecords / deleteRecords actions may touch (all keyed by id).
const RECORD_TABS = ['Income', 'Savings', 'Moves', 'Recurring', 'Debts', 'Categories', 'Trips', 'Paydays']

const UNIT_LIST = ['pc', 'kg', 'g', 'l', 'ml', 'pack']
const PAYMENT_METHOD_LIST = ['cash', 'card', 'fib', 'zaincash', 'qi', 'other']
const CURRENCY_LIST = ['IQD', 'USD']
const SOURCE_LIST = ['photo', 'file', 'voice', 'manual', 'text', 'recurring']
const MOVE_TYPE_LIST = ['to_savings', 'from_savings', 'update']
const DEBT_TYPE_LIST = ['lent', 'borrowed', 'got_back', 'paid_back']
const MAX_MONTHS = 120 // months between two payments; the app has the same limit (src/domain/types.ts)

// How each column is read back. A list means "one of these values".
const FIELD_TYPES = {
  id: 'key', receipt_id: 'key', date: 'date', store: 'text', item: 'text', note: 'text',
  original_text: 'nullableText', receipt_image: 'nullableText',
  created_at: 'timestamp', updated_at: 'timestamp',
  fx_rate: 'number', items_total: 'number', quantity: 'number', unit_price: 'number',
  line_total: 'number', amount_iqd: 'number', monthly_limit_iqd: 'number', receipt_total: 'nullableNumber',
  category: 'requiredText', unit: UNIT_LIST, payment_method: PAYMENT_METHOD_LIST,
  currency: CURRENCY_LIST, source: SOURCE_LIST,
  paid_from: 'paidFrom', pay_from: 'paidFrom', recurring_id: 'nullableText', savings_id: 'nullableText',
  varies: 'boolean', active: 'boolean', archived: 'optionalBoolean',
  every_months: 'everyMonths', due_day: 'dueDay', type: MOVE_TYPE_LIST, name: 'requiredText',
  next_due: 'date', amount: 'number', goal: 'nullableNumber',
  person: 'requiredText', due: 'nullableDate', let_go: 'optionalBoolean',
  color: 'text', icon: 'text', position: 'nullableNumber', hidden: 'optionalBoolean',
  trip: 'text', kind: 'text', payday_id: 'nullableText', start: 'date', end: 'nullableDate', auto: 'optionalBoolean',
}

// Columns read differently on one tab. A debt's empty paid_from means no money moved, not everyday as on a receipt. A category
// or a trip without a name goes by its id.
const TAB_FIELD_TYPES = { Debts: { type: DEBT_TYPE_LIST, paid_from: 'text' }, Categories: { name: 'text' }, Trips: { name: 'text' } }

const INVALID = { invalid: true }

function isEmptyCell_(v) {
  return v === '' || v === null || v === undefined
}

function readNumber_(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : INVALID
  const s = String(v).replace(/[,\s]/g, '')
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : INVALID
}

function readCell_(type, v, formatDate) {
  if (Array.isArray(type)) {
    const s = isEmptyCell_(v) ? '' : String(v).trim()
    return type.indexOf(s) >= 0 ? s : INVALID
  }
  switch (type) {
    case 'key': {
      const s = isEmptyCell_(v) ? '' : String(v).trim()
      return s ? s : INVALID
    }
    case 'date':
    case 'nullableDate': {
      if (v instanceof Date) return isNaN(v.getTime()) ? INVALID : formatDate(v)
      const s = isEmptyCell_(v) ? '' : String(v).trim()
      if (s === '' && type === 'nullableDate') return null
      return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : INVALID
    }
    case 'text':
      return isEmptyCell_(v) ? '' : String(v).trim()
    case 'nullableText':
      return isEmptyCell_(v) || String(v).trim() === '' ? null : String(v).trim()
    case 'timestamp':
      if (v instanceof Date) return isNaN(v.getTime()) ? INVALID : v.toISOString()
      return isEmptyCell_(v) ? '' : String(v).trim()
    case 'number':
      return isEmptyCell_(v) ? INVALID : readNumber_(v)
    case 'nullableNumber':
      return isEmptyCell_(v) ? null : readNumber_(v)
    case 'paidFrom': {
      const s = isEmptyCell_(v) ? '' : String(v).trim()
      return s ? s : 'everyday'
    }
    case 'requiredText': {
      const s = isEmptyCell_(v) ? '' : String(v).trim()
      return s ? s : INVALID
    }
    case 'boolean':
    case 'optionalBoolean': {
      if (v === true || v === false) return v
      if (isEmptyCell_(v) && type === 'optionalBoolean') return false
      const s = isEmptyCell_(v) ? '' : String(v).trim().toUpperCase()
      return s === 'TRUE' ? true : s === 'FALSE' ? false : INVALID
    }
    case 'everyMonths': {
      const n = isEmptyCell_(v) ? INVALID : readNumber_(v)
      return n !== INVALID && Number.isInteger(n) && n >= 0 && n <= MAX_MONTHS ? n : INVALID
    }
    case 'dueDay': {
      const n = isEmptyCell_(v) ? INVALID : readNumber_(v)
      return n !== INVALID && Number.isInteger(n) && n >= 1 && n <= 31 ? n : INVALID
    }
  }
  return INVALID
}

/** A record (plain object) to a row in the tab's column order. null becomes an empty cell. */
function rowFromRecord(tab, record) {
  return HEADERS[tab].map(function (h) {
    return record[h] === null || record[h] === undefined ? '' : record[h]
  })
}

/** A row back to { record }, or to { column } when that cell can't be read. */
function readRow_(tab, row, formatDate) {
  const headers = HEADERS[tab]
  const own = TAB_FIELD_TYPES[tab] || {}
  const record = {}
  for (let c = 0; c < headers.length; c++) {
    const value = readCell_(own[headers[c]] || FIELD_TYPES[headers[c]], row[c], formatDate)
    if (value === INVALID) return { column: headers[c] }
    record[headers[c]] = value
  }
  return { record: record }
}

/** A row back to a record, or null when a cell can't be read (the row is then skipped and counted). */
function recordFromRow(tab, row, formatDate) {
  return readRow_(tab, row, formatDate).record || null
}

/**
 * One tab's rows as records, and the ones left out: { tab, row, id, column }, where `row` is the number the Sheet shows. The app
 * keeps its own copy of those by id. Of two rows with one id the first counts, as in planUpsert, or an edit in the app would
 * change a row that isn't the one it gets back. Blank rows are ignored.
 */
function readRows(tab, rows, formatDate) {
  const records = []
  const unreadable = []
  const seen = new Set()
  rows.forEach(function (row, i) {
    if (row.every(isEmptyCell_)) return
    const read = readRow_(tab, row, formatDate)
    const id = String(row[0]).trim() // the first column is the key of every tab
    const twice = !!read.record && seen.has(id)
    if (read.record && !twice) {
      seen.add(id)
      records.push(read.record)
      return
    }
    const left = { tab: tab, row: i + 2, id: id, column: twice ? HEADERS[tab][0] : read.column }
    if (twice) left.twice = true
    unreadable.push(left)
  })
  return { records: records, unreadable: unreadable }
}

/** Which records update an existing row (rowIndex counts data rows from 0) and which are appended. */
function planUpsert(existingIds, records, key) {
  key = key || 'id'
  const rowOf = new Map()
  existingIds.forEach(function (id, i) {
    const k = String(id)
    if (k !== '' && !rowOf.has(k)) rowOf.set(k, i)
  })
  const latest = new Map()
  records.forEach(function (r) { latest.set(String(r[key]), r) })
  const updates = []
  const appends = []
  latest.forEach(function (record, id) {
    if (rowOf.has(id)) updates.push({ rowIndex: rowOf.get(id), record: record })
    else appends.push(record)
  })
  return { updates: updates, appends: appends }
}

/** Data-row indexes holding this receipt's items, bottom first so deleting them doesn't shift the rest. */
function rowsToDeleteForReceipt(receiptIdColumn, receiptId) {
  const out = []
  for (let i = receiptIdColumn.length - 1; i >= 0; i--) if (String(receiptIdColumn[i]) === receiptId) out.push(i)
  return out
}

/** Number format for a column: dates as dates, numbers left alone, everything else plain text. */
function columnFormat(header) {
  const type = FIELD_TYPES[header]
  if (type === 'date' || type === 'nullableDate') return 'yyyy-mm-dd'
  const unformatted = ['number', 'nullableNumber', 'boolean', 'optionalBoolean', 'everyMonths', 'dueDay']
  return unformatted.indexOf(type) >= 0 ? null : '@'
}

/**
 * Which image link a receipt ends up with. An image sent with the receipt is always uploaded, even when the Sheet
 * already has one (the owner attached a new photo; a retry after a timeout may leave a spare file in Drive).
 * Without an image the receipt keeps its own link, or else the one the Sheet already holds.
 */
function receiptImagePlan(phoneUrl, sheetUrl, hasNewImage) {
  if (hasNewImage) return { url: null, upload: true }
  return { url: phoneUrl || sheetUrl || null, upload: false }
}

/** Header cells without the empty ones at the end. */
function trimHeaders(headers) {
  let n = headers.length
  while (n > 0 && String(headers[n - 1]).trim() === '') n--
  return headers.slice(0, n)
}

/**
 * The wanted header names that still need adding after the existing ones. Columns the owner added after the
 * app's own are left alone. Throws only when an app column is not where it belongs (an owner column is in the way).
 */
function missingColumns(existing, wanted, tab) {
  const have = trimHeaders(existing)
  const common = Math.min(have.length, wanted.length)
  for (let i = 0; i < common; i++) {
    if (have[i] !== wanted[i])
      throw new Error('Column ' + (i + 1) + ' of ' + tab + ' should be "' + wanted[i] + '" but is "' + have[i] + '". Move your own columns to the right of the app\'s columns.')
  }
  return wanted.slice(have.length)
}

/* ---------- Apps Script wrappers (not unit-tested) ---------- */

let cachedSpreadsheet_ = null

function spreadsheet_() {
  if (cachedSpreadsheet_) return cachedSpreadsheet_
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID')
  if (!id) throw new Error('Run setup() in the Apps Script editor first.')
  cachedSpreadsheet_ = SpreadsheetApp.openById(id)
  return cachedSpreadsheet_
}

const checkedTabs_ = {}

function formatColumns_(sheet, headers, from) {
  for (let c = from; c < headers.length; c++) {
    const format = columnFormat(headers[c])
    if (format) sheet.getRange(2, c + 1, Math.max(sheet.getMaxRows() - 1, 1), 1).setNumberFormat(format)
  }
}

/** The tab's sheet. A missing tab is created and an old one gets any new header columns, once per execution. */
function sheet_(tab) {
  const ss = spreadsheet_()
  let sheet = ss.getSheetByName(tab)
  if (checkedTabs_[tab] && sheet) return sheet
  const headers = HEADERS[tab]
  if (!sheet) {
    sheet = ss.insertSheet(tab)
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold')
    sheet.setFrozenRows(1)
    formatColumns_(sheet, headers, 0)
    if (sheet.getMaxColumns() > headers.length)
      sheet.deleteColumns(headers.length + 1, sheet.getMaxColumns() - headers.length)
  } else {
    const have = sheet.getLastColumn()
    const existing = trimHeaders(have > 0 ? sheet.getRange(1, 1, 1, have).getValues()[0].map(String) : [])
    const added = missingColumns(existing, headers, tab)
    if (added.length) {
      if (sheet.getMaxColumns() < headers.length) sheet.insertColumnsAfter(sheet.getMaxColumns(), headers.length - sheet.getMaxColumns())
      sheet.getRange(1, existing.length + 1, 1, added.length).setValues([added]).setFontWeight('bold')
      formatColumns_(sheet, headers, existing.length)
    }
  }
  checkedTabs_[tab] = true
  return sheet
}

function dataRows_(sheet, width) {
  const n = sheet.getLastRow() - 1
  return n > 0 ? sheet.getRange(2, 1, n, width).getValues() : []
}

function columnValues_(sheet, col) {
  const n = sheet.getLastRow() - 1
  return n > 0 ? sheet.getRange(2, col, n, 1).getValues().map(function (r) { return String(r[0]) }) : []
}

function appendRows_(sheet, rows) {
  if (!rows.length) return
  const start = sheet.getLastRow() + 1
  const missing = start + rows.length - 1 - sheet.getMaxRows()
  if (missing > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missing) // new rows copy the formats above
  sheet.getRange(start, 1, rows.length, rows[0].length).setValues(rows)
}

/** Deletes data rows given bottom-first, in runs of neighbouring rows. */
function deleteRows_(sheet, descIndexes) {
  if (!descIndexes.length) return
  // Sheets refuses to delete every non-frozen row, so keep a spare empty row at the bottom.
  if (sheet.getMaxRows() === sheet.getLastRow()) sheet.insertRowAfter(sheet.getMaxRows())
  let i = 0
  while (i < descIndexes.length) {
    let j = i
    while (j + 1 < descIndexes.length && descIndexes[j + 1] === descIndexes[j] - 1) j++
    sheet.deleteRows(descIndexes[j] + 2, j - i + 1)
    i = j + 1
  }
}

function pickColumns_(tab, source) {
  const record = {}
  HEADERS[tab].forEach(function (h) { record[h] = source[h] === undefined ? null : source[h] })
  return record
}

function upsertRecords_(tab, records, key) {
  if (!records.length) return
  const sheet = sheet_(tab)
  const width = HEADERS[tab].length
  const plan = planUpsert(columnValues_(sheet, HEADERS[tab].indexOf(key) + 1), records, key)
  plan.updates.forEach(function (u) {
    sheet.getRange(u.rowIndex + 2, 1, 1, width).setValues([rowFromRecord(tab, u.record)])
  })
  appendRows_(sheet, plan.appends.map(function (r) { return rowFromRecord(tab, r) }))
}

function upsertRecords(tab, records) {
  upsertRecords_(tab, records.map(function (r) { return pickColumns_(tab, r) }), 'id')
  return records.length
}

/** Deletes rows of a record tab by id. Returns how many rows were removed. */
function deleteRecordsById(tab, ids) {
  const wanted = new Set(ids.map(String))
  const sheet = sheet_(tab)
  const column = columnValues_(sheet, 1)
  const rows = []
  for (let i = column.length - 1; i >= 0; i--) if (wanted.has(column[i])) rows.push(i)
  deleteRows_(sheet, rows)
  return rows.length
}

function existingReceiptImage_(receiptId) {
  const sheet = sheet_('Receipts')
  const index = columnValues_(sheet, 1).indexOf(receiptId)
  if (index < 0) return null
  const url = sheet.getRange(index + 2, HEADERS.Receipts.indexOf('receipt_image') + 1).getValue()
  return url ? String(url) : null
}

/** Saves one receipt with its items: image first, then the receipt row, then its item rows replaced. */
function upsertReceiptBundle(bundle) {
  if (!bundle || !bundle.receipt || !bundle.receipt.id) throw badRequest('Each bundle needs a receipt with an id.')
  const receipt = pickColumns_('Receipts', bundle.receipt)
  const items = (bundle.items || []).map(function (i) { return pickColumns_('Items', i) })

  const hasImage = !!bundle.image
  const plan = receiptImagePlan(receipt.receipt_image, hasImage ? null : existingReceiptImage_(receipt.id), hasImage)
  receipt.receipt_image = plan.upload ? saveReceiptFile(receipt, bundle.image) : plan.url
  items.forEach(function (i) {
    i.receipt_id = receipt.id
    i.receipt_image = receipt.receipt_image
  })

  upsertRecords_('Receipts', [receipt], 'id')
  const itemsSheet = sheet_('Items')
  deleteRows_(itemsSheet, rowsToDeleteForReceipt(columnValues_(itemsSheet, 2), receipt.id))
  appendRows_(itemsSheet, items.map(function (i) { return rowFromRecord('Items', i) }))
  return { id: receipt.id, receipt_image: receipt.receipt_image || null }
}

/** Deletes receipts and their items. Returns how many receipt rows were removed. */
function deleteReceiptsById(ids) {
  const wanted = new Set(ids.map(String))
  const bottomUp = function (column) {
    const out = []
    for (let i = column.length - 1; i >= 0; i--) if (wanted.has(column[i])) out.push(i)
    return out
  }
  const receiptsSheet = sheet_('Receipts')
  const receiptRows = bottomUp(columnValues_(receiptsSheet, 1))
  deleteRows_(receiptsSheet, receiptRows)
  const itemsSheet = sheet_('Items')
  deleteRows_(itemsSheet, bottomUp(columnValues_(itemsSheet, 2)))
  return receiptRows.length
}

function upsertBudgets(budgets) {
  upsertRecords_('Budgets', budgets.map(function (b) { return pickColumns_('Budgets', b) }), 'category')
  return budgets.length
}

/** Everything in the Sheet. Rows that can't be read are skipped, counted and named; blank rows are ignored. */
function readAll() {
  const tz = Session.getScriptTimeZone()
  const formatDate = function (d) { return Utilities.formatDate(d, tz, 'yyyy-MM-dd') }
  let unreadable = []
  const read = function (tab) {
    const found = readRows(tab, dataRows_(sheet_(tab), HEADERS[tab].length), formatDate)
    unreadable = unreadable.concat(found.unreadable)
    return found.records
  }
  const receipts = read('Receipts')
  const items = read('Items')
  const budgets = read('Budgets')
  const income = read('Income')
  const savings = read('Savings')
  const moves = read('Moves')
  const recurring = read('Recurring')
  const debts = read('Debts')
  const categories = read('Categories')
  const trips = read('Trips')
  const paydays = read('Paydays')
  // payment_details tells the app that payments may have a note and repeat after any number of months: until then it keeps both on the phone.
  // A list of categories, also an empty one, tells it that rows with any category are read: until then it keeps those there too.
  // A list of trips, also an empty one, does the same for trips and paydays, for the trip of a receipt and for the kind of income.
  return { payment_details: true, receipts: receipts, items: items, budgets: budgets, income: income, savings: savings, moves: moves, recurring: recurring, debts: debts, categories: categories, trips: trips, paydays: paydays, skipped: unreadable.length, unreadable: unreadable }
}

if (typeof module !== 'undefined') module.exports = { HEADERS, UNIT_LIST, PAYMENT_METHOD_LIST, CURRENCY_LIST, SOURCE_LIST, DEBT_TYPE_LIST, RECORD_TABS, rowFromRecord, recordFromRow, readRows, planUpsert, rowsToDeleteForReceipt, columnFormat, missingColumns, receiptImagePlan, readAll }
