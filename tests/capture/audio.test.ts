import { expect, test } from 'vitest'
import { encodeWav } from '../../src/capture/audio'

test('encodeWav writes a valid header and samples', () => {
  const v = new DataView(encodeWav(new Float32Array([0, 1, -1]), 16000))
  expect(v.byteLength).toBe(50)
  expect(String.fromCharCode(...new Uint8Array(v.buffer, 0, 4))).toBe('RIFF')
  expect(String.fromCharCode(...new Uint8Array(v.buffer, 8, 4))).toBe('WAVE')
  expect(v.getUint16(22, true)).toBe(1); expect(v.getUint32(24, true)).toBe(16000); expect(v.getUint16(34, true)).toBe(16)
  expect([v.getInt16(44, true), v.getInt16(46, true), v.getInt16(48, true)]).toEqual([0, 32767, -32768])
})

test('encodeWav fills the size fields and clamps out-of-range samples', () => {
  const v = new DataView(encodeWav(new Float32Array([0.5, 2, -3]), 16000))
  const text = (at: number) => String.fromCharCode(...new Uint8Array(v.buffer, at, 4))
  expect(v.getUint32(4, true)).toBe(36 + 6)
  expect(text(12)).toBe('fmt '); expect(v.getUint32(16, true)).toBe(16); expect(v.getUint16(20, true)).toBe(1)
  expect(v.getUint32(28, true)).toBe(32000); expect(v.getUint16(32, true)).toBe(2)
  expect(text(36)).toBe('data'); expect(v.getUint32(40, true)).toBe(6)
  expect([v.getInt16(44, true), v.getInt16(46, true), v.getInt16(48, true)]).toEqual([16384, 32767, -32768])
})
