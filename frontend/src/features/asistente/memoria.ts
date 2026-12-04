/**
 * La conversación con el asistente vive solo en esta pestaña del navegador (sessionStorage),
 * para no perderla al cambiar de pantalla. Nunca se envía al servidor (RF-ASE-09) y se borra
 * al cerrar sesión o la pestaña: en una laptop compartida no queda para el siguiente.
 */
const PREFIJO = 'asistente:'
export const MAXIMO_TURNOS = 30

export function clave(cuentaId: string): string {
  return `${PREFIJO}${cuentaId}`
}

export function leer<T>(cuentaId: string): T[] {
  try {
    const texto = sessionStorage.getItem(clave(cuentaId))
    const valor: unknown = texto ? JSON.parse(texto) : []
    return Array.isArray(valor) ? (valor as T[]) : []
  } catch {
    return []
  }
}

export function guardar<T>(cuentaId: string, turnos: T[]): void {
  try {
    sessionStorage.setItem(clave(cuentaId), JSON.stringify(turnos.slice(-MAXIMO_TURNOS)))
  } catch {
    // Sin espacio o sin almacenamiento: la conversación sigue en memoria.
  }
}

/** Al cerrar sesión: borra la conversación de cualquier cuenta en esta pestaña. */
export function olvidarConversaciones(): void {
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const nombre = sessionStorage.key(i)
      if (nombre?.startsWith(PREFIJO)) sessionStorage.removeItem(nombre)
    }
  } catch {
    // Sin almacenamiento: no hay nada que borrar.
  }
}
