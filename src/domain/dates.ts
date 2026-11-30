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

/** "Today", "Yesterday", "Tue 24 Nov", or "Wed 31 Dec 2025" for another year. */
export function dayLabel(date: string, today: string): string {
  if (date === today) return 'Today'
  if (date === addDays(today, -1)) return 'Yesterday'
  const d = fromIso(date)
  const label = `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`
  return date.slice(0, 4) === today.slice(0, 4) ? label : `${label} ${d.getFullYear()}`
}
