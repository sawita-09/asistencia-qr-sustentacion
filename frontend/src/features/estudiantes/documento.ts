import { FORMATO_DOCUMENTO, type TipoDocumento } from '../../types/estudiantes'

const PATRONES: Record<TipoDocumento, RegExp> = {
  DNI: /^[0-9]{8}$/,
  CODIGO_ESTUDIANTE: /^[0-9]{14}$/,
  CE: /^[0-9A-Z]{6,12}$/,
  PASAPORTE: /^[0-9A-Z]{6,12}$/,
}

/** Aviso preventivo de formato; la autoridad es la base de datos (N-17). */
export function problemaDocumento(tipo: TipoDocumento, numero: string): string | null {
  const limpio = numero.replace(/\s/g, '').toUpperCase()
  if (!limpio) return 'Escribe el número de documento.'
  return PATRONES[tipo].test(limpio) ? null : `Formato: ${FORMATO_DOCUMENTO[tipo]}`
}
