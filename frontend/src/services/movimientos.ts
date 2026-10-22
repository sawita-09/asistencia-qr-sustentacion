import type { ResultadoAsistencia } from '../types/asistencia'
import type { DiaEstudiante } from '../types/correcciones'
import type { FueraAhora } from '../types/movimientos'
import { solicitar } from './api'

export type DatosSalidaAutorizada = {
  estudiante_id: string
  fecha: string
  motivo: string
  autoriza: string
  /** Hoy puede ir vacía (hora del servidor); en una fecha pasada es obligatoria (N-55). */
  hora_observada?: string | null
}
export type DatosSalidaTemporal = DatosSalidaAutorizada & { hora_prevista_retorno: string }
export type DatosRetorno = {
  estudiante_id: string
  fecha: string
  hora_observada?: string | null
  nota?: string | null
}

const conOperacion = (operationId: string, datos: object) => ({
  cuerpo: { operation_id: operationId, ...datos },
})

/** Contratos: backend/app/modules/movements/router.py (N-47: todo manual). */
export const servicioMovimientos = {
  salidaAnticipada: (operationId: string, datos: DatosSalidaAutorizada) =>
    solicitar<ResultadoAsistencia>(
      'POST',
      '/movimientos/salidas-anticipadas',
      conOperacion(operationId, datos),
    ),
  salidaTemporal: (operationId: string, datos: DatosSalidaTemporal) =>
    solicitar<ResultadoAsistencia>(
      'POST',
      '/movimientos/salidas-temporales',
      conOperacion(operationId, datos),
    ),
  retorno: (operationId: string, datos: DatosRetorno) =>
    solicitar<ResultadoAsistencia>(
      'POST',
      '/movimientos/retornos',
      conOperacion(operationId, datos),
    ),
  convertir: (operationId: string, datos: { hecho_id: string; motivo: string; autoriza: string }) =>
    solicitar<ResultadoAsistencia>(
      'POST',
      '/movimientos/conversiones',
      conOperacion(operationId, datos),
    ),
  reingreso: (operationId: string, datos: DatosSalidaAutorizada) =>
    solicitar<ResultadoAsistencia>(
      'POST',
      '/movimientos/reingresos',
      conOperacion(operationId, datos),
    ),
  anular: (operationId: string, datos: { hecho_id: string; motivo: string }) =>
    solicitar<DiaEstudiante>('POST', '/movimientos/anulaciones', conOperacion(operationId, datos)),
  fuera: (filtros: { fecha?: string; aula_id?: string } = {}, senal?: AbortSignal) =>
    solicitar<FueraAhora>('GET', '/movimientos/fuera', { consulta: filtros, senal }),
}
