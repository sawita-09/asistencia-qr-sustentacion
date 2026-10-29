import type { CuentaActual } from '../types/acceso'
import { CAPITULOS, GRUPOS_AYUDA, capitulosVisibles, type Capitulo } from './indice'

/** Perfiles del manual (N-189): el completo (administrador) incluye también Familia. */
export type PerfilManual = 'completo' | 'admin' | 'auxiliar' | 'docente' | 'familia'

export const ETIQUETA_PERFIL: Record<PerfilManual, string> = {
  completo: 'Manual completo',
  admin: 'Manual del administrador',
  auxiliar: 'Manual del auxiliar',
  docente: 'Manual del docente',
  familia: 'Manual para las familias',
}

const PERFILES: readonly PerfilManual[] = ['completo', 'admin', 'auxiliar', 'docente', 'familia']

/** Perfil que corresponde a la cuenta; solo el administrador puede pedir otro con `?rol=`. */
export function perfilDelManual(cuenta: CuentaActual | null, pedido: string | null): PerfilManual {
  if (!cuenta || cuenta.tipo === 'FAMILIA') return 'familia'
  if (cuenta.roles.includes('ADMIN')) {
    return PERFILES.includes(pedido as PerfilManual) ? (pedido as PerfilManual) : 'completo'
  }
  return cuenta.roles.includes('AUXILIAR') ? 'auxiliar' : 'docente'
}

/** Cuenta ficticia con la que se calcula qué ve cada perfil (misma regla que la ayuda). */
function cuentaDelPerfil(perfil: PerfilManual): CuentaActual {
  const base = {
    id: 'manual',
    nombres: '',
    apellidos: '',
    correo: null,
    sesion_vence_en: '',
  }
  switch (perfil) {
    case 'familia':
      return { ...base, tipo: 'FAMILIA', roles: [], apoderado: true }
    case 'completo':
      return { ...base, tipo: 'PERSONAL', roles: ['ADMIN'], apoderado: true }
    case 'admin':
      return { ...base, tipo: 'PERSONAL', roles: ['ADMIN'], apoderado: false }
    case 'auxiliar':
      return { ...base, tipo: 'PERSONAL', roles: ['AUXILIAR'], apoderado: false }
    case 'docente':
      return { ...base, tipo: 'PERSONAL', roles: ['DOCENTE'], apoderado: false }
  }
}

/** Capítulos del manual de un perfil, en el orden del índice (grupo y posición). */
export function capitulosDelManual(perfil: PerfilManual): Capitulo[] {
  const visibles = new Set(capitulosVisibles(cuentaDelPerfil(perfil)).map((c) => c.id))
  return GRUPOS_AYUDA.flatMap((grupo) =>
    CAPITULOS.filter((c) => c.grupo === grupo && visibles.has(c.id)),
  )
}
