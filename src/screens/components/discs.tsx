import type { LucideProps } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Category } from '../../domain/types'
import { useCategories } from '../../hooks/useCategories'
import { CATEGORY_ICONS } from './category-icons'

/** The round tile at the start of a row. Decorative: the row says the same in words. */
export function Disc({ children, color }: { children: ReactNode; color?: string }) {
  return (
    <span aria-hidden="true" className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${color ? '' : 'bg-line text-muted'}`}
      style={color ? { color, background: `color-mix(in srgb, ${color} 16%, transparent)` } : undefined}>
      {children}
    </span>
  )
}

/** An icon from a newer version of the app, or a word typed into the Sheet, is shown as a tag. */
export function IconNamed({ icon, ...props }: { icon: string } & LucideProps) {
  const { Icon } = Object.hasOwn(CATEGORY_ICONS, icon) ? CATEGORY_ICONS[icon] : CATEGORY_ICONS.tag
  return <Icon {...props} />
}

export function CategoryDisc({ category }: { category: Category }) {
  const { color, icon } = useCategories().of(category)
  return <Disc color={color}><IconNamed icon={icon} size={18} /></Disc>
}

/** The category's icon alone, in its colour, for places too small for the disc. */
export function CategoryIcon({ category, size = 16 }: { category: Category; size?: number }) {
  const { color, icon } = useCategories().of(category)
  return <IconNamed icon={icon} size={size} color={color} aria-hidden="true" className="shrink-0" />
}

/** A person's initials: "Ali Hassan" → AH. */
export function PersonDisc({ name }: { name: string }) {
  const words = name.trim().split(/\s+/)
  const initials = [words[0], words.length > 1 ? words[words.length - 1] : ''].map((w) => [...w][0] ?? '').join('').toUpperCase()
  return <Disc><span className="text-[13px] font-semibold text-text">{initials}</span></Disc>
}
