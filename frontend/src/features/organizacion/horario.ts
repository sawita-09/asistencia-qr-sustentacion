/** Reglas puras del formulario de horario (texto ↔ valores). */
import type { ValoresHorario } from '../../types/organizacion'

export type ValoresHorarioTexto = {
  apertura: string
  entrada: string
  tolerancia_minutos: string
  limite_qr: string
  salida_regular: string
  fin_salida: string
}

export const HORARIO_VACIO: ValoresHorarioTexto = {
  apertura: '07:15',
  entrada: '07:30',
  tolerancia_minutos: '10',
  limite_qr: '07:45',
  salida_regular: '14:45',
  fin_salida: '15:30',
}

/** Validación de formato en el cliente; la regla completa (§7.3) la aplica el servidor. */
export function validarHorarioTexto(v: ValoresHorarioTexto): string | null {
  const horas = [v.apertura, v.entrada, v.limite_qr, v.salida_regular, v.fin_salida]
  if (horas.some((h) => !/^\d{2}:\d{2}$/.test(h))) {
    return 'Completa todas las horas (formato HH:MM).'
  }
  const tolerancia = Number(v.tolerancia_minutos)
  if (!Number.isInteger(tolerancia) || tolerancia < 0 || tolerancia > 180) {
    return 'La tolerancia debe ser un número entero entre 0 y 180.'
  }
  return null
}

export function aValoresHorario(v: ValoresHorarioTexto): ValoresHorario {
  return {
    apertura: v.apertura,
    entrada: v.entrada,
    tolerancia_minutos: Number(v.tolerancia_minutos),
    limite_qr: v.limite_qr,
    salida_regular: v.salida_regular,
    fin_salida: v.fin_salida,
  }
}
