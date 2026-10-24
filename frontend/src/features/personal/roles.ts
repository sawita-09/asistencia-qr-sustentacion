import type { RolPersonal } from '../../types/acceso'

/** Un color por rol (N-174), distinto de los colores de estado (activa, pendiente…). */
export const CLASES_ROL: Record<RolPersonal, string> = {
  ADMIN: 'bg-rol-admin-suave text-rol-admin',
  AUXILIAR: 'bg-rol-auxiliar-suave text-rol-auxiliar',
  DOCENTE: 'bg-rol-docente-suave text-rol-docente',
}
