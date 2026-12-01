import type {
  CausaManual,
  EstudianteDetalle,
  FiltroApoderado,
  MesEstudiante,
  PaginaEstudiantes,
  PaginaSinAsignacion,
  ResultadoEstudiante,
  SituacionSinAsignacion,
  TipoDocumento,
} from '../types/estudiantes'
import { solicitar } from './api'

export type FiltrosEstudiantes = {
  buscar?: string
  aula_id?: string
  /** Todas las secciones de un grado (1–5). */
  grado?: number
  anio_id?: string
  fecha?: string
  /** N-218: solo para quien ve los apoderados; un docente de curso recibe 403. */
  apoderado?: FiltroApoderado
  limite?: number
  desplazamiento?: number
}
export type FiltrosSinAsignacion = {
  anio_id: string
  fecha?: string
  buscar?: string
  situacion?: SituacionSinAsignacion
  /** Grado de la última aula. */
  grado?: number
  limite?: number
  desplazamiento?: number
}
export type DatosRegistro = {
  apellidos: string
  nombres: string
  fecha_nacimiento: string
  tipo_documento: TipoDocumento
  numero_documento: string
  aula_id: string
  fecha_efectiva: string
}
export type DatosPersonales = {
  apellidos: string
  nombres: string
  fecha_nacimiento: string
  motivo: string
}
export type DatosDocumento = { tipo: TipoDocumento; numero: string; motivo: string }

const conOperacion = (operationId: string, datos: object) => ({
  cuerpo: { operation_id: operationId, ...datos },
})

/** Contratos: backend/app/modules/students/router.py. */
export const servicioEstudiantes = {
  buscar: (filtros: FiltrosEstudiantes, senal?: AbortSignal) =>
    solicitar<PaginaEstudiantes>('GET', '/estudiantes', { consulta: filtros, senal }),
  sinAsignacion: (filtros: FiltrosSinAsignacion, senal?: AbortSignal) =>
    solicitar<PaginaSinAsignacion>('GET', '/estudiantes/sin-asignacion', {
      consulta: filtros,
      senal,
    }),
  obtener: (id: string, senal?: AbortSignal) =>
    solicitar<EstudianteDetalle>('GET', `/estudiantes/${id}`, { senal }),
  /** Calendario del mes del año escolar actual (N-230); el ámbito lo decide el servidor. */
  mes: (id: string, mes: string, senal?: AbortSignal) =>
    solicitar<MesEstudiante>('GET', `/estudiantes/${encodeURIComponent(id)}/mes`, {
      consulta: { mes },
      senal,
    }),
  registrar: (operationId: string, datos: DatosRegistro) =>
    solicitar<ResultadoEstudiante>('POST', '/estudiantes', conOperacion(operationId, datos)),
  corregirDatos: (operationId: string, id: string, datos: DatosPersonales) =>
    solicitar<EstudianteDetalle>(
      'PATCH',
      `/estudiantes/${id}/datos`,
      conOperacion(operationId, datos),
    ),
  agregarDocumento: (operationId: string, id: string, datos: DatosDocumento) =>
    solicitar<EstudianteDetalle>(
      'POST',
      `/estudiantes/${id}/documentos`,
      conOperacion(operationId, datos),
    ),
  corregirDocumento: (operationId: string, documentoId: string, datos: DatosDocumento) =>
    solicitar<EstudianteDetalle>(
      'POST',
      `/estudiantes/documentos/${documentoId}/correccion`,
      conOperacion(operationId, datos),
    ),
  incorporar: (
    operationId: string,
    id: string,
    datos: { aula_id: string; fecha_efectiva: string },
  ) =>
    solicitar<ResultadoEstudiante>(
      'POST',
      `/estudiantes/${id}/asignaciones`,
      conOperacion(operationId, datos),
    ),
  cambiarAula: (
    operationId: string,
    id: string,
    datos: {
      aula_id: string
      fecha_efectiva: string
      motivo: string
      correccion_grado?: boolean
    },
  ) =>
    solicitar<ResultadoEstudiante>(
      'POST',
      `/estudiantes/${id}/cambio-aula`,
      conOperacion(operationId, datos),
    ),
  terminar: (
    operationId: string,
    id: string,
    datos: { fecha_efectiva: string; causa: CausaManual; motivo: string },
  ) =>
    solicitar<ResultadoEstudiante>(
      'POST',
      `/estudiantes/${id}/termino`,
      conOperacion(operationId, datos),
    ),
}
