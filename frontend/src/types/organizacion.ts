/** Contratos del módulo de organización escolar (backend/app/modules/school/schemas.py). */

export type EstadoAnio = 'PREPARACION' | 'ACTIVO' | 'EN_CIERRE' | 'CERRADO' | 'REABIERTO'
export type EstadoAula = 'ACTIVA' | 'INHABILITADA'
export type Alcance = 'INSTITUCION' | 'GRADO' | 'AULA'
export type TipoExcepcionCalendario = 'NO_LECTIVO' | 'JORNADA_ESPECIAL' | 'INTERRUPCION'
export type TipoAsignacionDocente = 'CURSO' | 'TUTORIA'

export const ETIQUETA_ESTADO_ANIO: Record<EstadoAnio, string> = {
  PREPARACION: 'En preparación',
  ACTIVO: 'Activo',
  EN_CIERRE: 'En cierre',
  CERRADO: 'Cerrado',
  REABIERTO: 'Reabierto',
}

export const ETIQUETA_ALCANCE: Record<Alcance, string> = {
  INSTITUCION: 'Toda la institución',
  GRADO: 'Un grado',
  AULA: 'Un aula',
}

export const ETIQUETA_TIPO_CALENDARIO: Record<TipoExcepcionCalendario, string> = {
  NO_LECTIVO: 'Día no lectivo',
  JORNADA_ESPECIAL: 'Horario especial (hay clases)',
  INTERRUPCION: 'Interrupción de clases',
}

export const ETIQUETA_TIPO_ASIGNACION: Record<TipoAsignacionDocente, string> = {
  CURSO: 'Curso',
  TUTORIA: 'Tutoría',
}

export type Anio = {
  id: string
  anio: number
  inicio: string
  fin: string
  estado: EstadoAnio
  aulas: number
  creado_en: string
  /** Limpieza (N-191): el año sigue CERRADO; si se limpió, cuándo, quién y con qué exportación. */
  limpiado_en?: string | null
  limpiado_por?: string | null
  exportacion_id?: string | null
}

// --- Limpieza de años cerrados (RF-DAT-01, §11.4, N-191) y almacenamiento (N-192) ---

export type Exportacion = {
  id: string
  huella: string
  bytes: number
  archivos: number
  generada_por?: string | null
  generada_en: string
}

export type MotivoNoElegible = 'ya_limpiado' | 'no_cerrado' | 'conservacion'

export type LimpiezaVistaPrevia = {
  anio: Anio
  elegible: boolean
  motivo_no_elegible: MotivoNoElegible | null
  cerrados_posteriores: number
  requeridos: number
  por_borrar: Record<string, number>
  por_seudonimizar: number
  se_conservan: Record<string, number>
  exportaciones: Exportacion[]
}

export type ResultadoLimpieza = {
  anio: Anio
  borrado: Record<string, number>
  seudonimizadas: number
  resumen_filas: number
  exportacion_id: string
}

export type Almacenamiento = {
  bytes: number
  limite_bytes: number
  porcentaje: number
  umbral_porcentaje: number
  encima: boolean
  medido_en: string | null
}

export type GradoCatalogo = { numero: number; nombre: string }

export type Aula = {
  id: string
  anio_id: string
  anio: number
  grado: number
  grado_nombre: string
  seccion: string
  nombre: string
  estado: EstadoAula
  creada_en: string
}

/** N-28: categoría opcional de un día no lectivo (para el calendario por colores). */
export type CategoriaNoLectivo = 'FERIADO' | 'VACACIONES' | 'SIN_CLASES'

export const ETIQUETA_CATEGORIA: Record<CategoriaNoLectivo, string> = {
  FERIADO: 'Feriado',
  VACACIONES: 'Vacaciones',
  SIN_CLASES: 'Sin clases (cancelación u otro motivo)',
}

export const ETIQUETA_CATEGORIA_CORTA: Record<CategoriaNoLectivo, string> = {
  FERIADO: 'Feriado',
  VACACIONES: 'Vacaciones',
  SIN_CLASES: 'Sin clases',
}

export type ExcepcionCalendario = {
  id: string
  anio_id: string
  fecha: string
  alcance: Alcance
  grado: number | null
  aula_id: string | null
  aula: string | null
  tipo: TipoExcepcionCalendario
  categoria?: CategoriaNoLectivo | null
  hora_interrupcion: string | null
  motivo: string
  creada_en: string
  /** Solo al crear o eliminar: caso abierto si la fecha ya tenía registros (Base §7.2). */
  caso_revision_id?: string | null
}

export type DiaEscolar = {
  aula_id: string
  fecha: string
  lectivo: boolean
  origen: string
  tipo: TipoExcepcionCalendario | null
  excepcion_id: string | null
  hora_interrupcion: string | null
}

export type ValoresHorario = {
  apertura: string
  entrada: string
  tolerancia_minutos: number
  limite_qr: string
  salida_regular: string
  fin_salida: string
}

export type HorarioVersion = ValoresHorario & {
  id: string
  numero: number
  vigente_desde: string
  motivo: string
  creada_en: string
}

export type ExcepcionHorario = ValoresHorario & {
  id: string
  anio_id: string
  fecha: string
  alcance: Alcance
  grado: number | null
  aula_id: string | null
  aula: string | null
  motivo: string
  creada_en: string
  /** Solo al crear: caso abierto si ese día ya había ingresos (no se reclasifican). */
  caso_revision_id?: string | null
}

export type HorarioEfectivo = Partial<ValoresHorario> & {
  aula_id: string
  fecha: string
  origen: string
  version_numero: number | null
}

export type Institucion = {
  numero_ie: string
  nombre_ie: string
  codigo_modular: string
  dre_codigo: string
  dre_nombre: string
  ugel_codigo: string
  ugel_nombre: string
  gestion: string
  nivel: string
  turno: string
  departamento: string
  provincia: string
  distrito: string
  zona_horaria: string
  actualizado_en: string
}

export type CampoInstitucion = Exclude<keyof Institucion, 'zona_horaria' | 'actualizado_en'>

export const CAMPOS_INSTITUCION: { campo: CampoInstitucion; etiqueta: string }[] = [
  { campo: 'numero_ie', etiqueta: 'Número de la IE' },
  { campo: 'nombre_ie', etiqueta: 'Nombre de la IE' },
  { campo: 'codigo_modular', etiqueta: 'Código modular' },
  { campo: 'dre_codigo', etiqueta: 'Código de la DRE' },
  { campo: 'dre_nombre', etiqueta: 'Nombre de la DRE' },
  { campo: 'ugel_codigo', etiqueta: 'Código de la UGEL' },
  { campo: 'ugel_nombre', etiqueta: 'Nombre de la UGEL' },
  { campo: 'gestion', etiqueta: 'Gestión' },
  { campo: 'nivel', etiqueta: 'Nivel' },
  { campo: 'turno', etiqueta: 'Turno' },
  { campo: 'departamento', etiqueta: 'Departamento' },
  { campo: 'provincia', etiqueta: 'Provincia' },
  { campo: 'distrito', etiqueta: 'Distrito' },
]

export type AsignacionDocente = {
  id: string
  cuenta: { id: string; nombres: string; apellidos: string; correo: string | null }
  aula: { id: string; anio_id: string; anio: number; nombre: string; estado: EstadoAula }
  tipo: TipoAsignacionDocente
  inicio: string
  fin: string
  vigente: boolean
  /** N-215: vigente hoy o, si el año todavía no empieza, su primer día. */
  vigente_al_empezar?: boolean
  motivo_termino: string | null
  creada_en: string
}
