import type {
  Alerta,
  BandejaAlertas,
  ConfiguracionAlertas,
  EstadoAlerta,
  EstadoAlertas,
  NivelAlerta,
  ResultadoRecalculo,
  TipoAlerta,
} from '../types/alertas'
import { solicitar } from './api'

/** Contratos: backend/app/modules/alerts/router.py (F14). */
export type FiltrosAlertas = {
  estado: EstadoAlerta | 'TODAS'
  tipo?: TipoAlerta
  nivel?: NivelAlerta
  aula_id?: string
  /** Las alertas de un estudiante (su ficha). */
  estudiante_id?: string
  limite: number
  desplazamiento: number
}

const ruta = (id: string) => `/asistencia/alertas/${encodeURIComponent(id)}`

export const servicioAlertas = {
  listar: (filtros: FiltrosAlertas, senal?: AbortSignal) =>
    solicitar<BandejaAlertas>('GET', '/asistencia/alertas', { consulta: filtros, senal }),
  detalle: (id: string, senal?: AbortSignal) => solicitar<Alerta>('GET', ruta(id), { senal }),
  estado: (senal?: AbortSignal) =>
    solicitar<EstadoAlertas>('GET', '/asistencia/alertas/estado', { senal }),
  revisar: (operationId: string, id: string, nota: string) =>
    solicitar<Alerta>('POST', `${ruta(id)}/revisar`, {
      cuerpo: { operation_id: operationId, nota: nota || null },
    }),
  descartar: (operationId: string, id: string, motivo: string) =>
    solicitar<Alerta>('POST', `${ruta(id)}/descartar`, {
      cuerpo: { operation_id: operationId, motivo },
    }),
  recalcular: (operationId: string) =>
    solicitar<ResultadoRecalculo>('POST', '/asistencia/alertas/recalcular', {
      cuerpo: { operation_id: operationId },
    }),
  configurar: (operationId: string, activa: boolean, motivo: string) =>
    solicitar<ConfiguracionAlertas>('POST', '/asistencia/alertas/configuracion', {
      cuerpo: { operation_id: operationId, activa, motivo },
    }),
}
