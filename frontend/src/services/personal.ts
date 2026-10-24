import type {
  EstadoCuenta,
  FichaPersonal,
  PaginaPersonal,
  Personal,
  RolPersonal,
} from '../types/acceso'
import { solicitar } from './api'

export type FiltrosPersonal = {
  buscar?: string
  estado?: EstadoCuenta
  rol?: RolPersonal
  limite: number
  desplazamiento: number
}

export type DatosInvitacion = {
  correo: string
  nombres: string
  apellidos: string
  roles: RolPersonal[]
}

/** Contratos: backend/app/modules/access/router.py (rutas /personal). */
export const servicioPersonal = {
  listar: (filtros: FiltrosPersonal, senal?: AbortSignal) =>
    solicitar<PaginaPersonal>('GET', '/personal', { consulta: filtros, senal }),

  /** El administrador abre cualquier ficha; el auxiliar, solo la suya (N-175). */
  obtener: (id: string, senal?: AbortSignal) =>
    solicitar<FichaPersonal>('GET', `/personal/${id}`, { senal }),

  invitar: (operationId: string, datos: DatosInvitacion) =>
    solicitar<Personal>('POST', '/personal', { cuerpo: { operation_id: operationId, ...datos } }),

  cambiarEstado: (
    operationId: string,
    id: string,
    datos: { estado: EstadoCuenta; motivo: string },
  ) =>
    solicitar<Personal>('PATCH', `/personal/${id}/estado`, {
      cuerpo: { operation_id: operationId, ...datos },
    }),

  actualizarRoles: (
    operationId: string,
    id: string,
    datos: { roles: RolPersonal[]; motivo: string },
  ) =>
    solicitar<Personal>('PUT', `/personal/${id}/roles`, {
      cuerpo: { operation_id: operationId, ...datos },
    }),

  /** N-172: la base registra el reenvío y la API pide el correo a Auth. */
  reenviarInvitacion: (operationId: string, id: string) =>
    solicitar<{ cuenta_id: string; estado: 'REENVIADA' }>(
      'POST',
      `/personal/${id}/invitacion/reenviar`,
      { cuerpo: { operation_id: operationId } },
    ),

  /** N-171: borra la cuenta pendiente; solo mientras la persona no la activó. */
  cancelarInvitacion: (operationId: string, id: string, motivo: string) =>
    solicitar<{ cuenta_id: string; estado: 'CANCELADA' }>(
      'POST',
      `/personal/${id}/invitacion/cancelar`,
      { cuerpo: { operation_id: operationId, motivo } },
    ),

  actualizarDatos: (
    operationId: string,
    id: string,
    datos: { nombres: string; apellidos: string; motivo: string },
  ) =>
    solicitar<Personal>('PATCH', `/personal/${id}`, {
      cuerpo: { operation_id: operationId, ...datos },
    }),
}
