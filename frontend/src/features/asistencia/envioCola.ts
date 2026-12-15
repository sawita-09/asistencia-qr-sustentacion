/**
 * Envío de la cola del escáner, compartido por toda la aplicación (N-195, ADR-15). Antes vivía
 * dentro de la pantalla «Escáner»: si la persona leía carnets sin red y pasaba a otra pantalla,
 * nada se enviaba al volver la conexión. Ahora lo llaman el marco (en cualquier pantalla) y el
 * escáner; un candado por cuenta impide dos envíos a la vez.
 */
import { CODIGOS_SESION_TERMINADA, ErrorApi } from '../../services/api'
import { servicioAsistencia } from '../../services/asistencia'
import type { ResultadoAsistencia } from '../../types/asistencia'
import {
  anotarRechazada,
  avisarCambioCola,
  fechaEscolar,
  leerCola,
  quitarDeCola,
  separarVencidos,
  type ElementoCola,
} from './colaEscaner'

export type EventoEnvio =
  | { tipo: 'enviando'; elemento: ElementoCola }
  | { tipo: 'ok'; elemento: ElementoCola; resultado: ResultadoAsistencia }
  | { tipo: 'rechazado'; elemento: ElementoCola; mensaje: string }
  | { tipo: 'pendiente'; elemento: ElementoCola }

const oyentes = new Set<(evento: EventoEnvio) => void>()
const enCurso = new Set<string>()

/** Oye cada paso del envío (para pintar las tarjetas del escáner). Devuelve cómo dejar de oír. */
export function alEnviarCola(oyente: (evento: EventoEnvio) => void): () => void {
  oyentes.add(oyente)
  return () => {
    oyentes.delete(oyente)
  }
}

function avisar(evento: EventoEnvio) {
  for (const oyente of oyentes) oyente(evento)
}

export function enLinea(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false
}

/**
 * Rechazo del servidor que no cambiará al reintentar (la sesión vencida no lo es). Solo vale si
 * lo dijo la API, con su código: un 403 o 429 en HTML de lo que hay delante (Cloudflare, Render)
 * no dice nada de la lectura, y tratarlo como rechazo la sacaba de la cola.
 */
export function esRechazoDefinitivo(error: unknown): error is ErrorApi {
  return (
    error instanceof ErrorApi &&
    !error.resultadoIncierto &&
    error.estado !== 401 &&
    error.codigo !== 'error_desconocido' &&
    !CODIGOS_SESION_TERMINADA.has(error.codigo)
  )
}

/**
 * La API respondió con un error propio (5xx con su código) a ESTA lectura: no es que no haya
 * red ni que la API esté dormida. Lo que va detrás en la cola no tiene por qué esperar.
 */
function esFalloDeEstaLectura(error: unknown): boolean {
  return (
    error instanceof ErrorApi &&
    error.tipo === 'http' &&
    (error.estado ?? 0) >= 500 &&
    error.codigo !== 'error_desconocido' &&
    error.codigo !== 'api_no_disponible'
  )
}

/** Con tantos fallos seguidos ya no es una lectura: es el servidor. Se deja para el próximo intento. */
const MAXIMO_FALLOS_SEGUIDOS = 3

/** Lecturas del día escolar de hoy que siguen en la cola de la cuenta. */
export function vigentesDe(cuentaId: string): ElementoCola[] {
  return separarVencidos(leerCola(cuentaId), fechaEscolar(new Date())).vigentes
}

/**
 * Lecturas cuyo primer envío está en curso desde el escáner. Se guardan en la cola ANTES de
 * enviarlas (si la pestaña se recarga con «wifi sin internet» no se pierden), pero mientras su
 * envío sigue en curso ni se cuentan como pendientes ni las toma el envío de la cola.
 */
const enVuelo = new Set<string>()

export function marcarEnVuelo(id: string): void {
  enVuelo.add(id)
}

export function soltarEnVuelo(id: string): void {
  if (enVuelo.delete(id)) avisarCambioCola()
}

/** Lo que de verdad espera para enviarse: las vigentes sin las que están en pleno envío. */
export function porEnviarDe(cuentaId: string): ElementoCola[] {
  return vigentesDe(cuentaId).filter((e) => !enVuelo.has(e.id))
}

/**
 * Envía la cola en orden, con la misma clave y la hora del dispositivo (N-195, N-196). Se
 * detiene en el primer fallo incierto del canal (sin red, plazo, sesión vencida, API dormida) y
 * conserva lo pendiente. Un rechazo definitivo saca la lectura de la cola y la deja anotada
 * como rechazada. Si la API falla con una lectura en particular, esa se queda y siguen las
 * demás (antes, una sola lectura con fallo repetido detenía todo lo que iba detrás); las otras
 * lecturas de ese mismo carnet esperan, para no enviar su salida antes que su ingreso.
 */
export async function enviarCola(cuentaId: string): Promise<void> {
  if (enCurso.has(cuentaId) || !enLinea()) return
  enCurso.add(cuentaId)
  try {
    let fallosSeguidos = 0
    const enEspera = new Set<string>()
    for (const elemento of vigentesDe(cuentaId)) {
      if (enVuelo.has(elemento.id) || enEspera.has(elemento.token)) {
        enEspera.add(elemento.token)
        continue
      }
      avisar({ tipo: 'enviando', elemento })
      const enviar =
        elemento.modo === 'INGRESO' ? servicioAsistencia.ingresoQr : servicioAsistencia.salidaQr
      try {
        const resultado = await enviar(elemento.id, elemento.token, elemento.hora)
        quitarDeCola(cuentaId, elemento.id)
        avisar({ tipo: 'ok', elemento, resultado })
        fallosSeguidos = 0
      } catch (error) {
        if (esRechazoDefinitivo(error)) {
          anotarRechazada(cuentaId, elemento, error.message, error.codigo)
          quitarDeCola(cuentaId, elemento.id)
          avisar({ tipo: 'rechazado', elemento, mensaje: error.message })
          continue
        }
        avisar({ tipo: 'pendiente', elemento })
        fallosSeguidos += 1
        if (esFalloDeEstaLectura(error) && fallosSeguidos < MAXIMO_FALLOS_SEGUIDOS) {
          enEspera.add(elemento.token)
          continue
        }
        break
      }
    }
  } finally {
    enCurso.delete(cuentaId)
  }
}
