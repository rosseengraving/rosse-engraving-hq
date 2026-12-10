import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// NOTE: base must match the GitHub repo name for GitHub Pages.
// If the repo is renamed, update this to '/<repo-name>/'.
export default defineConfig({
  base: '/rosse-engraving-hq/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Rosse Engraving HQ',
        short_name: 'Rosse HQ',
        description: 'Orders, stock, turnaround and review for Rosse Engraving.',
        theme_color: '#050507',
        background_color: '#050507',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '.',
        scope: '.',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,ttf,webmanifest}'],
        // NEVER precache index.html. A precached index.html can reference
        // a JS bundle hash that no longer exists on GitHub Pages after a
        // new deploy (old files are deleted), which leaves a black screen
        // because the app never mounts. The navigation route below always
        // fetches the document fresh from the network instead.
        globIgnores: ['index.html'],
        // Do NOT create the default NavigationRoute that serves the
        // precached index.html. That route runs before our own navigation
        // route and, with index.html out of the precache, it fails every
        // navigation — black screen when returning to the app. Setting
        // navigateFallback to null removes it; our NetworkFirst route
        // below handles navigations instead.
        navigateFallback: null,
        runtimeCaching: [
          {
            // App shell: network first, so a new deploy is picked up
            // immediately. Falls back to the cached page when offline.
            urlPattern: ({ request }) => request.mode === 'navigate',
            handler: 'NetworkFirst',
            options: { cacheName: 'pages', networkTimeoutSeconds: 5 }
          },
          {
            // Supabase API calls: network first, fall back to cache when offline.
            urlPattern: ({ url }) => url.hostname.endsWith('.supabase.co'),
            handler: 'NetworkFirst',
            options: { cacheName: 'supabase-api', networkTimeoutSeconds: 10 }
          }
        ]
      }
    })
  ]
})
