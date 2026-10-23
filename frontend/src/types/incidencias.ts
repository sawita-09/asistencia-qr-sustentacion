/** Contratos de las incidencias docentes (backend/app/modules/incidents/schemas.py, F10e). */

export type EstadoIncidencia = 'PENDIENTE' | 'EN_ATENCION' | 'RESUELTA' | 'CANCELADA'
export type VistaIncidencias = 'TODAS' | 'RECIBIDAS' | 'PROPIAS'
export type TipoEvento =
  'CREADA' | 'EDITADA' | 'NOTA' | 'ASUMIDA' | 'REASIGNADA' | 'RESUELTA' | 'CANCELADA'

export const ETIQUETA_ESTADO_INCIDENCIA: Record<EstadoIncidencia, string> = {
  PENDIENTE: 'Pendiente',
  EN_ATENCION: 'En atención',
  RESUELTA: 'Resuelta',
  CANCELADA: 'Cancelada',
}

export const ETIQUETA_VISTA: Record<VistaIncidencias, string> = {
  TODAS: 'Todas',
  RECIBIDAS: 'Recibidas',
  PROPIAS: 'Mis reportes',
}

export type Referencia = { id: string; nombre: string | null }

/** Nombre e ID de estudiante; nunca el documento (matriz §5). */
export type EstudianteIncidencia = {
  estudiante_id: string
  codigo: string
  apellidos: string
  nombres: string
}

export type AccionesIncidencia = {
  editar: boolean
  cancelar: boolean
  anadir_nota: boolean
  asumir: boolean
  resolver: boolean
  reasignar: boolean
}

export type Incidencia = {
  id: string
  aula: Referencia
  autor: Referencia
  curso: string
  fecha: string
  hora: string
  observacion: string
  para_todos: boolean
  estado: EstadoIncidencia
  responsable: Referencia | null
  resultado: string | null
  resuelta_en: string | null
  motivo_cancelacion: string | null
  cancelada_en: string | null
  creada_en: string
  actualizada_en: string
  estudiantes: EstudianteIncidencia[]
  destinatarios: (Referencia & { por_reasignacion: boolean })[]
  acciones?: AccionesIncidencia | null
}

export type Advertencia = {
  codigo: 'posible_duplicado'
  estudiante_id: string
  estudiante_codigo: string
  mensaje: string
}

export type ResultadoIncidencia = { incidencia: Incidencia; advertencias: Advertencia[] }

export type ListaIncidencias = { vista: VistaIncidencias; incidencias: Incidencia[] }

export type EventoIncidencia = {
  tipo: TipoEvento
  actor: string | null
  texto: string | null
  datos: Record<string, unknown>
  creado_en: string
}

export type DetalleIncidencia = Incidencia & {
  historial: EventoIncidencia[]
  /** Solo si la cuenta puede reasignar: auxiliares activos. */
  auxiliares?: Referencia[] | null
}

export type OpcionesIncidencia = {
  fecha: string
  aulas: { id: string; nombre: string; estudiantes: EstudianteIncidencia[] }[]
  auxiliares: Referencia[]
}

/** Datos del caso que el docente envía al crear o editar (el aula solo al crear, N-91). */
export type CasoIncidencia = {
  estudiantes: string[]
  curso: string
  fecha: string
  hora: string
  observacion: string
  para_todos: boolean
  destinatarios: string[] | null
}
