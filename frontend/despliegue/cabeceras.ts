/**
 * Cabeceras de seguridad del sitio publicado (Base §11.2: «CSP estricta, sin HTML
 * arbitrario y sin tokens en URL»; D03). Una sola fuente para `dist/_headers`
 * (Cloudflare Pages) y para `vite preview` (pruebas de punta a punta).
 *
 * Si algún día se usa un recurso externo (fuente, imagen, servicio), hay que
 * autorizarlo aquí; todo lo propio del sitio funciona sin tocar nada.
 */

/**
 * CSP: solo el propio sitio, más Supabase Auth para iniciar sesión y Cloudflare
 * Turnstile (script y su marco) para el CAPTCHA del registro de familias (N-101).
 */
export function politicaDeContenido(supabaseUrl: string): string {
  const supabase = new URL(supabaseUrl).origin
  return [
    "default-src 'self'",
    "script-src 'self' https://challenges.cloudflare.com",
    'frame-src https://challenges.cloudflare.com',
    "style-src 'self'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self' ${supabase}`,
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

export function cabecerasDeSeguridad(
  supabaseUrl: string,
  opciones: { https: boolean },
): Record<string, string> {
  return {
    'Content-Security-Policy': politicaDeContenido(supabaseUrl),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    // Ninguna dirección (ni sus parámetros) viaja a otros sitios.
    'Referrer-Policy': 'no-referrer',
    // La cámara solo para el propio sitio (escáner); nada más.
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    ...(opciones.https ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
  }
}

/**
 * Contenido de `_headers` de Cloudflare Pages para todas las rutas. El service worker
 * (avisos y armazón sin red) no se guarda en la caché del navegador: así cada versión nueva
 * llega enseguida y con ella la lista del armazón de esa compilación (N-198).
 */
export function archivoDeCabeceras(cabeceras: Record<string, string>): string {
  const lineas = Object.entries(cabeceras).map(([clave, valor]) => `  ${clave}: ${valor}`)
  return ['/*', ...lineas, '/sw.js', '  Cache-Control: no-cache', ''].join('\n')
}
