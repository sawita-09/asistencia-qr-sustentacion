/** Contratos: backend/app/modules/assistant (F17, Base §6.17). */
export type TipoRespuesta =
  | 'respuesta'
  | 'elegir_estudiante'
  | 'no_entendida'
  | 'no_permitida'
  | 'sin_permiso'
  | 'sin_servicio'

/** Abre una pantalla con los datos ya puestos: nunca guarda nada (RF-ASE-05). */
export type Atajo = { texto: string; ruta: string }

export type Candidato = { id: string; nombre: string }

export type RespuestaAsistente = {
  tipo: TipoRespuesta
  intencion: string | null
  parametros: Record<string, unknown>
  texto: string
  lineas: string[]
  atajos: Atajo[]
  candidatos: Candidato[]
  sugerencias: string[]
  /** Para «me sirvió»; nulo si no se pudo registrar el uso. */
  uso_id: string | null
}

/** Perfil para las recomendaciones y el apartado del administrador (RF-ASE-13 a 16). */
export type PerfilAsistente = 'ADMIN' | 'AUXILIAR' | 'TUTOR' | 'DOCENTE'

export const ETIQUETA_PERFIL: Record<PerfilAsistente, string> = {
  ADMIN: 'Administración',
  AUXILIAR: 'Auxiliares',
  TUTOR: 'Tutores',
  DOCENTE: 'Docentes',
}

/** Nombre legible de cada intención (backend: intenciones.py). */
export const ETIQUETA_INTENCION: Record<string, string> = {
  faltas_cuantas: 'Cuántos faltaron',
  faltas_quienes: 'Quiénes faltaron',
  tardanzas_quienes: 'Tardanzas',
  sin_registro: 'Sin registro todavía',
  justificaciones: 'Justificaciones',
  ranking_faltas: 'Los que más faltan',
  faltas_por_mes: 'Qué mes faltó más',
  estadisticas: 'Estadísticas',
  estudiante_mes: 'Un estudiante en el mes',
  estudiante_dia: 'Un estudiante en un día',
  estudiante_situacion: 'Situación de un estudiante',
  estudiante_ficha: 'Ficha de un estudiante',
  estudiante_dias: 'Qué días faltó',
  estudiante_ultima: 'Última falta',
  sin_apoderado: 'Sin apoderado',
  quien_cambio: 'Quién cambió la asistencia',
  comparar_periodos: 'Comparar periodos',
  alertas: 'Alertas',
  patrones: 'Patrones de asistencia',
  riesgo: 'Riesgo estimado',
  salidas_fuera: 'Salidas',
  cierres_pendientes: 'Cierres pendientes',
  casos_revision: 'Registros por revisar',
  solicitudes_familia: 'Solicitudes de apoderados',
  incidencias: 'Incidencias',
  suspensiones: 'Suspensiones',
  permanencias: 'Permanencias',
  meses_abiertos: 'Meses sin cerrar',
  mis_aulas: 'Mis aulas',
  carnets_pendientes: 'Carnets pendientes',
  personal: 'Personal',
  docentes_aula: 'Docentes de un aula',
  aulas_docente: 'Aulas de un docente',
  actividad_personal: 'Actividad del personal',
  sin_aula: 'Sin aula',
  lista_estudiantes: 'Lista de un aula',
  calendario: 'Calendario',
  horario: 'Horario',
  reporte_mensual: 'Reporte mensual',
  ayuda: 'Ayuda del sistema',
  saludo: 'Saludo',
  agradecimiento: 'Agradecimiento',
  no_permitida: 'No permitida',
  no_entendida: 'No entendida',
}

export type PreguntaRegistrada = {
  id: string
  creado_en: string
  persona: string
  perfil: PerfilAsistente | null
  /** Con los nombres de estudiantes tapados; nula pasados 90 días. */
  frase: string | null
  intencion: string
  parametros: Record<string, unknown>
  entendida: boolean
  util: boolean | null
  intencion_correcta: string | null
  revisado_en: string | null
}

export type PreguntasAsistente = {
  resumen: {
    total: number
    con_frase: number
    sin_revisar: number
    corregidas: number
    no_sirvio: number
  }
  preguntas: PreguntaRegistrada[]
}

export type Recomendada = {
  intencion: string
  parametros: Record<string, unknown>
  veces: number
  personas: number
  frase: string
}

export type Recomendadas = { perfil: PerfilAsistente; preguntas: Recomendada[] }
