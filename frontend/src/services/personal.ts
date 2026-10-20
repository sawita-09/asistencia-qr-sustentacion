import type { EstadoCuenta, PaginaPersonal, Personal, RolPersonal } from '../types/acceso'
import { solicitar } from './api'

export type FiltrosPersonal = {
  buscar?: string
  estado?: EstadoCuenta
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

  actualizarDatos: (
    operationId: string,
    id: string,
    datos: { nombres: string; apellidos: string; motivo: string },
  ) =>
    solicitar<Personal>('PATCH', `/personal/${id}`, {
      cuerpo: { operation_id: operationId, ...datos },
    }),
}
