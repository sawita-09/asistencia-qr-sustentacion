/**
 * Envía cada escaneo como un comando con su propio operation_id (RF-ASI-05): confirmado,
 * duplicado, ya registrado manualmente o rechazado. Sin respuesta del servidor (red caída,
 * plazo vencido, fallo no previsto) la lectura no se da por registrada ni por perdida: pasa a la
 * cola local con la hora del dispositivo y se envía sola, con la misma clave, cuando vuelve la
 * red (N-195, ADR-15). Sin conexión ni siquiera se intenta: se encola para no frenar la fila.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

import { nuevoOperationId } from '../../services/api'
import { servicioAsistencia } from '../../services/asistencia'
import { servicioOperaciones } from '../../services/operaciones'
import type { ModoEscaner, ResultadoAsistencia } from '../../types/asistencia'
import {
  alCambiarCola,
  anotarRechazada,
  encolar,
  fechaEscolar,
  leerCola,
  leerRechazadas,
  pendienteDe,
  pendientesDeOtrasCuentas,
  quitarDeCola,
  quitarRechazada,
  reintentarRechazada,
  separarVencidos,
  type ElementoCola,
} from './colaEscaner'
import {
  alEnviarCola,
  enLinea,
  enviarCola as enviarColaCompartida,
  esRechazoDefinitivo,
  marcarEnVuelo,
  porEnviarDe,
  soltarEnVuelo,
} from './envioCola'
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
  'Sigue escaneando: se enviará sola al volver la conexión. Todavía no está registrada.'

/** Se leyó otra vez un carnet cuya lectura ya esperaba en este equipo. */
export const MENSAJE_YA_EN_ESPERA =
  'Este carnet ya estaba en espera en este equipo: se enviará una sola vez.'

/** El equipo no dejó guardar (navegación privada estricta, sin espacio): no prometer el envío. */
export const MENSAJE_SIN_GUARDAR =
  'No se pudo enviar ni guardar en este equipo. Vuelve a leer el carnet o regístralo a mano.'

/** Intento periódico de envío mientras haya lecturas en la cola (N-195). */
const INTERVALO_ENVIO_MS = 30_000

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

function elementoDe(escaneo: Escaneo): ElementoCola {
  return {
    id: escaneo.id,
    token: escaneo.token,
    modo: escaneo.modo,
    hora: escaneo.hora,
    fecha: fechaEscolar(new Date(escaneo.hora)),
  }
}

function estadoCola(cuentaId: string) {
  const { vigentes, vencidos } = separarVencidos(leerCola(cuentaId), fechaEscolar(new Date()))
  return {
    vigentes,
    porEnviar: porEnviarDe(cuentaId).length,
    vencidos,
    otrasCuentas: pendientesDeOtrasCuentas(cuentaId),
    rechazadas: leerRechazadas(cuentaId),
  }
}

export function useEscaneo(modo: ModoEscaner | null, cuentaId: string) {
  const [cola, setCola] = useState(() => estadoCola(cuentaId))
  const [escaneos, setEscaneos] = useState<Escaneo[]>(() =>
    [...cola.vigentes].reverse().slice(0, 12).map(desdeCola),
  )
  const ultimos = useRef(new Map<string, number>())

  const refrescar = useCallback(() => setCola(estadoCola(cuentaId)), [cuentaId])

  const actualizar = useCallback((id: string, estado: Escaneo['estado']) => {
    setEscaneos((lista) => lista.map((e) => (e.id === id ? { ...e, estado } : e)))
  }, [])

  const aLaCola = useCallback(
    (escaneo: Escaneo) => {
      // Si ya se guardó antes de enviar, «repetida»: sigue en la cola y basta con decirlo.
      if (encolar(cuentaId, elementoDe(escaneo)) === 'sin_guardar') {
        actualizar(escaneo.id, { fase: 'rechazado', mensaje: MENSAJE_SIN_GUARDAR })
      } else {
        actualizar(escaneo.id, { fase: 'pendiente', mensaje: MENSAJE_PENDIENTE })
      }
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
        quitarDeCola(cuentaId, escaneo.id)
        actualizar(escaneo.id, { fase: 'ok', resultado })
        return
      } catch (error) {
        // Solo un rechazo del servidor es definitivo. Un fallo de red, de plazo o no previsto no
        // demuestra nada: el escaneo pudo confirmarse (invariante 12).
        if (esRechazoDefinitivo(error)) {
          // También queda en «Lecturas rechazadas» (antes solo se pintaba en la tarjeta, que se
          // pierde entre las 12 últimas): ese estudiante NO quedó registrado. «Ya estaba
          // registrado» (DUPLICADO), «ya registrado manualmente» y la suspensión no llegan
          // aquí: son respuestas, no errores, y no hay nada que atender.
          anotarRechazada(cuentaId, elementoDe(escaneo), error.message, error.codigo)
          quitarDeCola(cuentaId, escaneo.id)
          actualizar(escaneo.id, { fase: 'rechazado', mensaje: error.message })
          return
        }
      }
      try {
        const consulta = await servicioOperaciones.consultar(escaneo.id)
        if (consulta.confirmada) {
          quitarDeCola(cuentaId, escaneo.id)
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
    [cuentaId, actualizar, aLaCola],
  )

  /**
   * Envía la cola (N-195, N-196). El envío es compartido con el marco de la aplicación
   * (`envioCola.ts`): aquí solo se pintan sus pasos en las tarjetas.
   */
  const enviarCola = useCallback(() => enviarColaCompartida(cuentaId), [cuentaId])

  useEffect(() => {
    const dejarEnvio = alEnviarCola((evento) => {
      const { elemento } = evento
      if (evento.tipo === 'enviando') {
        const enviando: Escaneo['estado'] = { fase: 'enviando' }
        setEscaneos((lista) =>
          lista.some((e) => e.id === elemento.id)
            ? lista.map((e) => (e.id === elemento.id ? { ...e, estado: enviando } : e))
            : [{ ...desdeCola(elemento), estado: enviando }, ...lista].slice(0, 12),
        )
      } else if (evento.tipo === 'ok') {
        actualizar(elemento.id, { fase: 'ok', resultado: evento.resultado })
      } else if (evento.tipo === 'rechazado') {
        actualizar(elemento.id, { fase: 'rechazado', mensaje: evento.mensaje })
      } else {
        // Sin red otra vez, plazo o sesión vencida: lo pendiente se conserva, en orden.
        actualizar(elemento.id, { fase: 'pendiente', mensaje: MENSAJE_PENDIENTE })
      }
    })
    const dejarCola = alCambiarCola(refrescar)
    return () => {
      dejarEnvio()
      dejarCola()
    }
  }, [actualizar, refrescar])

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
      // Ese carnet ya espera en la cola con este modo: no se abre otra operación (su tarjeta
      // quedaba «pendiente» para siempre); se muestra la que hay y, con red, se intenta enviar.
      // La tarjeta de esa lectura sube arriba y lo dice (antes no se veía nada al releerlo y
      // parecía que el carnet no se había leído); si ya se está enviando, conserva su estado.
      const previa = pendienteDe(cuentaId, token, modo, fechaEscolar(new Date()))
      if (previa) {
        setEscaneos((lista) => {
          const actual = lista.find((e) => e.id === previa.id) ?? desdeCola(previa)
          const estado: Escaneo['estado'] =
            actual.estado.fase === 'pendiente'
              ? { fase: 'pendiente', mensaje: MENSAJE_YA_EN_ESPERA }
              : actual.estado
          return [{ ...actual, estado }, ...lista.filter((e) => e.id !== previa.id)].slice(0, 12)
        })
        if (enLinea()) void enviarCola()
        return true
      }
      const escaneo: Escaneo = {
        id: nuevoOperationId(),
        token,
        modo,
        momento: ahora,
        hora: new Date().toISOString(),
        estado: { fase: 'enviando' },
      }
      setEscaneos((lista) => [escaneo, ...lista].slice(0, 12))
      if (enLinea()) {
        // Primero al equipo y después a la red: con «wifi sin internet» la lectura quedaba solo
        // en memoria hasta un minuto, y recargar la pestaña la perdía. Si el equipo no deja
        // guardar, se envía igual.
        marcarEnVuelo(escaneo.id)
        encolar(cuentaId, elementoDe(escaneo))
        void ejecutar(escaneo).finally(() => soltarEnVuelo(escaneo.id))
      } else aLaCola(escaneo)
      return true
    },
    [modo, cuentaId, ejecutar, aLaCola, enviarCola],
  )

  const descartarVencido = useCallback(
    (id: string) => {
      quitarDeCola(cuentaId, id)
      refrescar()
    },
    [cuentaId, refrescar],
  )

  const descartarRechazada = useCallback((id: string) => quitarRechazada(cuentaId, id), [cuentaId])

  const reintentarRechazo = useCallback(
    (id: string) => {
      reintentarRechazada(cuentaId, id)
      void enviarCola()
    },
    [cuentaId, enviarCola],
  )

  return {
    escaneos,
    escanear,
    limpiar: () => setEscaneos((lista) => lista.filter((e) => e.estado.fase === 'pendiente')),
    pendientes: cola.porEnviar,
    vencidos: cola.vencidos,
    rechazadas: cola.rechazadas,
    otrasCuentas: cola.otrasCuentas,
    enviarAhora: enviarCola,
    descartarVencido,
    descartarRechazada,
    reintentarRechazo,
  }
}
