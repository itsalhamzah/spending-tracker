import { dayLabel } from './dates'

/** "just now", "5 min ago", "3 h ago" or "2 days ago": how long since an ISO time. */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const min = Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000)
  if (!Number.isFinite(min) || min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.floor(h / 24)
  return d === 1 ? '1 day ago' : `${d} days ago`
}

/** A day inside a sentence: "today", "yesterday", "Tue 24 Nov", or "Wed 31 Dec 2025" for another year. */
export function dayInWords(date: string, today: string): string {
  const label = dayLabel(date, today)
  return label === 'Today' || label === 'Yesterday' ? label.toLowerCase() : label
}
