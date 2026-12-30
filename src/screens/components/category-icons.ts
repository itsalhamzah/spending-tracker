import {
  Baby, BookOpen, Briefcase, Bus, Cake, Car, Clapperboard, Coffee, Dumbbell, Gamepad2, Gift, GraduationCap, HandHeart, HeartPulse, House,
  type LucideIcon, PawPrint, Plane, ReceiptText, Scissors, Shirt, ShoppingBag, ShoppingBasket, Smartphone, Sofa, Tag, Users, Utensils, Wrench,
} from 'lucide-react'
import { CATEGORY_COLORS, MORE_COLORS } from '../../insights/colors'

/** The icons a category can have. The key is what is stored, also in the Sheet, so a key never changes; the label is spoken. */
export const CATEGORY_ICONS: Record<string, { label: string; Icon: LucideIcon }> = {
  tag: { label: 'Tag', Icon: Tag },
  school: { label: 'Graduation cap', Icon: GraduationCap },
  book: { label: 'Book', Icon: BookOpen },
  family: { label: 'People', Icon: Users },
  baby: { label: 'Baby', Icon: Baby },
  home: { label: 'House', Icon: House },
  sofa: { label: 'Sofa', Icon: Sofa },
  tools: { label: 'Wrench', Icon: Wrench },
  plane: { label: 'Plane', Icon: Plane },
  car: { label: 'Car', Icon: Car },
  bus: { label: 'Bus', Icon: Bus },
  gift: { label: 'Gift', Icon: Gift },
  cake: { label: 'Cake', Icon: Cake },
  giving: { label: 'Hand with a heart', Icon: HandHeart },
  shirt: { label: 'Shirt', Icon: Shirt },
  scissors: { label: 'Scissors', Icon: Scissors },
  sport: { label: 'Dumbbell', Icon: Dumbbell },
  game: { label: 'Game controller', Icon: Gamepad2 },
  film: { label: 'Film', Icon: Clapperboard },
  phone: { label: 'Phone', Icon: Smartphone },
  work: { label: 'Briefcase', Icon: Briefcase },
  pet: { label: 'Paw', Icon: PawPrint },
  food: { label: 'Fork and knife', Icon: Utensils },
  coffee: { label: 'Cup', Icon: Coffee },
  basket: { label: 'Basket', Icon: ShoppingBasket },
  bag: { label: 'Bag', Icon: ShoppingBag },
  health: { label: 'Heart', Icon: HeartPulse },
  bill: { label: 'Bill', Icon: ReceiptText },
}

/** An icon from a newer version of the app, or a word typed into the Sheet, is shown as a tag. */
export const iconOf = (icon: string): LucideIcon => (Object.hasOwn(CATEGORY_ICONS, icon) ? CATEGORY_ICONS[icon] : CATEGORY_ICONS.tag).Icon

const [petrol, orchid, brown, indigo] = MORE_COLORS
/** What the colours to choose from are called, in the order of the rainbow. */
export const COLOR_NAMES: ReadonlyArray<[color: string, name: string]> = [
  [CATEGORY_COLORS.Other, 'Red'], [CATEGORY_COLORS.Groceries, 'Orange'], [brown, 'Brown'], [CATEGORY_COLORS.Shopping, 'Olive'],
  [CATEGORY_COLORS.Café, 'Green'], [CATEGORY_COLORS.Transport, 'Teal'], [petrol, 'Petrol'], [CATEGORY_COLORS.Food, 'Blue'],
  [indigo, 'Indigo'], [CATEGORY_COLORS.Bills, 'Lavender'], [orchid, 'Purple'], [CATEGORY_COLORS.Health, 'Pink'],
]
