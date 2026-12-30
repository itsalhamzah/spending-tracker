/*
 * A note when nothing was added for a while, because what is forgotten is missing for good. One after 3 days, one after 10 and
 * one after 30, then none until something is added, or the app says that nothing was spent. The daily check (Reminders.js) sends it.
 * To turn these notes off for good: Project Settings → Script Properties, add QUIET_NOTES with the value off.
 */

const QUIET_TABS = ['Receipts', 'Income', 'Moves', 'Debts']
const QUIET_STEPS = [3, 10, 30] // days without an entry

/** The moment a cell stands for, in milliseconds: a date cell, or text that starts with a day. NaN for anything else. */
function quietMoment_(cell) {
  if (cell instanceof Date) return cell.getTime()
  const text = String(cell).trim()
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? Date.parse(text) : NaN
}

/**
 * When something was last added, or null. Each row is [created_at, date]: one typed into the Sheet by hand has no created_at and
 * counts by its date. A moment still to come is no moment: a phone whose clock was wrong once would keep the notes away for years.
 */
function newestMoment(rows, now) {
  let newest = null
  rows.forEach(function (row) {
    const at = row.map(quietMoment_).filter(function (ms) { return ms <= now })[0]
    if (at !== undefined && (newest === null || at > newest)) newest = at
  })
  return newest
}

/**
 * Which note is due after `days` without an entry: 3, 10 or 30, or null. `sent` is the last one that went out, as 'YYYY-MM-DD 3'
 * with the day it counted from. So a day without a check only delays a note, and a second check on one day doesn't repeat it.
 */
function quietStep(since, days, sent) {
  const step = QUIET_STEPS.filter(function (n) { return days >= n }).pop()
  const last = (sent || '').split(' ')
  return step && (since > last[0] || step > Number(last[1])) ? step : null
}

/** The daily email with the note below it, or the note as an email of its own. Without a title there is no note, and the email stays as it is. */
function withQuietNote(email, title, link) {
  if (!title) return email
  const help = 'Open the app and type what you remember, or count your cash and let the difference show as Unexplained.\n' +
    'Entries that are still waiting on the phone don\'t show here.'
  if (!email) return { subject: title, body: help + '\n\n' + link }
  const linked = email.body.indexOf(link) >= 0
  return { subject: email.subject, body: email.body + '\n\n' + title + '.\n' + help + (linked ? '' : '\n\n' + link) }
}

/* ---------- Apps Script wrappers (tested with a pretend Google) ---------- */

/** Only two columns, so it stays quick after decades of receipts. */
function quietRows_(tab) {
  const sheet = sheet_(tab)
  const n = sheet.getLastRow() - 1
  if (n < 1) return []
  const column = function (header) { return sheet.getRange(2, HEADERS[tab].indexOf(header) + 1, n, 1).getValues() }
  const dates = column('date')
  return column('created_at').map(function (cell, i) { return [cell[0], dates[i][0]] })
}

/** The note that is due today, as { since, step, title }, or null. */
function quietNoteDue_() {
  const props = PropertiesService.getScriptProperties()
  if (String(props.getProperty('QUIET_NOTES')).trim().toLowerCase() === 'off') return null
  const rows = QUIET_TABS.reduce(function (all, tab) { return all.concat(quietRows_(tab)) }, [])
  const newest = newestMoment(rows, Date.now())
  if (newest === null) return null // nothing was ever added
  const added = Utilities.formatDate(new Date(newest), 'Asia/Baghdad', 'yyyy-MM-dd')
  const nothing = props.getProperty('NOTHING_UNTIL')
  const since = nothing && nothing > added ? nothing : added
  const today = reminderToday_()
  const step = quietStep(since, -reminderDays_(since, today), props.getProperty('QUIET_NOTE_SENT'))
  if (!step) return null
  const year = since.slice(0, 4)
  return { since: since, step: step, title: 'Nothing added since ' + reminderDayLabel_(since) + (year === today.slice(0, 4) ? '' : ' ' + year) }
}

/** Remembered only after the email has gone, so one that couldn't be sent is tried again the next day. */
function quietNoteSent_(note) {
  PropertiesService.getScriptProperties().setProperty('QUIET_NOTE_SENT', note.since + ' ' + note.step)
}

/**
 * Keeps the latest day up to which the app said that nothing is missing ("Nothing spent"). A later day than tomorrow can't be
 * right, and would keep the notes away until then. Tomorrow can: the phone may be further east.
 */
function rememberNothing_(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !(reminderDays_(day, reminderToday_()) <= 1)) return
  const props = PropertiesService.getScriptProperties()
  if (day > (props.getProperty('NOTHING_UNTIL') || '')) props.setProperty('NOTHING_UNTIL', day)
}

if (typeof module !== 'undefined') module.exports = { newestMoment, quietStep, withQuietNote }
