/**
 * Envía cada escaneo como un comando con su propio operation_id (RF-ASI-05): confirmado,
 * duplicado, ya registrado manualmente o rechazado. Sin respuesta del servidor (red caída,
 * plazo vencido, fallo no previsto) la lectura no se da por registrada ni por perdida: pasa a la
 * cola local con la hora del dispositivo y se envía sola, con la misma clave, cuando vuelve la
 * red (N-195, ADR-15). Sin conexión ni siquiera se intenta: se encola para no frenar la fila.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

import { CODIGOS_SESION_TERMINADA, ErrorApi, nuevoOperationId } from '../../services/api'
import { servicioAsistencia } from '../../services/asistencia'
import { servicioOperaciones } from '../../services/operaciones'
import type { ModoEscaner, ResultadoAsistencia } from '../../types/asistencia'
import {
  encolar,
  fechaEscolar,
  leerCola,
  pendientesDeOtrasCuentas,
  quitarDeCola,
  separarVencidos,
  type ElementoCola,
} from './colaEscaner'
import { esRepeticion } from './escaneo'

export type Escaneo = {
  id: string
  token: string
  modo: ModoEscaner
  /** Instante de la lectura en el equipo (milisegundos). */
  momento: number
  /** La misma hora, en ISO: es la que viaja si la lectura se envía desde la cola. */
  hora: string
  estado:
    | { fase: 'enviando' }
    | { fase: 'ok'; resultado: ResultadoAsistencia }
    | { fase: 'rechazado'; mensaje: string }
    | { fase: 'pendiente'; mensaje: string }
}

export const MENSAJE_PENDIENTE =
  'Guardada en este equipo: se enviará al volver la conexión. Todavía no está registrada.'

/** Intento periódico de envío mientras haya lecturas en la cola (N-195). */
const INTERVALO_ENVIO_MS = 30_000

function enLinea(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false
}

/** Rechazo del servidor que no cambiará al reintentar (la sesión vencida no lo es). */
function esRechazoDefinitivo(error: unknown): error is ErrorApi {
  return (
    error instanceof ErrorApi &&
    !error.resultadoIncierto &&
    error.estado !== 401 &&
    !CODIGOS_SESION_TERMINADA.has(error.codigo)
  )
}

function desdeCola(e: ElementoCola): Escaneo {
  return {
    id: e.id,
    token: e.token,
    modo: e.modo,
    momento: Date.parse(e.hora),
    hora: e.hora,
    estado: { fase: 'pendiente', mensaje: MENSAJE_PENDIENTE },
  }
}

function estadoCola(cuentaId: string) {
  const { vigentes, vencidos } = separarVencidos(leerCola(cuentaId), fechaEscolar(new Date()))
  return { vigentes, vencidos, otrasCuentas: pendientesDeOtrasCuentas(cuentaId) }
}

export function useEscaneo(modo: ModoEscaner | null, cuentaId: string) {
  const [cola, setCola] = useState(() => estadoCola(cuentaId))
  const [escaneos, setEscaneos] = useState<Escaneo[]>(() =>
    [...cola.vigentes].reverse().slice(0, 12).map(desdeCola),
  )
  const ultimos = useRef(new Map<string, number>())
  const enviandoCola = useRef(false)

  const refrescar = useCallback(() => setCola(estadoCola(cuentaId)), [cuentaId])

  const actualizar = useCallback((id: string, estado: Escaneo['estado']) => {
    setEscaneos((lista) => lista.map((e) => (e.id === id ? { ...e, estado } : e)))
  }, [])

  const aLaCola = useCallback(
    (escaneo: Escaneo) => {
      encolar(cuentaId, {
        id: escaneo.id,
        token: escaneo.token,
        modo: escaneo.modo,
        hora: escaneo.hora,
        fecha: fechaEscolar(new Date(escaneo.hora)),
      })
      actualizar(escaneo.id, { fase: 'pendiente', mensaje: MENSAJE_PENDIENTE })
      refrescar()
    },
    [cuentaId, actualizar, refrescar],
  )

  /** Primer intento, en línea y sin la hora del dispositivo (la decide el servidor). */
  const ejecutar = useCallback(
    async (escaneo: Escaneo) => {
      const enviar =
        escaneo.modo === 'INGRESO' ? servicioAsistencia.ingresoQr : servicioAsistencia.salidaQr
      try {
        const resultado = await enviar(escaneo.id, escaneo.token)
        actualizar(escaneo.id, { fase: 'ok', resultado })
        return
      } catch (error) {
        // Solo un rechazo del servidor es definitivo. Un fallo de red, de plazo o no previsto no
        // demuestra nada: el escaneo pudo confirmarse (invariante 12).
        if (esRechazoDefinitivo(error)) {
          actualizar(escaneo.id, { fase: 'rechazado', mensaje: error.message })
          return
        }
      }
      try {
        const consulta = await servicioOperaciones.consultar(escaneo.id)
        if (consulta.confirmada) {
          actualizar(escaneo.id, {
            fase: 'ok',
            resultado: consulta.resultado as unknown as ResultadoAsistencia,
          })
          return
        }
      } catch {
        // Sin red tampoco se puede consultar: a la cola.
      }
      aLaCola(escaneo)
    },
    [actualizar, aLaCola],
  )

  /** Envía la cola en orden, con la misma clave y la hora del dispositivo (N-195, N-196). */
  const enviarCola = useCallback(async () => {
    if (enviandoCola.current || !enLinea()) return
    enviandoCola.current = true
    try {
      for (const elemento of estadoCola(cuentaId).vigentes) {
        const enviando: Escaneo['estado'] = { fase: 'enviando' }
        setEscaneos((lista) =>
          lista.some((e) => e.id === elemento.id)
            ? lista.map((e) => (e.id === elemento.id ? { ...e, estado: enviando } : e))
            : [{ ...desdeCola(elemento), estado: enviando }, ...lista].slice(0, 12),
        )
        const enviar =
          elemento.modo === 'INGRESO' ? servicioAsistencia.ingresoQr : servicioAsistencia.salidaQr
        try {
          const resultado = await enviar(elemento.id, elemento.token, elemento.hora)
          quitarDeCola(cuentaId, elemento.id)
          actualizar(elemento.id, { fase: 'ok', resultado })
        } catch (error) {
          if (esRechazoDefinitivo(error)) {
            quitarDeCola(cuentaId, elemento.id)
            actualizar(elemento.id, { fase: 'rechazado', mensaje: error.message })
            continue
          }
          // Sin red otra vez, plazo o sesión vencida: lo pendiente se conserva, en orden.
          actualizar(elemento.id, { fase: 'pendiente', mensaje: MENSAJE_PENDIENTE })
          break
        }
      }
    } finally {
      enviandoCola.current = false
      refrescar()
    }
  }, [cuentaId, actualizar, refrescar])

  // Al abrir (o al volver a ingresar con la misma cuenta), al volver la red y cada 30 s.
  useEffect(() => {
    void enviarCola()
    const alVolver = () => void enviarCola()
    window.addEventListener('online', alVolver)
    const intervalo = window.setInterval(() => {
      if (leerCola(cuentaId).length > 0) void enviarCola()
    }, INTERVALO_ENVIO_MS)
    return () => {
      window.removeEventListener('online', alVolver)
      window.clearInterval(intervalo)
    }
  }, [cuentaId, enviarCola])

  /** Nuevo escaneo (de cámara o lector). Ignora repeticiones inmediatas del mismo carnet. */
  const escanear = useCallback(
    (token: string, ahora = Date.now()) => {
      if (!modo) return false
      if (esRepeticion(token, ahora, ultimos.current)) return false
      ultimos.current.set(token, ahora)
      const escaneo: Escaneo = {
        id: nuevoOperationId(),
        token,
        modo,
        momento: ahora,
        hora: new Date().toISOString(),
        estado: { fase: 'enviando' },
      }
      setEscaneos((lista) => [escaneo, ...lista].slice(0, 12))
      if (enLinea()) void ejecutar(escaneo)
      else aLaCola(escaneo)
      return true
    },
    [modo, ejecutar, aLaCola],
  )

  const descartarVencido = useCallback(
    (id: string) => {
      quitarDeCola(cuentaId, id)
      refrescar()
    },
    [cuentaId, refrescar],
  )

  return {
    escaneos,
    escanear,
    limpiar: () => setEscaneos((lista) => lista.filter((e) => e.estado.fase === 'pendiente')),
    pendientes: cola.vigentes.length,
    vencidos: cola.vencidos,
    otrasCuentas: cola.otrasCuentas,
    enviarAhora: enviarCola,
    descartarVencido,
  }
}
