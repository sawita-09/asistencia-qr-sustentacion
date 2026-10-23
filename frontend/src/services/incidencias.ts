import type {
  Advertencia,
  CasoIncidencia,
  DetalleIncidencia,
  EstadoIncidencia,
  Incidencia,
  ListaIncidencias,
  OpcionesIncidencia,
  ResultadoIncidencia,
  VistaIncidencias,
} from '../types/incidencias'
import { solicitar } from './api'

const base = (id: string) => `/incidencias/${encodeURIComponent(id)}`

/** Contratos: backend/app/modules/incidents/router.py (F10e). */
export const servicioIncidencias = {
  listar: (filtros: { vista?: VistaIncidencias; estado?: EstadoIncidencia }, senal?: AbortSignal) =>
    solicitar<ListaIncidencias>('GET', '/incidencias', { consulta: filtros, senal }),
  contador: (senal?: AbortSignal) =>
    solicitar<{ por_asumir: number }>('GET', '/incidencias/contador', { senal }),
  opciones: (fecha: string, senal?: AbortSignal) =>
    solicitar<OpcionesIncidencia>('GET', '/incidencias/opciones', { consulta: { fecha }, senal }),
  duplicados: (
    datos: { aula_id: string; fecha: string; estudiantes: string[]; incidencia_id?: string },
    senal?: AbortSignal,
  ) =>
    solicitar<{ advertencias: Advertencia[] }>('POST', '/incidencias/duplicados', {
      cuerpo: datos,
      senal,
    }),
  detalle: (id: string, senal?: AbortSignal) =>
    solicitar<DetalleIncidencia>('GET', base(id), { senal }),
  crear: (operationId: string, aulaId: string, caso: CasoIncidencia) =>
    solicitar<ResultadoIncidencia>('POST', '/incidencias', {
      cuerpo: { operation_id: operationId, aula_id: aulaId, ...caso },
    }),
  editar: (operationId: string, id: string, caso: CasoIncidencia) =>
    solicitar<ResultadoIncidencia>('POST', `${base(id)}/editar`, {
      cuerpo: { operation_id: operationId, ...caso },
    }),
  anadirNota: (operationId: string, id: string, texto: string) =>
    solicitar<Incidencia>('POST', `${base(id)}/nota`, {
      cuerpo: { operation_id: operationId, texto },
    }),
  cancelar: (operationId: string, id: string, motivo: string) =>
    solicitar<Incidencia>('POST', `${base(id)}/cancelar`, {
      cuerpo: { operation_id: operationId, motivo },
    }),
  asumir: (operationId: string, id: string) =>
    solicitar<Incidencia>('POST', `${base(id)}/asumir`, { cuerpo: { operation_id: operationId } }),
  reasignar: (operationId: string, id: string, cuentaId: string, motivo: string) =>
    solicitar<Incidencia>('POST', `${base(id)}/reasignar`, {
      cuerpo: { operation_id: operationId, cuenta_id: cuentaId, motivo },
    }),
  resolver: (operationId: string, id: string, resultado: string) =>
    solicitar<Incidencia>('POST', `${base(id)}/resolver`, {
      cuerpo: { operation_id: operationId, resultado },
    }),
}
