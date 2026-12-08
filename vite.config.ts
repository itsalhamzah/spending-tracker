/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  base: '/spending-tracker/',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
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
        // Precache the bundled Outfit font and icons too, so the app works offline.
        globPatterns: ['**/*.{js,css,html,woff2,png,svg}'],
      },
    }),
  ],
  test: { environment: 'jsdom', setupFiles: ['tests/setup.ts'] },
})
