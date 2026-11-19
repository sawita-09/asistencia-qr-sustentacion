/** Contratos del módulo de acceso (backend/app/modules/access/schemas.py). */

export type RolPersonal = 'ADMIN' | 'AUXILIAR' | 'DOCENTE'

export const ETIQUETA_ROL: Record<RolPersonal, string> = {
  ADMIN: 'Administrador',
  AUXILIAR: 'Auxiliar',
  DOCENTE: 'Docente',
}

export type CuentaActual = {
  id: string
  tipo: 'PERSONAL' | 'FAMILIA'
  nombres: string
  apellidos: string
  correo: string | null
  roles: RolPersonal[]
  /** Tiene perfil de apoderado (ADR-14): puede ser una cuenta de familia o del personal. */
  apoderado: boolean
  sesion_vence_en: string
  /** Plazo de inactividad de la cuenta en segundos (N-167, N-227): 28800 o 604800. */
  inactividad_segundos?: number
}

export type ActividadSesion = {
  sesion_vence_en: string
}

export type EstadoCuenta = 'ACTIVA' | 'INACTIVA'

export type Personal = {
  id: string
  nombres: string
  apellidos: string
  correo: string | null
  roles: RolPersonal[]
  estado: EstadoCuenta
  activacion_pendiente: boolean
  ultimo_ingreso: string | null
  creada_en: string
}

/** Ficha del personal (N-175): además, la última actividad humana registrada. */
export type FichaPersonal = Personal & { ultima_actividad: string | null }

export type PaginaPersonal = {
  total: number
  limite: number
  desplazamiento: number
  /** N-174: cuántas personas hay por rol, con los mismos filtros de texto y estado. */
  por_rol: Record<RolPersonal, number>
  filas: Personal[]
}

export const ROLES_PERSONAL: readonly RolPersonal[] = ['ADMIN', 'AUXILIAR', 'DOCENTE']
