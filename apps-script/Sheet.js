/* Sheet access: the column layout (spec §7.3), row <-> record mapping, and batched reads and writes.
 * Pure functions are exported at the bottom for the Vitest tests; Apps Script ignores that line. */

const HEADERS = {
  Receipts: ['id', 'date', 'store', 'currency', 'fx_rate', 'payment_method', 'items_total',
    'receipt_total', 'source', 'receipt_image', 'note', 'created_at', 'updated_at'],
  Items: ['id', 'receipt_id', 'date', 'store', 'category', 'item', 'original_text', 'quantity', 'unit',
    'unit_price', 'line_total', 'currency', 'amount_iqd', 'payment_method', 'receipt_image', 'updated_at'],
  Budgets: ['category', 'monthly_limit_iqd', 'updated_at'],
}

const CATEGORY_LIST = ['Food', 'Groceries', 'Transport', 'Shopping', 'Health', 'Café', 'Bills', 'Other']
const UNIT_LIST = ['pc', 'kg', 'g', 'l', 'ml', 'pack']
const PAYMENT_METHOD_LIST = ['cash', 'card', 'fib', 'zaincash', 'qi', 'other']
const CURRENCY_LIST = ['IQD', 'USD']
const SOURCE_LIST = ['photo', 'file', 'voice', 'manual']

// How each column is read back. A list means "one of these values".
const FIELD_TYPES = {
  id: 'key', receipt_id: 'key', date: 'date', store: 'text', item: 'text', note: 'text',
  original_text: 'nullableText', receipt_image: 'nullableText',
  created_at: 'timestamp', updated_at: 'timestamp',
  fx_rate: 'number', items_total: 'number', quantity: 'number', unit_price: 'number',
  line_total: 'number', amount_iqd: 'number', monthly_limit_iqd: 'number', receipt_total: 'nullableNumber',
  category: CATEGORY_LIST, unit: UNIT_LIST, payment_method: PAYMENT_METHOD_LIST,
  currency: CURRENCY_LIST, source: SOURCE_LIST,
}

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
    case 'date': {
      if (v instanceof Date) return isNaN(v.getTime()) ? INVALID : formatDate(v)
      const s = isEmptyCell_(v) ? '' : String(v).trim()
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
  }
  return INVALID
}

/** A record (plain object) to a row in the tab's column order. null becomes an empty cell. */
function rowFromRecord(tab, record) {
  return HEADERS[tab].map(function (h) {
    return record[h] === null || record[h] === undefined ? '' : record[h]
  })
}

/** A row back to a record, or null when a cell can't be read (the row is then skipped and counted). */
function recordFromRow(tab, row, formatDate) {
  const headers = HEADERS[tab]
  const record = {}
  for (let c = 0; c < headers.length; c++) {
    const value = readCell_(FIELD_TYPES[headers[c]], row[c], formatDate)
    if (value === INVALID) return null
    record[headers[c]] = value
  }
  return record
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
  if (header === 'date') return 'yyyy-mm-dd'
  const type = FIELD_TYPES[header]
  return type === 'number' || type === 'nullableNumber' ? null : '@'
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

function sheet_(tab) {
  const sheet = spreadsheet_().getSheetByName(tab)
  if (!sheet) throw new Error('The Sheet is missing its "' + tab + '" tab.')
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

  // A retry after a timeout may resend an image the server already saved: reuse that file.
  if (!receipt.receipt_image) receipt.receipt_image = existingReceiptImage_(receipt.id)
  if (!receipt.receipt_image && bundle.image) receipt.receipt_image = saveReceiptFile(receipt, bundle.image)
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

/** Everything in the Sheet. Rows that can't be read are skipped and counted; blank rows are ignored. */
function readAll() {
  const tz = Session.getScriptTimeZone()
  const formatDate = function (d) { return Utilities.formatDate(d, tz, 'yyyy-MM-dd') }
  let skipped = 0
  const read = function (tab) {
    const out = []
    dataRows_(sheet_(tab), HEADERS[tab].length).forEach(function (row) {
      if (row.every(isEmptyCell_)) return
      const record = recordFromRow(tab, row, formatDate)
      if (record) out.push(record)
      else skipped++
    })
    return out
  }
  const receipts = read('Receipts')
  const items = read('Items')
  const budgets = read('Budgets')
  return { receipts: receipts, items: items, budgets: budgets, skipped: skipped }
}

if (typeof module !== 'undefined') module.exports = { HEADERS, CATEGORY_LIST, UNIT_LIST, PAYMENT_METHOD_LIST, CURRENCY_LIST, SOURCE_LIST, rowFromRecord, recordFromRow, planUpsert, rowsToDeleteForReceipt, columnFormat }
