/* Calendar reminders and the daily email backup for the Recurring tab. */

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

/** What the calendar event for one payment should look like, or null when the payment is inactive. */
function eventSpec(recurring, today) {
  if (!recurring.active) return null
  return {
    title: 'Pay ' + recurring.name + ' — ' + reminderMoney_(recurring.amount, recurring.currency),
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
    ? 'Due soon: ' + due[0].name + ' ' + reminderMoney_(due[0].amount, due[0].currency) + ' ' + reminderWording_(reminderDays_(due[0].next_due, today))
    : 'Due soon: ' + due.length + ' payments'
  const lines = due.map(function (r) {
    return r.name + ' — ' + reminderMoney_(r.amount, r.currency) + ' — due ' + reminderDayLabel_(r.next_due) +
      ' (' + reminderWording_(reminderDays_(r.next_due, today)) + ')'
  })
  return { subject: subject, body: lines.join('\n') + '\n\n' + REMINDER_APP_LINK }
}

/** Runs fn and never throws, so a calendar problem cannot fail a save. */
function withoutBlocking(fn) {
  try {
    fn()
    return { ok: true }
  } catch (e) {
    return { ok: false, message: e && e.message ? e.message : String(e) }
  }
}

/* ---------- Apps Script wrappers (not unit-tested) ---------- */

function reminderRecurring_() {
  const tz = Session.getScriptTimeZone()
  const formatDate = function (d) { return Utilities.formatDate(d, tz, 'yyyy-MM-dd') }
  const out = []
  dataRows_(sheet_('Recurring'), HEADERS.Recurring.length).forEach(function (row) {
    if (row.every(isEmptyCell_)) return
    const record = recordFromRow('Recurring', row, formatDate)
    if (record) out.push(record)
  })
  return out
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
  const from = new Date(Date.now() - 366 * 86400000)
  const to = new Date(Date.now() + 731 * 86400000)
  const byId = {}
  calendar.getEvents(from, to).forEach(function (event) {
    const id = event.getTag('recurring_id')
    if (!id) return
    ;(byId[id] = byId[id] || []).push(event)
  })

  const wanted = {}
  reminderRecurring_().forEach(function (r) {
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
    event.removeAllReminders()
    spec.reminders.forEach(function (m) { event.addPopupReminder(m) })
    events.slice(1).forEach(function (extra) { extra.deleteEvent() })
  })
  Object.keys(byId).forEach(function (id) {
    if (!wanted[id]) byId[id].forEach(function (event) { event.deleteEvent() })
  })
}

/** Daily trigger target: sync the calendar, then email the digest when something is due. */
function dailyCheck() {
  withoutBlocking(syncReminders_)
  const digest = dueDigest(reminderRecurring_(), reminderToday_())
  if (digest) MailApp.sendEmail(Session.getEffectiveUser().getEmail(), digest.subject, digest.body)
}

/** Creates the Money calendar if missing and installs the one daily trigger (08:00 Baghdad). */
function setupReminders_() {
  reminderCalendar_()
  const has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'dailyCheck' })
  if (!has) ScriptApp.newTrigger('dailyCheck').timeBased().atHour(8).everyDays(1).inTimezone('Asia/Baghdad').create()
}

if (typeof module !== 'undefined') module.exports = { eventSpec, dueDigest, withoutBlocking }
