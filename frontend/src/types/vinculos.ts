/** Contratos de la bandeja de vínculos (backend/app/modules/family/schemas.py, F11b). */
import type { EstadoVinculo, Parentesco } from './familia'

export type Verificacion = 'PRESENCIAL' | 'LLAMADA' | 'FICHA_MATRICULA' | 'OTRO'

export const ETIQUETA_VERIFICACION: Record<Verificacion, string> = {
  PRESENCIAL: 'Se presentó en la institución',
  LLAMADA: 'Llamada a su celular registrado',
  FICHA_MATRICULA: 'Coincide con la ficha de matrícula',
  OTRO: 'Otro',
}

/** Para el personal (en «Mi familia» la familia ve otros textos). */
export const ETIQUETA_ESTADO_SOLICITUD: Record<EstadoVinculo, string> = {
  PENDIENTE: 'Pendiente',
  APROBADO: 'Aprobado',
  RECHAZADO: 'Rechazado',
  REVOCADO: 'Revocado',
  RETIRADO: 'Retirado por el apoderado',
}

type EstudianteResumen = { codigo: string; apellidos: string; nombres: string }

export type FilaVinculo = {
  id: string
  estado: EstadoVinculo
  parentesco: Parentesco
  parentesco_otro: string | null
  grado: number
  seccion: string
  solicitado_en: string
  resuelto_en: string | null
  dias_habiles_espera: number | null
  solicitante: string
  estudiante: EstudianteResumen
  propia: boolean
  /** N-220: otra cuenta con el mismo documento pidió al mismo estudiante. */
  posible_duplicado?: boolean
}

/** N-182: por estado, de toda la institución (no dependen de los filtros). */
export type ConteosVinculos = {
  pendientes: number
  aprobados: number
  rechazados: number
  revocados: number
  retirados: number
}

export type BandejaVinculos = {
  total: number
  pendientes: number
  conteos: ConteosVinculos
  filas: FilaVinculo[]
}

export type Vinculo = {
  id: string
  estado: EstadoVinculo
  parentesco: Parentesco
  parentesco_otro: string | null
  grado: number
  seccion: string
  identificado_con: string
  solicitado_en: string
  resuelto_en: string | null
  resuelto_por: string | null
  motivo: string | null
  aprobado_en: string | null
  aprobado_por: string | null
  verificacion: Verificacion | null
  verificacion_otro: string | null
  /** N-223: constancia de la autorización escrita del padre, la madre o el tutor legal. */
  autorizacion_escrita: boolean
  /** N-223: el parentesco no es madre, padre ni tutor legal. */
  requiere_autorizacion: boolean
  apoderado: { id: string; nombre: string }
  estudiante: EstudianteResumen & { id: string }
}

export type DetalleVinculo = Vinculo & {
  propia: boolean
  /** N-220: la otra solicitud (pendiente o aprobada) con el mismo documento. */
  posible_duplicado?: { id: string; estado: EstadoVinculo; solicitado_en: string } | null
  acciones: { aprobar: boolean; rechazar: boolean; revocar: boolean }
  solicitante: {
    nombres: string
    apellidos: string
    correo: string | null
    correo_confirmado: boolean
    tipo_documento: string
    numero_documento: string
    telefono: string
    es_personal: boolean
  }
  estudiante_detalle: {
    fecha_nacimiento: string
    documento: { tipo: string; numero: string } | null
    aula_actual: string | null
    cambio_de_aula: boolean
  }
  otros_apoderados: {
    nombre: string
    parentesco: Parentesco
    parentesco_otro: string | null
    estado: EstadoVinculo
  }[]
  otras_solicitudes: {
    estudiante: string
    codigo: string
    estado: EstadoVinculo
    solicitado_en: string
  }[]
  antecedentes: { estado: EstadoVinculo; resuelto_en: string | null; motivo: string | null }[]
}

export type ApoderadoDeEstudiante = {
  id: string
  estado: EstadoVinculo
  parentesco: Parentesco
  parentesco_otro: string | null
  nombre: string
  telefono: string
  solicitado_en: string
  aprobado_en: string | null
  puede_revocar: boolean
}
