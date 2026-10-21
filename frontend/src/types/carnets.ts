/** Contratos de carnets (backend/app/modules/credentials/schemas.py). */

export type EstadoCredencial = 'ACTIVA' | 'REVOCADA'

export type Credencial = {
  id: string
  estudiante_id: string
  estado: EstadoCredencial
  lote_id: string
  emitida_en: string
  revocada_en: string | null
  motivo_revocacion: string | null
  credencial_anterior_id: string | null
}

export type FilaCarnets = {
  estudiante_id: string
  codigo: string
  apellidos: string
  nombres: string
  credencial: Credencial | null
  total_emitidas: number
}

export type ListadoCarnets = { aula_id: string; fecha: string; filas: FilaCarnets[] }

export type ArchivoDescargado = { blob: Blob; nombre: string; carnets: number }
