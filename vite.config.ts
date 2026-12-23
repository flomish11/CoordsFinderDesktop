import { defineConfig } from 'vitest/config'
import mdx from '@mdx-js/rollup'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// Keep the PWA shell fully local, including the bundled texture atlas and
// scanner WASM used after the application has been installed.
export default defineConfig(({ mode }) => ({
  plugins: [
    // Compile the bundled information pages from MDX before React transforms
    // their generated JSX. The content is never fetched or parsed at runtime.
    { enforce: 'pre', ...mdx() },
    react({ include: /\.(?:js|jsx|ts|tsx|mdx)$/ }),
    // The desktop app serves its own files, so it needs no service worker.
    mode !== 'desktop' && VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'WebCoordsFinder',
        short_name: 'CoordsFinder',
        description: 'Turn Minecraft block texture evidence into CoordsFinder configs.',
        theme_color: '#0b1014',
        background_color: '#0b1014',
        display: 'standalone',
        start_url: '/',
        icons: [
          {
            src: '/favicon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webp,wasm,wcf}'],
        // The bundled demo is intentionally larger than Workbox's default
        // limit and must remain available to an offline installation.
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
    }),
  ],
  // Go embeds this folder in the executable (see desktop/server.go).
  build: mode === 'desktop' ? { outDir: 'desktop/web', emptyOutDir: true } : {},
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
  },
}))
