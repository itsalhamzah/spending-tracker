import type { BuiltInCategory } from '../domain/types'

// Categorical slots 1–8 (dark steps), assigned in the fixed category order so a category always keeps its
// colour. Validated as an adjacent set, including the donut's wrap-around pair, on the #151517 card surface.
// These are the eight as they come; what is shown for any category is in the list (hooks/useCategories.ts).
export const CATEGORY_COLORS: Record<BuiltInCategory, string> = {
  Food: '#338ced',
  Groceries: '#e76624',
  Transport: '#00a888',
  Shopping: '#a8a020', // well away from the amber of the buttons
  Health: '#e24d8b',
  Café: '#0aac23',
  Bills: '#9887ef',
  Other: '#eb6263',
}

// For categories that are added, in this order: between Bills and Other each stands well apart from the one before it and from
// Other, also for colour-blind eyes, and an icon in it can be read on its disc.
export const MORE_COLORS = ['#0488a6', '#c653d8', '#a07a22', '#7a64ff'] as const

// Chart chrome on the dark card surface. Single-series marks are light grey: amber is for buttons.
export const CHART = {
  surface: '#151517',
  grid: '#26262a',
  baseline: '#474747',
  tick: '#8b8b93',
  mark: '#b4b4bd',
}

/** Axis ticks: in full under 10,000, compact above (10K, 1.5M). */
export function compactNumber(n: number): string {
  const abs = Math.abs(n)
  if (abs >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`
  if (abs >= 10_000) return `${+(n / 1000).toFixed(1)}K`
  return n.toLocaleString('en-US')
}
