/* The web app: one POST endpoint, a shared-token check, and setup(). See the README for deploying. */

const PASS_THROUGH_CODES = ['BAD_REQUEST', 'RATE_LIMIT', 'AI_FAILED']

function badRequest(message) {
  const error = new Error(message)
  error.code = 'BAD_REQUEST'
  return error
}

function fail_(code, message) {
  return { ok: false, code: code, message: message }
}

/**
 * Routes one request body. deps = { token, actions: { name: { lock, run(data) } }, withLock(fn) }.
 * Kept free of Apps Script services so it can be unit-tested.
 */
function handleRequest(contents, deps) {
  let request
  try {
    request = JSON.parse(contents)
  } catch (e) {
    return fail_('BAD_REQUEST', 'The request body is not JSON.')
  }
  if (!request || typeof request !== 'object' || typeof request.action !== 'string' || !request.action)
    return fail_('BAD_REQUEST', 'The request has no action.')
  if (!deps.token || request.token !== deps.token) return fail_('AUTH', 'Wrong or missing token.')

  const action = Object.prototype.hasOwnProperty.call(deps.actions, request.action) ? deps.actions[request.action] : null
  if (!action) return fail_('BAD_REQUEST', 'Unknown action: ' + request.action)
  const data = request.data === null || request.data === undefined ? {} : request.data
  try {
    const result = action.lock ? deps.withLock(function () { return action.run(data) }) : action.run(data)
    return { ok: true, data: result }
  } catch (err) {
    const code = err && PASS_THROUGH_CODES.indexOf(err.code) >= 0 ? err.code : 'SERVER'
    return fail_(code, err && err.message ? err.message : String(err))
  }
}

/* ---------- Apps Script entry points (not unit-tested) ---------- */

function doPost(e) {
  const result = handleRequest(e && e.postData ? e.postData.contents : '', {
    token: PropertiesService.getScriptProperties().getProperty('APP_TOKEN'),
    actions: apiActions_(),
    withLock: withScriptLock_,
  })
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON)
}

/** Lets you check the deployment by opening the /exec URL in a browser. Returns no data. */
function doGet() {
  return ContentService.createTextOutput('Spending Tracker API is running.')
}

function list_(value, name) {
  if (!Array.isArray(value)) throw badRequest(name + ' must be a list.')
  return value
}

function apiActions_() {
  return {
    ping: { lock: false, run: ping_ },
    // Reading a capture takes seconds and writes nothing, so it doesn't hold the lock.
    parse: { lock: false, run: function (d) { return parseCapture(d) } },
    upsertReceipts: { lock: true, run: function (d) { return { saved: list_(d.receipts, 'receipts').map(function (b) { return upsertReceiptBundle(b) }) } } },
    deleteReceipts: { lock: true, run: function (d) { return { deleted: deleteReceiptsById(list_(d.ids, 'ids')) } } },
    saveBudgets: { lock: true, run: function (d) { return { saved: upsertBudgets(list_(d.budgets, 'budgets')) } } },
    // Reads take the lock too, so a pull never sees a receipt whose items are halfway through being replaced.
    pull: { lock: true, run: function () { return readAll() } },
  }
}

function withScriptLock_(fn) {
  const lock = LockService.getScriptLock()
  lock.waitLock(20000)
  try {
    return fn()
  } finally {
    lock.releaseLock()
  }
}

function ping_() {
  const props = PropertiesService.getScriptProperties()
  const sheetId = props.getProperty('SHEET_ID')
  const folderId = props.getProperty('RECEIPTS_FOLDER_ID')
  if (!sheetId || !folderId) throw new Error('Run setup() in the Apps Script editor first.')
  return {
    sheetId: sheetId,
    sheetUrl: SpreadsheetApp.openById(sheetId).getUrl(),
    folderUrl: DriveApp.getFolderById(folderId).getUrl(),
  }
}

/** Run once from the editor. Creates the Sheet, the receipts folder and the app token. Safe to run again. */
function setup() {
  const props = PropertiesService.getScriptProperties()
  if (!props.getProperty('APP_TOKEN')) {
    props.setProperty('APP_TOKEN', Utilities.getUuid())
    Logger.log('APP_TOKEN (paste this into the app\'s Settings): ' + props.getProperty('APP_TOKEN'))
  }
  if (props.getProperty('SHEET_ID')) {
    Logger.log('Already set up. Sheet: ' + SpreadsheetApp.openById(props.getProperty('SHEET_ID')).getUrl())
    return
  }

  const ss = SpreadsheetApp.create('Spending Tracker')
  ss.setSpreadsheetTimeZone('Asia/Baghdad') // same zone as the script, so date cells read back as the same day
  Object.keys(HEADERS).forEach(function (tab, index) {
    const sheet = index === 0 ? ss.getSheets()[0].setName(tab) : ss.insertSheet(tab, index)
    const headers = HEADERS[tab]
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold')
    sheet.setFrozenRows(1)
    headers.forEach(function (h, c) {
      const format = columnFormat(h)
      if (format) sheet.getRange(2, c + 1, sheet.getMaxRows() - 1, 1).setNumberFormat(format)
    })
    if (sheet.getMaxColumns() > headers.length)
      sheet.deleteColumns(headers.length + 1, sheet.getMaxColumns() - headers.length)
  })

  const folder = DriveApp.createFolder('Spending Tracker Receipts')
  props.setProperties({ SHEET_ID: ss.getId(), RECEIPTS_FOLDER_ID: folder.getId() })
  Logger.log('Sheet: ' + ss.getUrl())
  Logger.log('Receipts folder: ' + folder.getUrl())
}

if (typeof module !== 'undefined') module.exports = { handleRequest, badRequest }
