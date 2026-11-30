/* Receipt images in Drive: Spending Tracker Receipts/YYYY-MM/{date}_{store}_{id8}.jpg (spec §7.3). */

function receiptFileName(receipt, ext) {
  const store = String(receipt.store || '').replace(/[\\/:*?"<>|]/g, '-').trim()
  return [receipt.date, store, String(receipt.id).slice(0, 8)].filter(Boolean).join('_') + '.' + ext
}

/** Saves the image in its month folder (created if missing) and returns the file's URL. */
function saveReceiptFile(receipt, image) {
  const folderId = PropertiesService.getScriptProperties().getProperty('RECEIPTS_FOLDER_ID')
  if (!folderId) throw new Error('Run setup() in the Apps Script editor first.')
  const root = DriveApp.getFolderById(folderId)
  const month = String(receipt.date).slice(0, 7)
  const found = root.getFoldersByName(month)
  const folder = found.hasNext() ? found.next() : root.createFolder(month)
  const ext = image.mime === 'application/pdf' ? 'pdf' : 'jpg'
  const blob = Utilities.newBlob(Utilities.base64Decode(image.base64), image.mime, receiptFileName(receipt, ext))
  return folder.createFile(blob).getUrl()
}

if (typeof module !== 'undefined') module.exports = { receiptFileName }
