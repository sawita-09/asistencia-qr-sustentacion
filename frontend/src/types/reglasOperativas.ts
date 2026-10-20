/** Contratos de bloqueos y habilitaciones (backend/app/modules/operational_rules/schemas.py). */

export type OperacionRegla = 'INGRESO' | 'SALIDA' | 'RETORNO'
export type MedioRegla = 'QR' | 'MANUAL' | 'AMBOS'

export const ETIQUETA_OPERACION: Record<OperacionRegla, string> = {
  INGRESO: 'Ingreso',
  SALIDA: 'Salida',
  RETORNO: 'Retorno',
}

export const ETIQUETA_MEDIO: Record<MedioRegla, string> = {
  QR: 'Solo QR',
  MANUAL: 'Solo manual',
  AMBOS: 'QR y manual',
}

/** Bloqueo o habilitación (en la habilitación, «terminado» = anulada). */
export type ReglaOperativa = {
  id: string
  operacion: OperacionRegla
  medio: MedioRegla
  alcance: 'INSTITUCION' | 'GRADO' | 'AULA'
  grado: number | null
  aula_id: string | null
  aula: string | null
  desde: string
  hasta: string | null
  motivo: string
  creado_en: string
  creado_por: string | null
  terminado_en: string | null
  motivo_termino: string | null
}

export type ReglasOperativas = {
  generado_en: string
  bloqueos: ReglaOperativa[]
  habilitaciones: ReglaOperativa[]
}
