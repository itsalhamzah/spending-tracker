import { expect, test } from 'vitest'
import { targetSize } from '../../src/capture/image'

test('targetSize', () => {
  expect(targetSize(4032, 3024)).toEqual({ width: 1280, height: 960 })
  expect(targetSize(1170, 5200)).toEqual({ width: 1170, height: 5200 })
  expect(targetSize(800, 600)).toEqual({ width: 800, height: 600 })
  const tall = targetSize(1170, 20000)
  expect(tall.width).toBe(967); expect(tall.width * tall.height).toBeLessThanOrEqual(16_000_000)
})

test('targetSize never upscales and keeps every shape inside both limits', () => {
  expect(targetSize(1280, 12500)).toEqual({ width: 1280, height: 12500 })
  for (const [w, h] of [[2560, 40000], [5000, 5000], [1, 1], [12000, 300], [1179, 30000]]) {
    const t = targetSize(w, h)
    expect(t.width).toBeLessThanOrEqual(Math.min(w, 1280))
    expect(t.width * t.height).toBeLessThanOrEqual(16_000_000)
    expect(Math.abs(t.width / t.height - w / h) / (w / h)).toBeLessThan(0.01)
  }
})
