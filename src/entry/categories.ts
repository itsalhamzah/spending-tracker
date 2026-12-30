import type { Category } from '../domain/types'

const WORDS: [Category, string[]][] = [
  ['Transport', ['taxi', 'uber', 'careem', 'fuel', 'petrol', 'gas', 'bus', 'parking']],
  ['Café', ['coffee', 'tea', 'latte', 'cafe', 'café', 'juice']],
  ['Bills', ['internet', 'phone', 'mobile', 'electricity', 'generator', 'water bill', 'rent', 'subscription']],
  ['Health', ['pharmacy', 'medicine', 'doctor', 'clinic', 'dentist']],
  ['Food', ['restaurant', 'lunch', 'dinner', 'breakfast', 'sandwich', 'shawarma', 'pizza', 'burger', 'falafel', 'kebab', 'fried chicken', 'kfc']],
  ['Shopping', ['clothes', 'shoe', 'shoes', 'shirt', 'bag', 'gift']],
  ['Groceries', ['tomato', 'bread', 'milk', 'egg', 'rice', 'sugar', 'oil', 'cheese', 'chicken', 'meat', 'fruit', 'vegetable',
    'potato', 'onion', 'cucumber', 'yogurt', 'flour', 'pepsi', 'cola', 'ketchup', 'mayo', 'mayonnaise', 'sauce', 'indomie', 'grocery',
    'noodle', 'pasta', 'fries', 'tissue', 'wipe', 'toilet paper', 'soap', 'shampoo', 'detergent']],
]

// Built once: every key typed asks about each place he has bought from. A word counts only whole, so "tea" isn't in "steak".
const PATTERNS = WORDS.map(([category, words]) => [category, new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.join('|')})(?![\\p{L}\\p{N}])`, 'u')] as const)

/** His own earlier choice for this name wins; otherwise the first word list that matches; otherwise Other. */
export function guessCategory(name: string, history: Map<string, Category>): Category {
  const key = name.trim().toLowerCase()
  const known = history.get(key)
  if (known) return known
  return PATTERNS.find(([, words]) => words.test(key))?.[0] ?? 'Other'
}
