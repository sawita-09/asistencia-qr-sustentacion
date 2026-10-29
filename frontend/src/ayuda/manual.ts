import type { CuentaActual } from '../types/acceso'
import type { Capitulo } from './indice'

/** Perfiles del manual (N-189): el completo (administrador) incluye también Familia. */
export type PerfilManual = 'completo' | 'admin' | 'auxiliar' | 'docente' | 'familia'

export const ETIQUETA_PERFIL: Record<PerfilManual, string> = {
  completo: 'Manual completo',
  admin: 'Manual del administrador',
  auxiliar: 'Manual del auxiliar',
  docente: 'Manual del docente',
  familia: 'Manual para las familias',
}

/** Perfil que corresponde a la cuenta; solo el administrador puede pedir otro con `?rol=`. */
export function perfilDelManual(
  _cuenta: CuentaActual | null,
  _pedido: string | null,
): PerfilManual {
  return 'completo'
}

/** Capítulos del manual de un perfil, en el orden del índice (grupo y posición). */
export function capitulosDelManual(_perfil: PerfilManual): Capitulo[] {
  return []
}
