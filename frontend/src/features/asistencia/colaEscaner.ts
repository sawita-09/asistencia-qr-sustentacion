/**
 * Cola local del escáner sin conexión (N-195, N-197, ADR-15). Cada lectura sin respuesta del
 * servidor se guarda en este equipo, por cuenta y en orden, con la hora del dispositivo; se
 * envía con su misma clave cuando vuelve la red. Vale solo el día escolar en que se leyó.
 *
 * Guarda el código del carnet en el equipo hasta enviarlo (es el mismo equipo que lo leyó); la
 * pantalla nunca lo muestra.
 */
import type { ModoEscaner } from '../../types/asistencia'

export type ElementoCola = {
  /** operation_id: el mismo en cada envío (el servidor no duplica, ADR-07). */
  id: string
  token: string
  modo: ModoEscaner
  /** Hora del dispositivo al leer el carnet (ISO, con zona). */
  hora: string
  /** Día escolar (Lima) en que se leyó: la cola vence al cambiar de día (N-197). */
  fecha: string
}

const PREFIJO = 'escaner.cola.'
const DIA_LIMA = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' })

/** Día escolar (AAAA-MM-DD) de un instante, en la hora de Lima. */
export function fechaEscolar(instante: Date): string {
  return DIA_LIMA.format(instante)
}

function esElemento(valor: unknown): valor is ElementoCola {
  if (typeof valor !== 'object' || valor === null) return false
  const e = valor as Record<string, unknown>
  return (
    typeof e.id === 'string' &&
    typeof e.token === 'string' &&
    (e.modo === 'INGRESO' || e.modo === 'SALIDA') &&
    typeof e.hora === 'string' &&
    typeof e.fecha === 'string'
  )
}

function leerClave(clave: string): ElementoCola[] {
  try {
    const valor: unknown = JSON.parse(localStorage.getItem(clave) ?? '[]')
    return Array.isArray(valor) ? valor.filter(esElemento) : []
  } catch {
    return []
  }
}

function guardar(cuentaId: string, cola: ElementoCola[]) {
  try {
    if (cola.length === 0) localStorage.removeItem(PREFIJO + cuentaId)
    else localStorage.setItem(PREFIJO + cuentaId, JSON.stringify(cola))
  } catch {
    // Sin almacenamiento (modo privado estricto): la lectura queda solo en pantalla.
  }
}

export function leerCola(cuentaId: string): ElementoCola[] {
  return leerClave(PREFIJO + cuentaId)
}

/** Agrega al final; un carnet ya pendiente con el mismo modo no se repite. */
export function encolar(cuentaId: string, elemento: ElementoCola): boolean {
  const cola = leerCola(cuentaId)
  if (cola.some((e) => e.token === elemento.token && e.modo === elemento.modo)) return false
  guardar(cuentaId, [...cola, elemento])
  return true
}

export function quitarDeCola(cuentaId: string, id: string): void {
  guardar(
    cuentaId,
    leerCola(cuentaId).filter((e) => e.id !== id),
  )
}

/** Vigentes (del día escolar de hoy) y vencidos (de otro día): estos no se envían. */
export function separarVencidos(cola: ElementoCola[], hoy: string) {
  return {
    vigentes: cola.filter((e) => e.fecha === hoy),
    vencidos: cola.filter((e) => e.fecha !== hoy),
  }
}

/** Lecturas que otra cuenta dejó pendientes en este equipo (solo esa cuenta las envía). */
export function pendientesDeOtrasCuentas(cuentaId: string): number {
  let total = 0
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const clave = localStorage.key(i)
      if (clave?.startsWith(PREFIJO) && clave !== PREFIJO + cuentaId)
        total += leerClave(clave).length
    }
  } catch {
    return 0
  }
  return total
}
