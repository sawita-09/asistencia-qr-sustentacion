/** Contratos de la importación de nóminas (backend/app/modules/imports/schemas.py). */
import type { Aula } from './organizacion'

export type Clasificacion = 'VALIDA' | 'DUPLICADA' | 'EN_CONFLICTO' | 'RECHAZADA'

export const ETIQUETA_CLASIFICACION: Record<Clasificacion, string> = {
  VALIDA: 'Válida',
  DUPLICADA: 'Duplicada',
  EN_CONFLICTO: 'En conflicto',
  RECHAZADA: 'Rechazada',
}

export const ETIQUETA_SITUACION: Record<string, string> = {
  I: 'Ingresante',
  P: 'Promovido',
  PG: 'Permanece en el grado',
  RE: 'Reentrante',
}

export type FilaVistaPrevia = {
  orden: number
  clasificacion: Clasificacion
  accion: 'REGISTRAR' | 'INCORPORAR' | null
  motivo: string | null
  mensaje: string | null
  estudiante: { id: string; codigo: string } | null
  datos: {
    apellidos: string | null
    nombres: string | null
    tipo_documento: string | null
    numero_documento: string | null
    fecha_nacimiento: string | null
    situacion: string | null
  }
  repetida_en: number[]
}

export type VistaPrevia = {
  huella: string
  encabezado: {
    anio: number | null
    numero_ie: string | null
    nombre_ie: string | null
    codigo_modular: string | null
    nivel: string | null
    modalidad: string | null
    grado: string | null
    seccion: string | null
    inicio: string | null
    fin: string | null
  }
  resumen: { hombres: number; mujeres: number; total: number; repetidas: number; paginas: number }
  aula: Aula
  fecha_propuesta: string
  filas: FilaVistaPrevia[]
  conteos: Partial<Record<Clasificacion, number>>
}

export type FilaElegida = { orden: number; fecha_efectiva: string }

export type ResultadoImportacion = {
  lote_id: string
  aula: Aula
  resumen: {
    filas: number
    total_nomina: number | null
    registradas: number
    incorporadas: number
    omitidas: number
    casos_revision: number
  }
  filas: {
    orden: number
    resultado: 'REGISTRADA' | 'INCORPORADA' | 'OMITIDA'
    clasificacion: Clasificacion
    estudiante: { id: string; codigo: string; apellidos: string; nombres: string } | null
    caso_revision_id: string | null
  }[]
}
