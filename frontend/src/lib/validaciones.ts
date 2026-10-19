/**
 * Validaciones de formato en el navegador, para avisar antes de enviar.
 * La autoridad sigue siendo el servidor (misma regla que app.normalizar_correo).
 */
const FORMATO_CORREO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export function esCorreoValido(correo: string): boolean {
  const limpio = correo.trim()
  return limpio.length <= 254 && FORMATO_CORREO.test(limpio)
}

export const MENSAJE_CORREO_INVALIDO = 'Escribe un correo válido, por ejemplo nombre@dominio.com.'
