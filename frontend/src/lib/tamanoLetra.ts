/**
 * Tamaño de la letra de toda la aplicación (bloque B de diseño, 05-12-2026: el personal mayor
 * necesita leer sin esfuerzo, recomendación del profesor de la responsable). Cambia el tamaño
 * base de la página (rem): crecen juntos las letras, los botones y los espacios, como el zoom
 * del navegador, pero con un control visible. Se recuerda en esta computadora.
 */
export const NIVELES = [
  { id: 'normal', porcentaje: 100, etiqueta: 'Letra normal' },
  { id: 'grande', porcentaje: 112.5, etiqueta: 'Letra grande' },
  { id: 'muy-grande', porcentaje: 125, etiqueta: 'Letra muy grande' },
] as const

export type NivelLetra = (typeof NIVELES)[number]['id']

const CLAVE = 'tamano-letra'

export function leerNivel(): NivelLetra {
  try {
    const guardado = localStorage.getItem(CLAVE)
    return NIVELES.find((n) => n.id === guardado)?.id ?? 'normal'
  } catch {
    return 'normal' // navegación privada sin almacenamiento
  }
}

/** Aplica el nivel (CSSOM: permitido por la política de seguridad, sin estilos en línea). */
export function aplicarNivel(nivel: NivelLetra): void {
  const porcentaje = NIVELES.find((n) => n.id === nivel)?.porcentaje ?? 100
  document.documentElement.style.fontSize = porcentaje === 100 ? '' : `${porcentaje}%`
}

export function guardarNivel(nivel: NivelLetra): void {
  aplicarNivel(nivel)
  try {
    localStorage.setItem(CLAVE, nivel)
  } catch {
    // Sin almacenamiento, rige solo hasta recargar.
  }
}
