/**
 * Armazón de la aplicación para el arranque sin red (N-198, ADR-16): los archivos de una
 * compilación que el service worker guarda en caché. Nunca la API ni datos.
 *
 * El plugin `armazon-sin-red` de `vite.config.ts` usa estas funciones para escribir la lista y
 * su versión en `dist/sw.js`; en desarrollo `sw.js` queda con la marca y no guarda nada.
 */
import { createHash } from 'node:crypto'

/** Línea de `public/sw.js` que se reemplaza al compilar. */
export const MARCA_ARMAZON = 'const ARMAZON = null'

/**
 * Archivos de `public/` que necesita la aplicación al abrir. Quedan fuera las capturas de la
 * ayuda y el fondo del ingreso: sin red no sirven (ingresar exige conexión).
 */
export const ARCHIVOS_PUBLICOS_DEL_ARMAZON = [
  '/favicon.svg',
  '/manifest.webmanifest',
  '/iconos/apple-touch-icon.png',
  '/iconos/icono-192.png',
  '/iconos/icono-512.png',
  '/images/logo-alfonso-ugarte.png',
]

/**
 * Rutas del armazón a partir de los archivos que generó la compilación. La página va como «/»:
 * Cloudflare Pages redirige «/index.html», y una respuesta redirigida no sirve para navegar.
 */
export function archivosDelArmazon(archivosCompilados: readonly string[]): string[] {
  const compilados = archivosCompilados
    .filter((nombre) => /^assets\/.+\.(js|css)$/.test(nombre))
    .map((nombre) => `/${nombre}`)
    .sort()
  return ['/', ...compilados, ...ARCHIVOS_PUBLICOS_DEL_ARMAZON]
}

/** Huella corta del contenido: cambia si cambia cualquier archivo, también los sin huella. */
export function versionDelArmazon(
  archivos: readonly { ruta: string; contenido: string | Uint8Array }[],
): string {
  const hash = createHash('sha256')
  for (const { ruta, contenido } of [...archivos].sort((a, b) => a.ruta.localeCompare(b.ruta))) {
    hash.update(ruta).update('\0').update(contenido).update('\0')
  }
  return hash.digest('hex').slice(0, 12)
}

export function inyectarArmazon(
  codigo: string,
  armazon: { version: string; archivos: readonly string[] },
): string {
  if (codigo.split(MARCA_ARMAZON).length !== 2) {
    throw new Error(`sw.js debe tener una sola vez la marca «${MARCA_ARMAZON}».`)
  }
  return codigo.replace(MARCA_ARMAZON, `const ARMAZON = ${JSON.stringify(armazon)}`)
}
