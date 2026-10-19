/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // 127.0.0.1 (no "localhost"): es la dirección permitida en los enlaces de Supabase Auth.
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    // En desarrollo, /api se envía al backend local para trabajar con un mismo origen
    // (igual que el rewrite del hosting en producción, Base Maestra §12.1).
    proxy: { '/api': 'http://127.0.0.1:8000' },
  },
  test: {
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
