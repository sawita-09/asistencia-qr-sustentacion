import type { EstadoVinculo } from '../types/familia'
import type {
  ApoderadoDeEstudiante,
  BandejaVinculos,
  DetalleVinculo,
  Verificacion,
  Vinculo,
} from '../types/vinculos'
import { solicitar } from './api'

const base = (id: string) => `/vinculos/${encodeURIComponent(id)}`

/** Contratos: backend/app/modules/family/vinculos_router.py (F11b). */
export const servicioVinculos = {
  listar: (
    filtros: {
      estado: EstadoVinculo | 'TODOS'
      buscar?: string
      /** N-182: el aula con la que coincidió la solicitud. */
      aula_id?: string
      limite: number
      desplazamiento: number
    },
    senal?: AbortSignal,
  ) => solicitar<BandejaVinculos>('GET', '/vinculos', { consulta: filtros, senal }),
  contador: (senal?: AbortSignal) =>
    solicitar<{ pendientes: number }>('GET', '/vinculos/contador', { senal }),
  detalle: (id: string, senal?: AbortSignal) =>
    solicitar<DetalleVinculo>('GET', base(id), { senal }),
  delEstudiante: (estudianteId: string, senal?: AbortSignal) =>
    solicitar<ApoderadoDeEstudiante[]>(
      'GET',
      `/vinculos/estudiante/${encodeURIComponent(estudianteId)}`,
      { senal },
    ),
  aprobar: (
    operationId: string,
    id: string,
    verificacion: Verificacion,
    verificacionOtro: string | null,
  ) =>
    solicitar<Vinculo>('POST', `${base(id)}/aprobar`, {
      cuerpo: { operation_id: operationId, verificacion, verificacion_otro: verificacionOtro },
    }),
  rechazar: (operationId: string, id: string, motivo: string) =>
    solicitar<Vinculo>('POST', `${base(id)}/rechazar`, {
      cuerpo: { operation_id: operationId, motivo },
    }),
  revocar: (operationId: string, id: string, motivo: string) =>
    solicitar<Vinculo>('POST', `${base(id)}/revocar`, {
      cuerpo: { operation_id: operationId, motivo },
    }),
}
