import { Blob as NodeBlob } from 'node:buffer'
import { expect, test } from 'vitest'
import { blobToBase64 } from '../../src/api/base64'

test('blobToBase64 encodes the bytes without a data: prefix', async () => {
  expect(await blobToBase64(new NodeBlob(['hello']) as unknown as Blob)).toBe('aGVsbG8=')
  const big = new Uint8Array(100_000).map((_, i) => i % 256)
  expect(await blobToBase64(new NodeBlob([big]) as unknown as Blob)).toBe(Buffer.from(big).toString('base64'))
})
