import type { Unit } from '../domain/types'

export const NUMBER_WORDS: Record<string, string> = {
  one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10',
}

export const FILLERS = new Set(['of', 'for', 'a', 'an', 'the', 'dinars', 'dinar', 'iqd'])

export const UNIT_WORDS: Record<string, Unit> = {
  kg: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg',
  g: 'g', gram: 'g', grams: 'g',
  l: 'l', liter: 'l', liters: 'l', litre: 'l', litres: 'l',
  ml: 'ml',
  pc: 'pc', pcs: 'pc', piece: 'pc', pieces: 'pc',
  pack: 'pack', packs: 'pack', packet: 'pack', packets: 'pack',
}

/** "tomatoes" → "Tomato", "eggs" → "Egg". Short words and -us/-is/-ss words (gas, bus, hummus) keep their s. */
export function niceName(words: string[]): string {
  return words.map((raw) => {
    let w = raw.toLowerCase()
    if (w === 'shoes') w = 'shoe'
    else if (w.length > 3 && /oes$/.test(w)) w = w.slice(0, -2)
    else if (w.length > 3 && /ies$/.test(w)) w = w.slice(0, -3) + 'y'
    else if (w.length > 3 && /s$/.test(w) && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1)
    return w.charAt(0).toUpperCase() + w.slice(1)
  }).join(' ')
}
