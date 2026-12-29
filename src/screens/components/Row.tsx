import type { ReactNode } from 'react'

/** For the link or button around a RowBody: rows sit inside one card, divided by lines, and all of a row is one tap target. */
export const rowClass = 'flex min-h-[60px] w-full items-center gap-3 px-3 py-2 text-left active:bg-line'

/** The inside of a list row: a disc, a name (a long one takes two lines), a quiet line under it and an amount or arrow on the right. */
export function RowBody({ disc, title, sub, children }: { disc: ReactNode; title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <>
      {disc}
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 font-medium leading-snug [overflow-wrap:anywhere]">{title}</span>
        {sub && <span className="mt-0.5 flex text-sm leading-snug text-muted">{sub}</span>}
      </span>
      {children}
    </>
  )
}

/** The parts of a second line with dots between them, cut off at the end of the line. */
export function Parts({ parts }: { parts: ReactNode[] }) {
  return (
    <span className="min-w-0 truncate">
      {parts.map((part, i) => <span key={i}>{i > 0 && ' · '}<span>{part}</span></span>)}
    </span>
  )
}
