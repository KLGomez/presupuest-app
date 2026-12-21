import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'PresupuestApp — Control de gastos mensuales',
        short_name: 'PresupuestApp',
        description: 'Control y presupuesto mensual de finanzas personales',
        theme_color: '#f5f7f9',
        background_color: '#f5f7f9',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        lang: 'es',
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        globIgnores: ['**/export-*.js'],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-cache',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'gstatic-fonts-cache',
              expiration: {
                maxEntries: 20,
                maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/')
          if (!normalized.includes('/node_modules/')) return
          if (normalized.includes('/fflate/')) return 'export-xlsx'
          if (normalized.includes('/jspdf')) return 'export-pdf'
          if (normalized.includes('/html2canvas/')) return 'export-pdf-canvas'
          if (normalized.includes('/dompurify/')) return 'export-pdf-purify'
          if (
            normalized.includes('/canvg/') ||
            normalized.includes('/core-js/') ||
            normalized.includes('/svg-pathdata/') ||
            normalized.includes('/rgbcolor/') ||
            normalized.includes('/stackblur-canvas/') ||
            normalized.includes('/raf/') ||
            normalized.includes('/performance-now/')
          ) return 'export-pdf-canvg'
          if (normalized.includes('/react-dom/') || normalized.includes('/react/')) return 'vendor-react'
          if (normalized.includes('/framer-motion/')) return 'vendor-motion'
          if (normalized.includes('/@supabase/')) return 'vendor-supabase'
          if (normalized.includes('/lucide-react/')) return 'vendor-icons'
        },
      },
    },
  },
})
