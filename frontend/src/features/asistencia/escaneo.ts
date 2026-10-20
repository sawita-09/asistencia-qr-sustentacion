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

export type TonoResultado = 'exito' | 'aviso'

export function tonoDeResultado(resultado: ResultadoAsistencia): TonoResultado {
  if (resultado.resultado !== 'CONFIRMADO') return 'aviso'
  return resultado.hecho.clasificacion === 'TARDANZA' ? 'aviso' : 'exito'
}

/** Texto breve del resultado (RF-ASI-02): qué pasó y, si aplica, la clasificación. */
export function describirResultado(resultado: ResultadoAsistencia): string {
  const hora = resultado.hecho.hora_observada?.slice(0, 5)
  switch (resultado.resultado) {
    case 'DUPLICADO':
      return `Duplicado: ${resultado.hecho.tipo.startsWith('SALIDA') ? 'salida' : 'ingreso'} ya registrado${hora ? ` a las ${hora}` : ''}.`
    case 'YA_REGISTRADO_MANUALMENTE':
      return 'Ya registrado manualmente: sin cambios.'
    default:
      if (resultado.hecho.tipo === 'INGRESO') {
        return resultado.hecho.clasificacion === 'TARDANZA'
          ? `Tardanza (${hora})`
          : `Puntual (${hora})`
      }
      return `Salida registrada (${hora})`
  }
}
