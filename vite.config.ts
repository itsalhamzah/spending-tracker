/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

/** Puts the stylesheet inside index.html, so the first paint waits for nothing but the page itself. */
function stylesInPage(): Plugin {
  return {
    name: 'styles-in-page',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle }) {
        return html.replace(/<link rel="stylesheet"[^>]*\/(assets\/[^"]+\.css)">/, (tag, file: string) => {
          const css = bundle?.[file]
          if (css?.type !== 'asset') return tag
          delete bundle![file]
          return `<style>${String(css.source).trim()}</style>`
        })
      },
    },
  }
}

/** Lists in index.html the files that are only fetched when a screen is opened. src/update.ts reads them before an update removes them. */
function screenFiles(): Plugin {
  let base = '/'
  return {
    name: 'screen-files',
    apply: 'build',
    configResolved(config) { base = config.base },
    transformIndexHtml: {
      order: 'post',
      handler(_, { bundle }) {
        const files = Object.values(bundle ?? {}).filter((f) => f.type === 'chunk' && f.isDynamicEntry).map((f) => base + f.fileName)
        return [{ tag: 'script', attrs: { type: 'application/json', id: 'screen-files' }, children: JSON.stringify(files), injectTo: 'body' }]
      },
    },
  }
}

/** Leaves out the .woff copies of the font: every browser that can run the app reads the smaller .woff2 ones. */
function woff2Only(): Plugin {
  return {
    name: 'woff2-only',
    enforce: 'pre',
    transform: {
      filter: { id: /@fontsource\/.+\.css$/ },
      handler: (css) => css.replace(/, url\([^)]+\.woff\) format\('woff'\)/g, ''),
    },
  }
}

let builtPage = ''

/** Notes where the finished index.html is, for its fingerprint below. */
function findBuiltPage(): Plugin {
  return {
    name: 'find-built-page',
    configResolved(config) { builtPage = resolve(config.root, config.build.outDir, 'index.html') },
  }
}

// https://vite.dev/config/
export default defineConfig({
  base: '/spending-tracker/',
  build: {
    // One stylesheet, already in the page, so a screen loaded later never asks for it again.
    cssCodeSplit: false,
    rolldownOptions: {
      output: {
        codeSplitting: {
          // Libraries change far less often than the app: in files of their own, an update doesn't fetch them again.
          groups: [
            { name: 'libraries', test: /node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|dexie|dexie-react-hooks)[\\/]/ },
            { name: 'charts', test: /node_modules[\\/](recharts|d3-|victory-vendor|@reduxjs|redux|react-redux|reselect|immer|es-toolkit|decimal\.js|eventemitter3|use-sync-external-store)/ },
          ],
        },
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    woff2Only(),
    stylesInPage(),
    screenFiles(),
    findBuiltPage(),
    VitePWA({
      registerType: 'autoUpdate',
      // Registered by a line inside the page: a separate script would hold up the first paint.
      injectRegister: 'inline',
      // The phone fetches the icons and launch pictures itself, once, when the app is added to the home screen, so
      // they stay out of the files kept for offline use.
      includeManifestIcons: false,
      manifest: {
        name: 'Spending Tracker',
        short_name: 'Spending',
        display: 'standalone',
        start_url: './',
        scope: './',
        background_color: '#0b0b0c',
        theme_color: '#0b0b0c',
        // Long-press the home-screen icon (Android, desktop) for a straight route to the entry box.
        shortcuts: [
          { name: 'Add spending', short_name: 'Add', url: './#/add', icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
          { name: 'History', url: './#/history' },
        ],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // An update takes over as soon as it has been fetched, and shows the next time the app is opened. The plugin
        // sets these two itself only while injectRegister is left out.
        skipWaiting: true,
        clientsClaim: true,
        // One file for the service worker: since iOS 27, Safari drops one that has lost a file it was made of.
        inlineWorkboxRuntime: true,
        // Precache the bundled Outfit font too, so the app works offline.
        globPatterns: ['**/*.{js,css,html,woff2}'],
        // The microphone test is a page of its own: not kept offline, and not answered with the app.
        globIgnores: ['mic-test.html'],
        navigateFallbackDenylist: [/\/mic-test\.html$/],
        // Just after a deploy the website can still hand out the page before it. Kept as the new version, that page would
        // ask for files that no longer exist, and the app wouldn't open again. With a fingerprint the phone refuses it,
        // stays on the version it has and tries again at the next launch.
        manifestTransforms: [(entries) => {
          const integrity = `sha384-${createHash('sha384').update(readFileSync(builtPage)).digest('base64')}`
          if (!entries.some((e) => e.url === 'index.html')) throw new Error('index.html is not in the offline files')
          return { manifest: entries.map((e) => (e.url === 'index.html' ? { ...e, integrity } : e)) }
        }],
      },
    }),
  ],
  test: { environment: 'jsdom', setupFiles: ['tests/setup.ts'] },
})
