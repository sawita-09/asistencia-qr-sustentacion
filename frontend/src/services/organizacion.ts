import type {
  Alcance,
  Almacenamiento,
  Anio,
  AsignacionDocente,
  Aula,
  CampoInstitucion,
  CategoriaNoLectivo,
  DiaEscolar,
  EstadoAula,
  ExcepcionCalendario,
  ExcepcionHorario,
  GradoCatalogo,
  HorarioEfectivo,
  HorarioVersion,
  Institucion,
  LimpiezaVistaPrevia,
  ResultadoLimpieza,
  TipoAsignacionDocente,
  TipoExcepcionCalendario,
  ValoresHorario,
} from '../types/organizacion'
import { descargar, solicitar } from './api'

export type DatosAnio = { anio: number; inicio: string; fin: string }
export type DatosAula = { anio_id: string; grado: number; seccion: string }
export type DatosExcepcionCalendario = {
  anio_id: string
  fecha: string
  alcance: Alcance
  grado?: number | null
  aula_id?: string | null
  tipo: TipoExcepcionCalendario
  hora_interrupcion?: string | null
  motivo: string
  categoria?: CategoriaNoLectivo | null
}
/** Varios días sin clases de una vez (N-212): siempre «No lectivo», de lunes a viernes. */
export type DatosExcepcionesRango = {
  anio_id: string
  desde: string
  hasta: string
  alcance: Alcance
  grado?: number | null
  aula_id?: string | null
  categoria?: CategoriaNoLectivo | null
  motivo: string
}
export type ResultadoExcepcionesRango = {
  excepciones: ExcepcionCalendario[]
  dias: number
  casos_revision: number
}
export type DatosExcepcionHorario = ValoresHorario & {
  anio_id: string
  fecha: string
  alcance: Alcance
  grado?: number | null
  aula_id?: string | null
  motivo: string
}
/** N-177: varias aulas con el mismo tipo y fechas; se guardan todas o ninguna. */
export type DatosAsignacionDocente = {
  cuenta_id: string
  aula_ids: string[]
  tipo: TipoAsignacionDocente
  inicio?: string | null
  fin?: string | null
}

const conOperacion = (operationId: string, datos: object) => ({
  cuerpo: { operation_id: operationId, ...datos },
})

/** Contratos: backend/app/modules/school/router.py. */
export const servicioOrganizacion = {
  // Años, grados y aulas
  listarAnios: (senal?: AbortSignal) => solicitar<Anio[]>('GET', '/anios', { senal }),
  crearAnio: (operationId: string, datos: DatosAnio) =>
    solicitar<Anio>('POST', '/anios', conOperacion(operationId, datos)),
  activarAnio: (operationId: string, anioId: string) =>
    solicitar<Anio>('POST', `/anios/${anioId}/activar`, conOperacion(operationId, {})),
  /** Solo con todos los meses cerrados (RF-ANO-01). */
  cerrarAnio: (operationId: string, anioId: string) =>
    solicitar<Anio>('POST', `/anios/${anioId}/cerrar`, conOperacion(operationId, {})),
  reabrirAnio: (operationId: string, anioId: string, motivo: string) =>
    solicitar<Anio>('POST', `/anios/${anioId}/reabrir`, conOperacion(operationId, { motivo })),
  // Limpieza de años cerrados (N-191) y almacenamiento (N-192).
  vistaPreviaLimpieza: (anioId: string, senal?: AbortSignal) =>
    solicitar<LimpiezaVistaPrevia>('GET', `/anios/${anioId}/limpieza`, { senal }),
  /** Genera el ZIP de reportes definitivos; la base registra su huella. Devuelve el archivo. */
  exportarAnio: async (operationId: string, anioId: string) => {
    const { blob, nombre, cabeceras } = await descargar('POST', `/anios/${anioId}/exportacion`, {
      cuerpo: { operation_id: operationId },
      plazoMs: 120_000,
    })
    return {
      blob,
      nombre: nombre ?? 'exportacion-anio.zip',
      exportacionId: cabeceras.get('X-Exportacion-Id') ?? '',
      huella: cabeceras.get('X-Huella-SHA256') ?? '',
    }
  },
  limpiarAnio: (
    operationId: string,
    anioId: string,
    datos: { exportacion_id: string; motivo: string; archivada: true },
  ) =>
    solicitar<ResultadoLimpieza>(
      'POST',
      `/anios/${anioId}/limpiar`,
      conOperacion(operationId, datos),
    ),
  /** Años cerrados que se conservan en línea antes de poder limpiar (N-224). */
  establecerConservacion: (anios: number, motivo: string) =>
    solicitar<{ anios_cerrados_conservados: number }>('PUT', '/institucion/conservacion', {
      cuerpo: { anios, motivo },
    }),
  almacenamiento: (senal?: AbortSignal) =>
    solicitar<Almacenamiento>('GET', '/institucion/almacenamiento', { senal }),
  mesesAbiertos: (anioId: string, senal?: AbortSignal) =>
    solicitar<{ mes: string; aulas: string[] }[]>('GET', `/anios/${anioId}/meses-abiertos`, {
      senal,
    }),
  corregirFechasAnio: (
    operationId: string,
    anioId: string,
    datos: { inicio: string; fin: string; motivo: string },
  ) => solicitar<Anio>('PATCH', `/anios/${anioId}/fechas`, conOperacion(operationId, datos)),
  listarGrados: (senal?: AbortSignal) => solicitar<GradoCatalogo[]>('GET', '/grados', { senal }),
  listarAulas: (anioId: string, senal?: AbortSignal) =>
    solicitar<Aula[]>('GET', `/anios/${anioId}/aulas`, { senal }),
  crearAula: (operationId: string, datos: DatosAula) =>
    solicitar<Aula>('POST', '/aulas', conOperacion(operationId, datos)),
  cambiarEstadoAula: (
    operationId: string,
    aulaId: string,
    datos: { estado: EstadoAula; motivo: string },
  ) => solicitar<Aula>('PATCH', `/aulas/${aulaId}/estado`, conOperacion(operationId, datos)),

  // Calendario
  listarCalendario: (anioId: string, senal?: AbortSignal) =>
    solicitar<ExcepcionCalendario[]>('GET', `/anios/${anioId}/calendario`, { senal }),
  crearExcepcionCalendario: (operationId: string, datos: DatosExcepcionCalendario) =>
    solicitar<ExcepcionCalendario>(
      'POST',
      '/calendario/excepciones',
      conOperacion(operationId, datos),
    ),
  crearExcepcionesEnRango: (operationId: string, datos: DatosExcepcionesRango) =>
    solicitar<ResultadoExcepcionesRango>(
      'POST',
      '/calendario/excepciones/rango',
      conOperacion(operationId, datos),
    ),
  eliminarExcepcionCalendario: (operationId: string, id: string, motivo: string) =>
    solicitar<ExcepcionCalendario>(
      'POST',
      `/calendario/excepciones/${id}/eliminar`,
      conOperacion(operationId, { motivo }),
    ),
  consultarDia: (aulaId: string, fecha: string, senal?: AbortSignal) =>
    solicitar<DiaEscolar>('GET', `/aulas/${aulaId}/dia`, { consulta: { fecha }, senal }),

  // Horarios
  listarVersionesHorario: (senal?: AbortSignal) =>
    solicitar<HorarioVersion[]>('GET', '/horarios/versiones', { senal }),
  crearVersionHorario: (operationId: string, datos: ValoresHorario & { motivo: string }) =>
    solicitar<HorarioVersion>('POST', '/horarios/versiones', conOperacion(operationId, datos)),
  listarExcepcionesHorario: (anioId: string, senal?: AbortSignal) =>
    solicitar<ExcepcionHorario[]>('GET', `/anios/${anioId}/horarios/excepciones`, { senal }),
  crearExcepcionHorario: (operationId: string, datos: DatosExcepcionHorario) =>
    solicitar<ExcepcionHorario>('POST', '/horarios/excepciones', conOperacion(operationId, datos)),
  eliminarExcepcionHorario: (operationId: string, id: string, motivo: string) =>
    solicitar<ExcepcionHorario>(
      'POST',
      `/horarios/excepciones/${id}/eliminar`,
      conOperacion(operationId, { motivo }),
    ),
  consultarHorarioEfectivo: (aulaId: string, fecha: string, senal?: AbortSignal) =>
    solicitar<HorarioEfectivo>('GET', `/aulas/${aulaId}/horario`, { consulta: { fecha }, senal }),

  // Institución
  consultarInstitucion: (senal?: AbortSignal) =>
    solicitar<Institucion>('GET', '/institucion', { senal }),
  actualizarInstitucion: (
    operationId: string,
    datos: Partial<Record<CampoInstitucion, string>>,
    motivo: string,
  ) =>
    solicitar<Institucion>('PATCH', '/institucion', conOperacion(operationId, { datos, motivo })),

  // Asignaciones docentes
  listarAsignacionesDocentes: (
    anioId: string,
    filtros: { aula_id?: string; cuenta_id?: string } = {},
    senal?: AbortSignal,
  ) =>
    solicitar<AsignacionDocente[]>('GET', `/anios/${anioId}/asignaciones-docentes`, {
      consulta: filtros,
      senal,
    }),
  misAsignacionesDocentes: (senal?: AbortSignal) =>
    solicitar<AsignacionDocente[]>('GET', '/asignaciones-docentes/mias', { senal }),
  crearAsignacionesDocentes: (operationId: string, datos: DatosAsignacionDocente) =>
    solicitar<{ asignaciones: AsignacionDocente[] }>(
      'POST',
      '/asignaciones-docentes',
      conOperacion(operationId, datos),
    ),
  terminarAsignacionDocente: (
    operationId: string,
    id: string,
    datos: { fin: string; motivo: string },
  ) =>
    solicitar<AsignacionDocente>(
      'POST',
      `/asignaciones-docentes/${id}/terminar`,
      conOperacion(operationId, datos),
    ),
  /** Hallazgo 9: elimina una asignación que no empezó (o empezó hoy sin actividad). */
  anularAsignacionDocente: (operationId: string, id: string, datos: { motivo: string }) =>
    solicitar<AsignacionDocente>(
      'POST',
      `/asignaciones-docentes/${id}/anular`,
      conOperacion(operationId, datos),
    ),
}
