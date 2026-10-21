/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // 127.0.0.1 (no "localhost"): es la dirección permitida en los enlaces de Supabase Auth.
    host: '127.0.0.1',
    // El entorno de punta a punta (supabase/tests/entorno_e2e.sh) usa otro puerto y otra API.
    port: Number(process.env.VITE_PORT) || 5173,
    strictPort: true,
    // En desarrollo, /api se envía al backend local para trabajar con un mismo origen
    // (igual que el rewrite del hosting en producción, Base Maestra §12.1).
    proxy: { '/api': process.env.VITE_API_PROXY || 'http://127.0.0.1:8000' },
  },
  // `vite preview` sirve la compilación de producción con el mismo reenvío de /api
  // (lo usan las pruebas de punta a punta: sin recargas del optimizador de dependencias).
  preview: {
    host: '127.0.0.1',
    port: Number(process.env.VITE_PORT) || 4173,
    strictPort: true,
    proxy: { '/api': process.env.VITE_API_PROXY || 'http://127.0.0.1:8000' },
  },
  test: {
    // Las pruebas de punta a punta (e2e/) las corre Playwright, no Vitest.
    exclude: ['e2e/**', 'node_modules/**', 'dist/**'],
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    // Valores ficticios: las pruebas nunca contactan servicios reales.
    env: {
      VITE_SUPABASE_URL: 'http://supabase.prueba',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'clave-publica-ficticia',
    },
  },
})
