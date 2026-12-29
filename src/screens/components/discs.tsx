import { Bus, Coffee, HeartPulse, type LucideIcon, ReceiptText, ShoppingBag, ShoppingBasket, Tag, Utensils } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Category } from '../../domain/types'
import { CATEGORY_COLORS } from '../../insights/colors'

const CATEGORY_ICONS: Record<Category, LucideIcon> = {
  Food: Utensils,
  Groceries: ShoppingBasket,
  Transport: Bus,
  Shopping: ShoppingBag,
  Health: HeartPulse,
  Café: Coffee,
  Bills: ReceiptText,
  Other: Tag,
}

/** A category typed into the Sheet by hand may not be one of ours; it looks like Other. */
const looksOf = (category: Category) => (category in CATEGORY_ICONS ? category : 'Other')

/** The round tile at the start of a row. Decorative: the row says the same in words. */
export function Disc({ children, color }: { children: ReactNode; color?: string }) {
  return (
    <span aria-hidden="true" className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${color ? '' : 'bg-line text-muted'}`}
      style={color ? { color, background: `color-mix(in srgb, ${color} 16%, transparent)` } : undefined}>
      {children}
    </span>
  )
}

export function CategoryDisc({ category }: { category: Category }) {
  const looks = looksOf(category)
  const Icon = CATEGORY_ICONS[looks]
  return <Disc color={CATEGORY_COLORS[looks]}><Icon size={18} /></Disc>
}

/** The category's icon alone, in its colour, for places too small for the disc. */
export function CategoryIcon({ category, size = 16 }: { category: Category; size?: number }) {
  const looks = looksOf(category)
  const Icon = CATEGORY_ICONS[looks]
  return <Icon size={size} color={CATEGORY_COLORS[looks]} aria-hidden="true" className="shrink-0" />
}

/** A person's initials: "Ali Hassan" → AH. */
export function PersonDisc({ name }: { name: string }) {
  const words = name.trim().split(/\s+/)
  const initials = [words[0], words.length > 1 ? words[words.length - 1] : ''].map((w) => [...w][0] ?? '').join('').toUpperCase()
  return <Disc><span className="text-[13px] font-semibold text-text">{initials}</span></Disc>
}
