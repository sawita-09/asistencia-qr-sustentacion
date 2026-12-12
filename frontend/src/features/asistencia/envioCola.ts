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

/** Rechazo del servidor que no cambiará al reintentar (la sesión vencida no lo es). */
export function esRechazoDefinitivo(error: unknown): error is ErrorApi {
  return (
    error instanceof ErrorApi &&
    !error.resultadoIncierto &&
    error.estado !== 401 &&
    !CODIGOS_SESION_TERMINADA.has(error.codigo)
  )
}

/** Lecturas del día escolar de hoy que siguen en la cola de la cuenta. */
export function vigentesDe(cuentaId: string): ElementoCola[] {
  return separarVencidos(leerCola(cuentaId), fechaEscolar(new Date())).vigentes
}

/**
 * Envía la cola en orden, con la misma clave y la hora del dispositivo (N-195, N-196). Se
 * detiene en el primer fallo incierto (sin red, plazo, sesión vencida) y conserva lo pendiente.
 * Un rechazo definitivo saca la lectura de la cola y la deja anotada como rechazada.
 */
export async function enviarCola(cuentaId: string): Promise<void> {
  if (enCurso.has(cuentaId) || !enLinea()) return
  enCurso.add(cuentaId)
  try {
    for (const elemento of vigentesDe(cuentaId)) {
      avisar({ tipo: 'enviando', elemento })
      const enviar =
        elemento.modo === 'INGRESO' ? servicioAsistencia.ingresoQr : servicioAsistencia.salidaQr
      try {
        const resultado = await enviar(elemento.id, elemento.token, elemento.hora)
        quitarDeCola(cuentaId, elemento.id)
        avisar({ tipo: 'ok', elemento, resultado })
      } catch (error) {
        if (esRechazoDefinitivo(error)) {
          anotarRechazada(cuentaId, elemento, error.message)
          quitarDeCola(cuentaId, elemento.id)
          avisar({ tipo: 'rechazado', elemento, mensaje: error.message })
          continue
        }
        avisar({ tipo: 'pendiente', elemento })
        break
      }
    }
  } finally {
    enCurso.delete(cuentaId)
  }
}
