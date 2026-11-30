const pad = (n: number) => String(n).padStart(2, '0')

/** The phone's local date as YYYY-MM-DD (spec §7.3: dates use the phone's local date, Asia/Baghdad). */
export function localDate(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function fromIso(date: string): Date {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** The YYYY-MM-DD date n days after (or before) the given one. */
export function addDays(date: string, n: number): string {
  const d = fromIso(date)
  d.setDate(d.getDate() + n)
  return localDate(d)
}

// Fixed names rather than Intl: browsers disagree on commas in short dates.
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Tue 24 Nov". */
export function weekdayDate(date: string): string {
  const d = fromIso(date)
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`
}

/** "24 Nov", or "24 Nov 2025" when the year isn't the current one. */
export function shortDate(date: string, today: string): string {
  const d = fromIso(date)
  const label = `${d.getDate()} ${MONTHS[d.getMonth()]}`
  return date.slice(0, 4) === today.slice(0, 4) ? label : `${label} ${d.getFullYear()}`
}

/** "Today", "Yesterday", "Tue 24 Nov", or "Wed 31 Dec 2025" for another year. */
export function dayLabel(date: string, today: string): string {
  if (date === today) return 'Today'
  if (date === addDays(today, -1)) return 'Yesterday'
  const label = weekdayDate(date)
  return date.slice(0, 4) === today.slice(0, 4) ? label : `${label} ${date.slice(0, 4)}`
}

/** 'YYYY-MM' n months later (or earlier). */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, m - 1 + n, 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}

/** "Nov 2026". */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return `${MONTHS[m - 1]} ${y}`
}
