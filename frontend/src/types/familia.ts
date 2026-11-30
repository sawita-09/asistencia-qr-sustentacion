/** Contratos de las cuentas de familia (backend/app/modules/family/schemas.py, F11a). */

export type Parentesco =
  'MADRE' | 'PADRE' | 'TUTOR_LEGAL' | 'ABUELO' | 'TIO' | 'HERMANO_MAYOR' | 'OTRO'
export type EstadoVinculo = 'PENDIENTE' | 'APROBADO' | 'RECHAZADO' | 'REVOCADO' | 'RETIRADO'

export const ETIQUETA_PARENTESCO: Record<Parentesco, string> = {
  MADRE: 'Madre',
  PADRE: 'Padre',
  TUTOR_LEGAL: 'Tutor legal',
  ABUELO: 'Abuela o abuelo',
  TIO: 'Tía o tío',
  HERMANO_MAYOR: 'Hermana o hermano mayor',
  OTRO: 'Otro',
}

/** N-223: quien no es madre, padre ni tutor legal necesita la autorización escrita de uno de ellos. */
export function requiereAutorizacion(parentesco: Parentesco): boolean {
  return parentesco !== 'MADRE' && parentesco !== 'PADRE' && parentesco !== 'TUTOR_LEGAL'
}

export const ETIQUETA_ESTADO_VINCULO: Record<EstadoVinculo, string> = {
  PENDIENTE: 'Pendiente de aprobación',
  APROBADO: 'Aprobado',
  RECHAZADO: 'Rechazado',
  REVOCADO: 'Revocado',
  RETIRADO: 'Retirada por ti',
}

/** N-99: documento o ID del carnet, fecha de nacimiento, grado y sección, más el parentesco. */
export type DatosEstudiante = {
  estudiante: string
  fecha_nacimiento: string
  grado: number
  seccion: string
  parentesco: Parentesco
  parentesco_otro: string | null
}

export type PerfilApoderado = {
  tipo_documento: 'DNI' | 'CE'
  numero_documento: string
  telefono: string
  privacidad_version: string
}

export type DatosRegistro = DatosEstudiante &
  PerfilApoderado & {
    captcha: string
    correo: string
    nombres: string
    apellidos: string
  }

export type AvisoPrivacidad = { version: string; texto: string; borrador: boolean }

export type Solicitud = {
  id: string
  grado: number
  seccion: string
  parentesco: Parentesco
  parentesco_otro: string | null
  estado: EstadoVinculo
  solicitado_en: string
  resuelto_en: string | null
  /** N-114: solo con el vínculo aprobado. El motivo de un rechazo no llega (N-121). */
  estudiante: { id: string; codigo: string; apellidos: string; nombres: string } | null
}

export type ResumenFamilia = { apoderado: PerfilApoderado | null; solicitudes: Solicitud[] }

// --- Consulta de la familia (F11c, N-133 a N-144) ---------------------------------------------

export type EstadoDia =
  | 'PUNTUAL'
  | 'TARDANZA'
  | 'FALTA'
  | 'JUSTIFICADA'
  | 'TARDANZA_JUSTIFICADA'
  | 'ASISTIO'
  | 'SIN_REGISTRO'
  | 'SIN_CLASES'
  | 'SIN_AULA'
  | 'FUTURO'

export type TipoMovimientoFamilia =
  'SALIDA_ANTICIPADA' | 'SALIDA_TEMPORAL' | 'RETORNO' | 'REINGRESO' | 'SALIDA_AUTOMATICA'

export type DiaFamilia = {
  fecha: string
  estado: EstadoDia
  cierre_pendiente?: boolean | null
  hora_ingreso?: string | null
  hora_salida?: string | null
  justificacion?: 'FALTA' | 'TARDANZA' | 'AMBAS' | null
  movimientos?: { tipo: TipoMovimientoFamilia; hora: string | null }[]
}

/**
 * Un día en el calendario del personal (N-230): lo mismo que ve la familia y, para el tutor,
 * OTRA_AULA, un día en que el estudiante estuvo en un aula que no es de su tutoría (sin detalle).
 */
export type EstadoDiaCalendario = EstadoDia | 'OTRA_AULA'
export type DiaCalendario = Omit<DiaFamilia, 'estado'> & { estado: EstadoDiaCalendario }

export type Conteo = {
  puntuales: number
  tardanzas: number
  tardanzas_justificadas: number
  faltas: number
  justificadas: number
  pendientes: number
  porcentaje: number | null
}

export type HijoFamilia = {
  id: string
  codigo: string
  apellidos: string
  nombres: string
  parentesco: Parentesco
  parentesco_otro: string | null
  aula: string | null
  hoy: DiaFamilia
}

export type MesFamilia = {
  estudiante: { id: string; codigo: string; apellidos: string; nombres: string }
  aula: string | null
  anio: { anio: number; inicio: string; fin: string }
  mes: string
  dias: DiaFamilia[]
  resumen_mes: Conteo
  resumen_anio: Conteo
}

/** Datos del apoderado (N-213). `correo_pendiente`: el nuevo, mientras no se confirme. */
export type MisDatos = {
  nombres: string
  apellidos: string
  correo: string | null
  correo_pendiente: string | null
  correo_editable: boolean
  tipo_documento: 'DNI' | 'CE'
  numero_documento: string
  telefono: string
  actualizado_en: string
}
