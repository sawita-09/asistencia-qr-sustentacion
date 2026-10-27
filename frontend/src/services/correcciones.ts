import type {
  PaginaJustificaciones,
  SuspensionesVigentes,
  AlcanceJustificacion,
  BandejaCasos,
  CasoRevision,
  EstadoCaso,
  TipoCaso,
  ClasificacionRegularizacion,
  DiaEstudiante,
  Justificacion,
  ResultadoJustificacion,
  ResultadoSuspension,
  Suspension,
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
export type DatosSuspension = {
  estudiante_id: string
  desde: string
  hasta: string
  referencia: string
  motivo: string
}
export type DatosPresencia = { estudiante_id: string; fecha: string; nota?: string | null }

const conOperacion = (operationId: string, datos: object) => ({
  cuerpo: { operation_id: operationId, ...datos },
})

/** Contratos: backend/app/modules/corrections/router.py. */
export type FiltrosJustificaciones = {
  estado: 'ACTIVA' | 'ANULADA' | 'TODAS'
  desde?: string
  hasta?: string
  aula_id?: string
  limite: number
  desplazamiento: number
}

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
  /** N-180: las suspensiones que rigen un día (por defecto, hoy) en toda la institución. */
  suspensionesVigentes: (fecha: string | null, senal?: AbortSignal) =>
    solicitar<SuspensionesVigentes>('GET', '/asistencia/suspensiones/vigentes', {
      consulta: { fecha },
      senal,
    }),
  /** N-180: justificaciones de la institución, vigentes por defecto, la más reciente primero. */
  justificacionesRecientes: (filtros: FiltrosJustificaciones, senal?: AbortSignal) =>
    solicitar<PaginaJustificaciones>('GET', '/asistencia/justificaciones/lista', {
      consulta: filtros,
      senal,
    }),
  suspensiones: (estudianteId: string, senal?: AbortSignal) =>
    solicitar<Suspension[]>('GET', '/asistencia/suspensiones', {
      consulta: { estudiante_id: estudianteId },
      senal,
    }),
  suspender: (operationId: string, datos: DatosSuspension) =>
    solicitar<ResultadoSuspension>(
      'POST',
      '/asistencia/suspensiones',
      conOperacion(operationId, datos),
    ),
  /** Solo el administrador. */
  levantarSuspension: (operationId: string, suspensionId: string, desde: string, motivo: string) =>
    solicitar<ResultadoSuspension>(
      'POST',
      `/asistencia/suspensiones/${encodeURIComponent(suspensionId)}/levantar`,
      conOperacion(operationId, { desde, motivo }),
    ),
  /** Solo el administrador (N-24). */
  autorizarExcepcion: (operationId: string, suspensionId: string, fecha: string, motivo: string) =>
    solicitar<ResultadoSuspension>(
      'POST',
      `/asistencia/suspensiones/${encodeURIComponent(suspensionId)}/excepciones`,
      conOperacion(operationId, { fecha, motivo }),
    ),
  casos: (
    filtros: {
      estado: EstadoCaso | 'TODOS'
      tipo?: TipoCaso
      /** Los casos de un estudiante (su ficha, N-178). */
      estudiante_id?: string
      limite: number
      desplazamiento: number
    },
    senal?: AbortSignal,
  ) => solicitar<BandejaCasos>('GET', '/asistencia/casos-revision', { consulta: filtros, senal }),
  resolverCaso: (
    operationId: string,
    casoId: string,
    estado: 'RESUELTO' | 'DESCARTADO',
    resolucion: string,
  ) =>
    solicitar<CasoRevision>(
      'POST',
      `/asistencia/casos-revision/${encodeURIComponent(casoId)}/resolver`,
      conOperacion(operationId, { estado, resolucion }),
    ),
}
