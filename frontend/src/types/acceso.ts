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
  sesion_vence_en: string
}

export type ActividadSesion = {
  sesion_vence_en: string
}
