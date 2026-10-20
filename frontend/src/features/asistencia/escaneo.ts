/** Reglas puras del escáner (RF-ASI-01, RF-ASI-05): lector USB, repeticiones y resultados. */
import type { ResultadoAsistencia } from '../../types/asistencia'

/** Un lector USB escribe el token como teclado y termina con Enter. */
export const LONGITUD_MINIMA_TOKEN = 20
export const PAUSA_REPETICION_MS = 4_000
const CARACTER_TOKEN = /^[A-Za-z0-9]$/

export type EstadoTeclado = { buffer: string; ultimaTecla: number }

export const TECLADO_VACIO: EstadoTeclado = { buffer: '', ultimaTecla: 0 }

/**
 * Procesa una tecla. Devuelve el token completo cuando llega Enter con un
 * buffer válido; las pausas largas entre teclas (escritura humana) reinician el buffer.
 */
export function procesarTecla(
  estado: EstadoTeclado,
  tecla: string,
  ahora: number,
): { estado: EstadoTeclado; token: string | null } {
  const continua = ahora - estado.ultimaTecla < 250 || estado.buffer === ''
  const buffer = continua ? estado.buffer : ''
  if (tecla === 'Enter') {
    const token = buffer.toUpperCase()
    return {
      estado: TECLADO_VACIO,
      token: token.length >= LONGITUD_MINIMA_TOKEN ? token : null,
    }
  }
  if (!CARACTER_TOKEN.test(tecla)) {
    return { estado: { buffer, ultimaTecla: ahora }, token: null }
  }
  return { estado: { buffer: buffer + tecla, ultimaTecla: ahora }, token: null }
}

/** Normaliza lo leído por la cámara (una URL o texto con espacios no es un token). */
export function normalizarToken(texto: string): string | null {
  const limpio = texto.trim().toUpperCase()
  return /^[A-Z0-9]{20,64}$/.test(limpio) ? limpio : null
}

/** El mismo carnet leído de nuevo en pocos segundos no vuelve a enviarse (evita la ráfaga de la cámara). */
export function esRepeticion(
  token: string,
  ahora: number,
  ultimos: Map<string, number>,
  pausaMs = PAUSA_REPETICION_MS,
): boolean {
  const anterior = ultimos.get(token)
  return anterior !== undefined && ahora - anterior < pausaMs
}

export type TonoResultado = 'exito' | 'aviso' | 'peligro'

export function tonoDeResultado(resultado: ResultadoAsistencia): TonoResultado {
  if (resultado.resultado === 'RECHAZADO') return 'peligro'
  if (resultado.resultado !== 'CONFIRMADO' || resultado.advertencia) return 'aviso'
  return resultado.hecho?.clasificacion === 'TARDANZA' ? 'aviso' : 'exito'
}

const ADVERTENCIAS: Record<string, string> = {
  REEMPLAZA_AUSENTE_MANUAL: 'Tenía un «Ausente» manual: se reemplazó por este ingreso.',
}

/** Texto breve del resultado (RF-ASI-02): qué pasó y, si aplica, la clasificación. */
export function describirResultado(resultado: ResultadoAsistencia): string {
  const { hecho } = resultado
  const hora = hecho?.hora_observada?.slice(0, 5)
  const advertencia = resultado.advertencia
    ? ` ${ADVERTENCIAS[resultado.advertencia] ?? resultado.advertencia}`
    : ''
  if (resultado.resultado === 'RECHAZADO') {
    return `Rechazado: ${resultado.rechazo?.mensaje ?? 'no se registró'}.`
  }
  if (resultado.resultado === 'YA_REGISTRADO_MANUALMENTE' || !hecho) {
    return 'Ya registrado manualmente: sin cambios.'
  }
  if (resultado.resultado === 'DUPLICADO') {
    return `Duplicado: ${hecho.tipo.startsWith('SALIDA') ? 'salida' : 'ingreso'} ya registrado${hora ? ` a las ${hora}` : ''}.`
  }
  if (hecho.tipo === 'INGRESO') {
    const texto = hecho.clasificacion === 'TARDANZA' ? 'Tardanza' : 'Puntual'
    return `${texto}${hora ? ` (${hora})` : ''}${advertencia}`
  }
  return `Salida registrada${hora ? ` (${hora})` : ''}`
}
