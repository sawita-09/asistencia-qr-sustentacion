/** Cola local del escáner sin conexión (N-195, ADR-15). Esbozo. */
import type { ModoEscaner } from '../../types/asistencia'

export type ElementoCola = {
  /** operation_id: el mismo en cada envío (el servidor no duplica). */
  id: string
  token: string
  modo: ModoEscaner
  /** Hora del dispositivo al leer el carnet (ISO, con zona). */
  hora: string
  /** Día escolar (Lima) en que se leyó: la cola vence al cambiar de día (N-197). */
  fecha: string
}

export function fechaEscolar(_instante: Date): string {
  return ''
}
export function leerCola(_cuentaId: string): ElementoCola[] {
  return []
}
export function encolar(_cuentaId: string, _elemento: ElementoCola): boolean {
  return false
}
export function quitarDeCola(_cuentaId: string, _id: string): void {}
export function separarVencidos(cola: ElementoCola[], _hoy: string) {
  return { vigentes: cola, vencidos: [] as ElementoCola[] }
}
export function pendientesDeOtrasCuentas(_cuentaId: string): number {
  return 0
}
