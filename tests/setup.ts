import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer'
import { afterEach } from 'vitest'

// A browser has one Blob class, and IndexedDB stores it. Under jsdom there are two: jsdom's, which
// fake-indexeddb (Node's structuredClone) can't store, and Node's, which Dexie doesn't recognise as a Blob
// unless it is the global one. Making Node's Blob and File the globals gives tests the browser's behaviour.
globalThis.Blob = NodeBlob as unknown as typeof Blob
globalThis.File = NodeFile as unknown as typeof File

// jsdom has no layout, so it can't scroll; it would print an error for every change of screen.
window.scrollTo = () => {}

afterEach(() => {
  cleanup()
  window.location.hash = ''
})
