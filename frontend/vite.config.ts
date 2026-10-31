/// <reference types="vitest/config" />
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

import { archivosDelArmazon, inyectarArmazon, versionDelArmazon } from './despliegue/armazon.ts'
import { archivoDeCabeceras, cabecerasDeSeguridad } from './despliegue/cabeceras.ts'

/** Escribe `dist/_headers` (Cloudflare Pages) con la CSP de la Supabase de esta compilación. */
function cabecerasDelSitio(supabaseUrl: string): Plugin {
  return {
    name: 'cabeceras-del-sitio',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: '_headers',
        source: archivoDeCabeceras(cabecerasDeSeguridad(supabaseUrl, { https: true })),
      })
    },
  }
}

/**
 * Escribe en `dist/sw.js` la lista del armazón y su versión (N-198, ADR-16), después de que Vite
 * copió `public/`: el service worker guarda esos archivos para abrir el escáner sin red.
 */
function armazonSinRed(): Plugin {
  return {
    name: 'armazon-sin-red',
    apply: 'build',
    writeBundle(opciones, paquete) {
      const salida = opciones.dir ?? 'dist'
      const archivos = archivosDelArmazon(Object.keys(paquete))
      const contenidos = archivos.map((ruta) => ({
        ruta,
        contenido: readFileSync(join(salida, ruta === '/' ? 'index.html' : ruta)),
      }))
      const sw = join(salida, 'sw.js')
      const version = versionDelArmazon(contenidos)
      writeFileSync(sw, inyectarArmazon(readFileSync(sw, 'utf8'), { version, archivos }))
    },
  }
}

export default defineConfig(({ mode }) => {
  // Las variables del entorno del proceso tienen prioridad sobre los archivos .env.
  const supabaseUrl =
    loadEnv(mode, process.cwd(), 'VITE_').VITE_SUPABASE_URL || 'http://127.0.0.1:54321'
  return {
    plugins: [react(), tailwindcss(), cabecerasDelSitio(supabaseUrl), armazonSinRed()],
    server: {
      // 127.0.0.1 (no "localhost"): es la dirección permitida en los enlaces de Supabase Auth.
      host: '127.0.0.1',
      // El entorno de punta a punta (supabase/e2e/entorno_e2e.sh) usa otro puerto y otra API.
      port: Number(process.env.VITE_PORT) || 5173,
      strictPort: true,
      // En desarrollo, /api se envía al backend local para trabajar con un mismo origen
      // (igual que la función de Cloudflare Pages en producción, Base Maestra §12.1).
      proxy: { '/api': process.env.VITE_API_PROXY || 'http://127.0.0.1:8000' },
    },
    // `vite preview` sirve la compilación de producción con el mismo reenvío de /api y las
    // mismas cabeceras de seguridad que el sitio publicado (sin HSTS: es HTTP local). Así
    // las pruebas de punta a punta corren con la CSP activa.
    preview: {
      host: '127.0.0.1',
      port: Number(process.env.VITE_PORT) || 4173,
      strictPort: true,
      proxy: { '/api': process.env.VITE_API_PROXY || 'http://127.0.0.1:8000' },
      headers: cabecerasDeSeguridad(supabaseUrl, { https: false }),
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
  }
})
