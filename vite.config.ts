/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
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

// https://vite.dev/config/
export default defineConfig({
  base: '/spending-tracker/',
  build: {
    // One stylesheet, already in the page, so a screen loaded later never asks for it again.
    cssCodeSplit: false,
  },
  plugins: [
    react(),
    tailwindcss(),
    woff2Only(),
    stylesInPage(),
    VitePWA({
      registerType: 'autoUpdate',
      // Registered by a line inside the page: a separate script would hold up the first paint.
      injectRegister: 'inline',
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
        // Precache the bundled Outfit font and icons too, so the app works offline.
        globPatterns: ['**/*.{js,css,html,woff2,png,svg}'],
      },
    }),
  ],
  test: { environment: 'jsdom', setupFiles: ['tests/setup.ts'] },
})
