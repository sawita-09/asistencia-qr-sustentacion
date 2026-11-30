/** Contratos de estudiantes (backend/app/modules/students/schemas.py). */

import type { DiaCalendario, MesFamilia } from './familia'

/** N-230: el calendario del mes para el personal; el tutor recibe también OTRA_AULA. */
export type MesEstudiante = Omit<MesFamilia, 'dias'> & { dias: DiaCalendario[] }

export type TipoDocumento = 'DNI' | 'CODIGO_ESTUDIANTE' | 'CE' | 'PASAPORTE'
export type EstadoDocumento = 'VIGENTE' | 'ANULADO'
export type CausaManual = 'TRASLADO_OTRA_IE' | 'RETIRO' | 'FALLECIMIENTO'
export type OrigenAsignacion = 'REGISTRO' | 'INCORPORACION' | 'CAMBIO_AULA' | 'IMPORTACION'

/** Forma corta para listados y exportaciones (la pantalla muestra solo el número). */
export const ABREVIATURA_TIPO_DOCUMENTO: Record<string, string> = {
  DNI: 'DNI',
  CODIGO_ESTUDIANTE: 'COD',
  CE: 'CE',
  PASAPORTE: 'PAS',
}

export const ETIQUETA_TIPO_DOCUMENTO: Record<TipoDocumento, string> = {
  DNI: 'DNI',
  CODIGO_ESTUDIANTE: 'Código de estudiante',
  CE: 'Carné de extranjería',
  PASAPORTE: 'Pasaporte',
}

/** Ayuda de formato por tipo (la base valida: N-17). */
export const FORMATO_DOCUMENTO: Record<TipoDocumento, string> = {
  DNI: '8 dígitos (conserva los ceros iniciales).',
  CODIGO_ESTUDIANTE: '14 dígitos.',
  CE: 'De 6 a 12 letras o dígitos.',
  PASAPORTE: 'De 6 a 12 letras o dígitos.',
}

export const ETIQUETA_CAUSA: Record<CausaManual, string> = {
  TRASLADO_OTRA_IE: 'Traslado a otra institución educativa',
  RETIRO: 'Retiro',
  FALLECIMIENTO: 'Fallecimiento',
}

export const ETIQUETA_ORIGEN: Record<OrigenAsignacion, string> = {
  REGISTRO: 'Registro',
  INCORPORACION: 'Incorporación',
  CAMBIO_AULA: 'Cambio de aula',
  IMPORTACION: 'Importación',
}

export type AulaDelEstudiante = { id: string; nombre: string; anio: number; asignacion_id: string }

/** `fecha_nacimiento` y `documento` solo llegan para ADMIN y AUXILIAR (Base §5). */
export type EstudianteResumen = {
  id: string
  codigo: string
  apellidos: string
  nombres: string
  aula: AulaDelEstudiante | null
  /** Si hoy no tiene aula vigente: la que empieza después (fecha efectiva futura). */
  proxima_aula: (AulaDelEstudiante & { desde: string }) | null
  fecha_nacimiento: string | null
  documento: { tipo: TipoDocumento; numero: string } | null
  /**
   * N-218: vínculos aprobados y solicitudes pendientes. Solo llega en la lista y solo a quien
   * resuelve las solicitudes de ese estudiante (administrador, auxiliar o tutora de su aula).
   */
  apoderados?: { aprobados: number; pendientes: number } | null
}

/** N-218: filtro de la lista por apoderado vinculado. */
export type FiltroApoderado = 'CON' | 'SIN' | 'PENDIENTE'
/** N-218: conteos del aula elegida (antes de aplicar el filtro de apoderado). */
export type ResumenApoderados = { con: number; sin: number; pendientes: number }

/** RF-EST-10 (N-36). `ultima_aula` nula = «Sin aula anterior registrada». */
export type SituacionSinAsignacion = 'AUN_NO_ASIGNADO' | 'ASIGNACION_TERMINADA'
export type EstudianteSinAsignacion = {
  id: string
  codigo: string
  apellidos: string
  nombres: string
  documento: { tipo: TipoDocumento; numero: string } | null
  situacion: SituacionSinAsignacion
  causa: string | null
  causa_descripcion: string | null
  ultima_aula: { id: string; nombre: string; anio: number; hasta: string } | null
}
export type PaginaSinAsignacion = {
  anio_id: string
  fecha: string
  total: number
  limite: number
  desplazamiento: number
  filas: EstudianteSinAsignacion[]
}

export type PaginaEstudiantes = {
  total: number
  limite: number
  desplazamiento: number
  fecha: string
  filas: EstudianteResumen[]
  resumen_apoderados?: ResumenApoderados | null
}

export type Documento = {
  id: string
  tipo: TipoDocumento
  numero: string
  estado: EstadoDocumento
  registrado_en: string
  anulado_en: string | null
  motivo_anulacion: string | null
  reemplaza_a: string | null
}

export type AsignacionEstudiante = {
  id: string
  aula: {
    id: string
    nombre: string
    grado: number
    seccion: string
    anio_id: string
    anio: number
  }
  inicio: string
  fin: string
  origen: OrigenAsignacion
  causa_termino: string | null
  causa_descripcion: string | null
  motivo_termino: string | null
  vigente: boolean
}

/** Ficha. Para el docente, los campos del historial llegan en null. */
/** Asignación anulada al compensar un lote de importación (RF-IMP-09, N-38). */
export type AsignacionAnulada = {
  id: string
  aula: string
  anio: number
  inicio: string
  fin: string
  anulada_en: string
  anulada_por: string | null
  motivo: string
}

export type EstudianteDetalle = EstudianteResumen & {
  creado_en: string | null
  documentos: Documento[] | null
  asignaciones: AsignacionEstudiante[] | null
  asignaciones_anuladas?: AsignacionAnulada[] | null
  casos_abiertos: number | null
}

export type Advertencia = {
  codigo: 'homonimos' | 'caso_revision'
  mensaje: string
  cantidad: number | null
  caso_id: string | null
}

export type ResultadoEstudiante = { estudiante: EstudianteDetalle; advertencias: Advertencia[] }
