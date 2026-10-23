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
