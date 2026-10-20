import type {
  AlcanceJustificacion,
  ClasificacionRegularizacion,
  DiaEstudiante,
  Justificacion,
  ResultadoJustificacion,
} from '../types/correcciones'
import { solicitar } from './api'

export type DatosJustificacion = {
  estudiante_id: string
  fechas: string[]
  alcance: AlcanceJustificacion
  referencia: string
}
export type DatosRegularizacion = {
  estudiante_id: string
  fecha: string
  clasificacion: ClasificacionRegularizacion
  motivo: string
  fundamento: string
}
export type DatosPresencia = { estudiante_id: string; fecha: string; nota?: string | null }

const conOperacion = (operationId: string, datos: object) => ({
  cuerpo: { operation_id: operationId, ...datos },
})

/** Contratos: backend/app/modules/corrections/router.py. */
export const servicioCorrecciones = {
  dia: (estudianteId: string, fecha: string, senal?: AbortSignal) =>
    solicitar<DiaEstudiante>('GET', '/asistencia/dia', {
      consulta: { estudiante_id: estudianteId, fecha },
      senal,
    }),
  regularizar: (operationId: string, datos: DatosRegularizacion) =>
    solicitar<DiaEstudiante>(
      'POST',
      '/asistencia/regularizaciones',
      conOperacion(operationId, datos),
    ),
  confirmarPresencia: (operationId: string, datos: DatosPresencia) =>
    solicitar<DiaEstudiante>('POST', '/asistencia/presencias', conOperacion(operationId, datos)),
  anularIngreso: (operationId: string, hechoId: string, motivo: string) =>
    solicitar<DiaEstudiante>(
      'POST',
      `/asistencia/ingresos/${encodeURIComponent(hechoId)}/anular`,
      conOperacion(operationId, { motivo }),
    ),
  justificaciones: (estudianteId: string, senal?: AbortSignal) =>
    solicitar<Justificacion[]>('GET', '/asistencia/justificaciones', {
      consulta: { estudiante_id: estudianteId },
      senal,
    }),
  justificar: (operationId: string, datos: DatosJustificacion) =>
    solicitar<ResultadoJustificacion>(
      'POST',
      '/asistencia/justificaciones',
      conOperacion(operationId, datos),
    ),
  anularJustificacion: (operationId: string, justificacionId: string, motivo: string) =>
    solicitar<ResultadoJustificacion>(
      'POST',
      `/asistencia/justificaciones/${encodeURIComponent(justificacionId)}/anular`,
      conOperacion(operationId, { motivo }),
    ),
}
