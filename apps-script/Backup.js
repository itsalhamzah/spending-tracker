/* A copy of the whole Sheet in Drive, once a month: Spending Tracker Backups/Spending Tracker YYYY-MM-DD. */

const BACKUP_FOLDER_NAME = 'Spending Tracker Backups'

/** True on the first check of a month, and again every day until that month has its copy. Dates are 'YYYY-MM-DD'. */
function backupDue(last, today) {
  return !last || last.slice(0, 7) < today.slice(0, 7)
}

/* ---------- Apps Script wrappers (tested with a pretend Google) ---------- */

/** The folder of the copies. Made again when it was deleted; one in the bin counts as deleted, because Drive empties that. */
function backupFolder_() {
  const props = PropertiesService.getScriptProperties()
  const id = props.getProperty('BACKUP_FOLDER_ID')
  if (id) {
    try {
      const existing = DriveApp.getFolderById(id)
      if (!existing.isTrashed()) return existing
    } catch (e) { /* gone for good */ }
  }
  const created = DriveApp.createFolder(BACKUP_FOLDER_NAME)
  props.setProperty('BACKUP_FOLDER_ID', created.getId())
  return created
}

/** Copies the Sheet when this month has no copy yet. Older copies are never deleted: they are small, and one may be the last good one. */
function monthlyBackup_() {
  const props = PropertiesService.getScriptProperties()
  const today = reminderToday_()
  if (!backupDue(props.getProperty('LAST_BACKUP'), today)) return
  // Under the lock, so the copy never catches a receipt whose items are halfway through being replaced.
  withScriptLock_(function () {
    SpreadsheetApp.flush()
    DriveApp.getFileById(props.getProperty('SHEET_ID')).makeCopy('Spending Tracker ' + today, backupFolder_())
  })
  props.setProperty('LAST_BACKUP', today)
}

/** For the app: the day of the newest copy and the link to all of them, or null before the first. */
function lastBackup_() {
  const props = PropertiesService.getScriptProperties()
  const date = props.getProperty('LAST_BACKUP')
  return date ? { date: date, url: 'https://drive.google.com/drive/folders/' + props.getProperty('BACKUP_FOLDER_ID') } : null
}

if (typeof module !== 'undefined') module.exports = { backupDue }
