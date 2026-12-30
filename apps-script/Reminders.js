/* Calendar reminders and the daily email for the Recurring tab. The daily check also makes the monthly copy (Backup.js) and
 * sends the note when nothing was added for a while (Quiet.js). */

const REMINDER_APP_LINK = 'https://itsalhamzah.github.io/spending-tracker/'
const REMINDER_MINUTES = [4320, 0] // 3 days before, and at the time of the event
const REMINDER_DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const REMINDER_MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function reminderDayNumber_(date) {
  const p = date.split('-')
  return Math.round(Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000)
}

/** Whole days from `today` to `date` (negative when `date` is past). Both 'YYYY-MM-DD'. */
function reminderDays_(date, today) {
  return reminderDayNumber_(date) - reminderDayNumber_(today)
}

function reminderGroup_(digits) {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function reminderMoney_(amount, currency) {
  if (currency === 'USD') {
    const cents = Math.round(Math.abs(amount) * 100)
    const whole = Math.floor(cents / 100)
    const frac = String(cents % 100)
    return (amount < 0 ? '-' : '') + '$' + reminderGroup_(String(whole)) + '.' + (frac.length < 2 ? '0' + frac : frac)
  }
  return (amount < 0 ? '-' : '') + reminderGroup_(String(Math.round(Math.abs(amount)))) + ' IQD'
}

function reminderWording_(days) {
  if (days === 0) return 'today'
  if (days === 1) return 'tomorrow'
  if (days > 1) return 'in ' + days + ' days'
  return 'overdue by ' + -days + (days === -1 ? ' day' : ' days')
}

function reminderDayLabel_(date) {
  const p = date.split('-')
  const d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]))
  return REMINDER_DAY_NAMES[d.getUTCDay()] + ' ' + (+p[2]) + ' ' + REMINDER_MONTH_NAMES[+p[1] - 1]
}

/** "Cellular plan (Asiacell)": the note says which one it is. */
function reminderName_(recurring) {
  return recurring.name + (recurring.note ? ' (' + recurring.note + ')' : '')
}

/** What the calendar event for one payment should look like, or null when the payment is inactive. */
function eventSpec(recurring, today) {
  if (!recurring.active) return null
  return {
    title: 'Pay ' + reminderName_(recurring) + ' — ' + reminderMoney_(recurring.amount, recurring.currency),
    date: recurring.next_due,
    reminders: REMINDER_MINUTES.slice(),
  }
}

/** The backup email for payments due within 3 days or overdue, or null when there are none. */
function dueDigest(recurringRecords, today) {
  const due = recurringRecords
    .filter(function (r) { return r.active && reminderDays_(r.next_due, today) <= 3 })
    .sort(function (a, b) { return reminderDays_(a.next_due, today) - reminderDays_(b.next_due, today) })
  if (!due.length) return null
  const subject = due.length === 1
    ? 'Due soon: ' + reminderName_(due[0]) + ' ' + reminderMoney_(due[0].amount, due[0].currency) + ' ' + reminderWording_(reminderDays_(due[0].next_due, today))
    : 'Due soon: ' + due.length + ' payments'
  const lines = due.map(function (r) {
    return reminderName_(r) + ' — ' + reminderMoney_(r.amount, r.currency) + ' — due ' + reminderDayLabel_(r.next_due) +
      ' (' + reminderWording_(reminderDays_(r.next_due, today)) + ')'
  })
  return { subject: subject, body: lines.join('\n') + '\n\n' + REMINDER_APP_LINK }
}

/** Runs fn and never throws, so a calendar problem cannot fail a save, nor a failed copy the email. Failures are logged (log defaults to console.error). */
function withoutBlocking(fn, log, what) {
  try {
    fn()
    return { ok: true }
  } catch (e) {
    const message = e && e.message ? e.message : String(e)
    try { (log || console.error)((what || 'Reminder sync') + ' failed: ' + message) } catch (ignored) { /* logging must not throw */ }
    return { ok: false, message: message }
  }
}

/** The scan window: the usual year back / two years ahead, widened to cover every active payment's next_due. */
function reminderScanWindow_(records, nowMs) {
  let from = nowMs - 366 * 86400000
  let to = nowMs + 731 * 86400000
  records.forEach(function (r) {
    if (!r.active) return
    const at = new Date(r.next_due + 'T09:00:00+03:00').getTime()
    if (isNaN(at)) return
    if (at - 86400000 < from) from = at - 86400000
    if (at + 86400000 > to) to = at + 86400000
  })
  return { from: new Date(from), to: new Date(to) }
}

/** Which tagged event ids to delete: not wanted, and not belonging to a row we could not read. */
function reminderIdsToDelete_(taggedIds, wantedIds, protectedIds) {
  return taggedIds.filter(function (id) { return wantedIds.indexOf(id) < 0 && protectedIds.indexOf(id) < 0 })
}

/** True when an event's popup reminders (minutes) differ from the wanted ones, ignoring order. */
function reminderNeedsRewrite_(actual, wanted) {
  const a = actual.slice().sort(function (x, y) { return x - y })
  const w = wanted.slice().sort(function (x, y) { return x - y })
  return a.length !== w.length || a.some(function (m, i) { return m !== w[i] })
}

/** The daily email: the digest, plus a line for the calendar and the monthly copy when they failed; null when there is nothing to say. */
function reminderEmail_(digest, syncResult, backupResult) {
  const failed = function (result) { return result && !result.ok }
  const failure = [
    failed(syncResult) && 'Calendar reminders could not be updated: ' + syncResult.message,
    failed(backupResult) && 'The monthly copy of your Sheet could not be made: ' + backupResult.message + '\nIt will be tried again tomorrow.',
  ].filter(Boolean).join('\n\n')
  if (!digest && !failure) return null
  if (!digest) return { subject: failed(syncResult) ? 'Money reminders: calendar problem' : 'Spending Tracker: no monthly copy', body: failure }
  return { subject: digest.subject, body: failure ? failure + '\n\n' + digest.body : digest.body }
}

/* ---------- Apps Script wrappers (not unit-tested) ---------- */

/** Reads the Recurring tab. unreadableIds are the id cells of rows that did not parse. */
function reminderRecurring_() {
  const tz = Session.getScriptTimeZone()
  const formatDate = function (d) { return Utilities.formatDate(d, tz, 'yyyy-MM-dd') }
  const records = []
  const unreadableIds = []
  dataRows_(sheet_('Recurring'), HEADERS.Recurring.length).forEach(function (row) {
    if (row.every(isEmptyCell_)) return
    const record = recordFromRow('Recurring', row, formatDate)
    if (record) records.push(record)
    else unreadableIds.push(String(row[0]).trim())
  })
  if (unreadableIds.length) console.error('Reminders: skipped ' + unreadableIds.length + ' unreadable Recurring row(s).')
  return { records: records, unreadableIds: unreadableIds }
}

function reminderCalendar_() {
  const props = PropertiesService.getScriptProperties()
  const id = props.getProperty('MONEY_CALENDAR_ID')
  const existing = id ? CalendarApp.getCalendarById(id) : null
  if (existing) return existing
  const created = CalendarApp.createCalendar('Money')
  props.setProperty('MONEY_CALENDAR_ID', created.getId())
  return created
}

function reminderToday_() {
  return Utilities.formatDate(new Date(), 'Asia/Baghdad', 'yyyy-MM-dd')
}

/** Brings the Money calendar in line with the Recurring tab: one tagged event per active payment. */
function syncReminders_() {
  const today = reminderToday_()
  const calendar = reminderCalendar_()
  const read = reminderRecurring_()
  const win = reminderScanWindow_(read.records, Date.now())
  const byId = {}
  calendar.getEvents(win.from, win.to).forEach(function (event) {
    const id = event.getTag('recurring_id')
    if (!id) return
    ;(byId[id] = byId[id] || []).push(event)
  })

  const wanted = {}
  read.records.forEach(function (r) {
    const spec = eventSpec(r, today)
    if (!spec) return
    wanted[r.id] = true
    const events = byId[r.id] || []
    const start = new Date(spec.date + 'T09:00:00+03:00')
    const end = new Date(start.getTime() + 15 * 60000)
    let event = events[0]
    if (!event) {
      event = calendar.createEvent(spec.title, start, end)
      event.setTag('recurring_id', r.id)
    } else {
      if (event.getTitle() !== spec.title) event.setTitle(spec.title)
      if (event.getStartTime().getTime() !== start.getTime() || event.getEndTime().getTime() !== end.getTime()) event.setTime(start, end)
    }
    if (reminderNeedsRewrite_(event.getPopupReminders(), spec.reminders)) {
      event.removeAllReminders()
      spec.reminders.forEach(function (m) { event.addPopupReminder(m) })
    }
    events.slice(1).forEach(function (extra) { extra.deleteEvent() })
  })
  reminderIdsToDelete_(Object.keys(byId), Object.keys(wanted), read.unreadableIds).forEach(function (id) {
    byId[id].forEach(function (event) { event.deleteEvent() })
  })
}

/** Daily trigger target: the monthly copy, the calendar, then the email when something is due or failed, or nothing was added for a while. */
function dailyCheck() {
  const copied = withoutBlocking(monthlyBackup_, null, 'Monthly copy')
  const synced = withoutBlocking(syncReminders_)
  let quiet = null
  withoutBlocking(function () { quiet = quietNoteDue_() }, null, 'Note about quiet days')
  const daily = reminderEmail_(dueDigest(reminderRecurring_().records, reminderToday_()), synced, copied)
  const email = withQuietNote(daily, quiet && quiet.title, REMINDER_APP_LINK)
  if (email) MailApp.sendEmail(Session.getEffectiveUser().getEmail(), email.subject, email.body)
  if (quiet) withoutBlocking(function () { quietNoteSent_(quiet) }, null, 'Note about quiet days')
}

/**
 * Installs the one daily trigger (08:00 Baghdad) and creates the Money calendar if missing. The trigger comes first
 * and each step runs on its own, so a Calendar failure cannot lose the email backup. The first failure is rethrown.
 */
function setupReminders_() {
  let failure = null
  try {
    const has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'dailyCheck' })
    if (!has) ScriptApp.newTrigger('dailyCheck').timeBased().atHour(8).everyDays(1).inTimezone('Asia/Baghdad').create()
  } catch (e) { failure = e }
  try {
    reminderCalendar_()
  } catch (e) { failure = failure || e }
  if (failure) throw failure
}

if (typeof module !== 'undefined') module.exports = { eventSpec, dueDigest, withoutBlocking, reminderScanWindow_, reminderIdsToDelete_, reminderNeedsRewrite_, reminderEmail_, setupReminders_ }
