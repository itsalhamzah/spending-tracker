const pad = (n: number) => String(n).padStart(2, '0')

/** The phone's local date as YYYY-MM-DD (spec §7.3: dates use the phone's local date, Asia/Baghdad). */
export function localDate(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
