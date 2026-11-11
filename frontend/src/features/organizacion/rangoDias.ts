/**
 * Varios días sin clases de una vez (N-212): las mismas reglas que la RPC
 * `api.calendario_excepcion_crear_rango`, para avisar antes de enviar.
 */

/** Máximo de días seguidos (de «Desde» a «Hasta», contando ambos). */
export const MAXIMO_DIAS_RANGO = 31

function aFecha(valor: string): Date | null {
  const [anio, mes, dia] = valor.split('-').map(Number)
  return anio && mes && dia ? new Date(Date.UTC(anio, mes - 1, dia)) : null
}

/** Días de lunes a viernes entre dos fechas ISO, ambas incluidas (vacío si el rango no vale). */
export function diasHabilesEntre(desde: string, hasta: string): string[] {
  const inicio = aFecha(desde)
  const fin = aFecha(hasta)
  if (!inicio || !fin || fin < inicio) return []
  const dias: string[] = []
  for (const d = inicio; d <= fin; d.setUTCDate(d.getUTCDate() + 1)) {
    const semana = d.getUTCDay()
    if (semana !== 0 && semana !== 6) dias.push(d.toISOString().slice(0, 10))
  }
  return dias
}

/** El mensaje de error del rango, o null si se puede enviar. */
export function validarRango(desde: string, hasta: string): string | null {
  const inicio = aFecha(desde)
  const fin = aFecha(hasta)
  if (!inicio || !fin) return 'Indica las fechas «Desde» y «Hasta».'
  if (fin < inicio) return 'La fecha «Hasta» no puede ser anterior a «Desde».'
  if ((fin.getTime() - inicio.getTime()) / 86_400_000 + 1 > MAXIMO_DIAS_RANGO) {
    return `Se pueden marcar hasta ${MAXIMO_DIAS_RANGO} días seguidos de una vez.`
  }
  if (diasHabilesEntre(desde, hasta).length === 0) {
    return 'Entre esas fechas no hay ningún día de lunes a viernes.'
  }
  return null
}
