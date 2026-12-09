import { isAuthRetryableFetchError } from '@supabase/supabase-js'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import { supabase } from '../lib/supabase'
import { configurarApi, ErrorApi } from '../services/api'
import { olvidarConversaciones } from '../features/asistente/memoria'
import { olvidarCifras } from '../lib/cifrasRecordadas'
import { desactivarEsteDispositivo } from '../services/avisos'
import { servicioSesion } from '../services/sesion'
import {
  leerActividadCompartida,
  limpiarActividadCompartida,
  useActividadHumana,
} from './actividad'
import {
  ContextoSesion,
  MENSAJE_SESION_CERRADA,
  type EstadoSesion,
  type ValorSesion,
} from './contexto'
import {
  cuentaConocida,
  hayCierrePendiente,
  limpiarCierrePendiente,
  marcarCierrePendiente,
  olvidarCuenta,
  recordarCuenta,
  vigenteSinConexion,
} from './cuentaConocida'

const MENSAJE_CREDENCIALES = 'Correo o contraseña incorrectos.'
const MENSAJE_INACTIVIDAD = 'La sesión venció por inactividad. Inicia sesión nuevamente.'
/** Sin conexión, cada cuánto se intenta confirmar la sesión (además del evento del navegador). */
const INTERVALO_RECONEXION_MS = 30_000
/**
 * Al confirmar la sesión no se espera a Auth más de esto: sin red, Supabase reintenta renovar un
 * token vencido hasta unos 30 s. Menos si el navegador ya sabe que no hay red.
 */
const PLAZO_AUTH_MS = { sinRed: 1_500, conRed: 5_000 }

function mensajeDeAuth(codigo: string | undefined): string {
  switch (codigo) {
    case 'invalid_credentials':
      return MENSAJE_CREDENCIALES
    case 'email_not_confirmed':
      return 'Tu cuenta aún no está activada. Usa el enlace de invitación que recibiste por correo.'
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
      return 'Demasiados intentos. Espera unos minutos e intenta nuevamente.'
    default:
      return 'No se pudo iniciar sesión. Intenta nuevamente.'
  }
}

async function tokenActual(): Promise<string | null> {
  const { data } = await supabase.auth.getSession()
  return data.session?.access_token ?? null
}

/** La sesión guardada por Auth, o 'plazo' si no respondió a tiempo (no cierra nada). */
async function sesionDeAuth() {
  const plazo = navigator.onLine === false ? PLAZO_AUTH_MS.sinRed : PLAZO_AUTH_MS.conRed
  let temporizador: ReturnType<typeof setTimeout> | undefined
  const vencido = new Promise<'plazo'>((listo) => {
    temporizador = setTimeout(() => listo('plazo'), plazo)
  })
  try {
    return await Promise.race([supabase.auth.getSession(), vencido])
  } finally {
    clearTimeout(temporizador)
  }
}

/** No hubo respuesta del servidor: el fallo no dice nada de la sesión (N-199). */
function esFaltaDeRed(error: unknown): boolean {
  return error instanceof ErrorApi && (error.tipo === 'red' || error.tipo === 'plazo')
}

/** Cierra la sesión en este navegador (y la revoca en Auth si aún es válida). */
async function cerrarSesionLocal() {
  limpiarActividadCompartida()
  // F17: la conversación con el asistente no queda para quien use el equipo después.
  olvidarConversaciones()
  olvidarCifras()
  olvidarCuenta()
  await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
}

/**
 * Completa en el servidor un cierre hecho sin red (RF-ACC-06). Devuelve false si sigue sin
 * poder hacerlo; un rechazo del servidor también vale: la sesión ya no existe allí.
 */
async function completarCierrePendiente(): Promise<boolean> {
  if (!hayCierrePendiente()) return true
  try {
    await servicioSesion.cerrar()
  } catch (error) {
    if (!(error instanceof ErrorApi && error.tipo === 'http')) return false
  }
  limpiarCierrePendiente()
  await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
  return true
}

export function ProveedorSesion({ children }: { children: ReactNode }) {
  const [sesion, setSesion] = useState<EstadoSesion>({ estado: 'cargando' })
  const sesionRef = useRef(sesion)
  // En el mismo paso en que la pantalla cambia (no un instante después): quien pulse «Cerrar
  // sesión» apenas aparece el modo sin conexión debe encontrar ya ese estado.
  useLayoutEffect(() => {
    sesionRef.current = sesion
  }, [sesion])
  // Cierre voluntario en curso: una petición que ya iba en camino puede volver con 401
  // (el servidor ya cerró la sesión) y no debe cambiar el aviso por «la sesión se cerró».
  const cerrandoRef = useRef(false)

  const terminarSesion = useCallback(async (texto: string) => {
    const { estado } = sesionRef.current
    if (cerrandoRef.current || (estado !== 'autenticado' && estado !== 'sin_conexion')) {
      return
    }
    setSesion({ estado: 'anonimo', aviso: { tipo: 'aviso', texto } })
    await cerrarSesionLocal()
  }, [])

  // El cliente de la API usa el token vigente y avisa si el servidor terminó la sesión.
  useEffect(() => {
    configurarApi({
      obtenerToken: tokenActual,
      alTerminarSesion: (error: ErrorApi) => {
        void terminarSesion(error.message)
      },
    })
  }, [terminarSesion])

  /**
   * Sin respuesta del servidor: abre el modo sin conexión con la última cuenta conocida si sigue
   * dentro de la hora sin actividad (N-199, N-200). Devuelve false si no hay cuenta conocida.
   */
  const abrirSinConexion = useCallback((): boolean => {
    const cuenta = cuentaConocida()
    if (!cuenta) return false
    if (!vigenteSinConexion(cuenta, leerActividadCompartida(), Date.now())) {
      // El servidor también la dio por vencida: recibió menos actividad que este equipo.
      olvidarCuenta()
      limpiarActividadCompartida()
      setSesion({ estado: 'anonimo', aviso: { tipo: 'aviso', texto: MENSAJE_INACTIVIDAD } })
      return true
    }
    setSesion((previa) =>
      previa.estado === 'sin_conexion' ? previa : { estado: 'sin_conexion', cuenta },
    )
    return true
  }, [])

  /**
   * Confirma la sesión con el servidor. Al reconectar (N-201) solo se aplica si sigue en modo sin
   * conexión: un cierre o un vencimiento ocurrido mientras tanto manda.
   */
  const cargar = useCallback(
    async (senal?: AbortSignal, reconexion = false) => {
      const sigue = () => !reconexion || sesionRef.current.estado === 'sin_conexion'
      if (hayCierrePendiente()) {
        await completarCierrePendiente()
        setSesion({ estado: 'anonimo', aviso: null })
        return
      }
      const auth = await sesionDeAuth()
      if (!sigue()) return
      if (auth === 'plazo') {
        if (abrirSinConexion()) return
        setSesion({
          estado: 'error',
          mensaje: 'No hay conexión con el servidor. Revisa la red e intenta nuevamente.',
        })
        return
      }
      const { data, error: errorAuth } = auth
      if (!data.session?.access_token) {
        // Sin red, Supabase no puede renovar un token vencido y responde sin sesión.
        if (isAuthRetryableFetchError(errorAuth) && abrirSinConexion()) return
        setSesion({ estado: 'anonimo', aviso: null })
        return
      }
      try {
        const cuenta = await servicioSesion.yo(senal)
        if (!sigue()) return
        recordarCuenta(cuenta)
        setSesion({ estado: 'autenticado', cuenta })
      } catch (error) {
        if ((error instanceof ErrorApi && error.tipo === 'cancelado') || !sigue()) {
          return
        }
        if (
          error instanceof ErrorApi &&
          error.tipo === 'http' &&
          (error.estado === 401 || error.estado === 403)
        ) {
          await cerrarSesionLocal()
          setSesion({ estado: 'anonimo', aviso: { tipo: 'aviso', texto: error.message } })
          return
        }
        if (esFaltaDeRed(error) && abrirSinConexion()) return
        setSesion({
          estado: 'error',
          mensaje:
            error instanceof ErrorApi
              ? error.message
              : 'No se pudo verificar la sesión. Intenta nuevamente.',
        })
      }
    },
    [abrirSinConexion],
  )

  useEffect(() => {
    const controlador = new AbortController()
    // Sincroniza con un sistema externo (la sesión guardada por Supabase): el
    // estado se actualiza solo después de leerla, nunca de forma síncrona.
    // eslint-disable-next-line react/set-state-in-effect
    void cargar(controlador.signal)
    // Si la sesión se cierra en otra pestaña, esta también vuelve al ingreso.
    const { data } = supabase.auth.onAuthStateChange((evento) => {
      // Sobre el estado MÁS RECIENTE: si esta pestaña ya cerró la sesión (con su aviso)
      // pero aún no redibujó, el evento no debe borrar ese aviso.
      if (evento === 'SIGNED_OUT') {
        olvidarCuenta()
        setSesion((previa) =>
          previa.estado === 'autenticado' || previa.estado === 'sin_conexion'
            ? { estado: 'anonimo', aviso: null }
            : previa,
        )
      }
    })
    return () => {
      controlador.abort()
      data.subscription.unsubscribe()
    }
  }, [cargar])

  // N-201: sin conexión, se confirma la sesión al volver la red y cada 30 s (una a la vez).
  const sinConexion = sesion.estado === 'sin_conexion'
  useEffect(() => {
    if (!sinConexion) return
    let confirmando = false
    const confirmar = () => {
      if (confirmando) return
      confirmando = true
      void cargar(undefined, true).finally(() => {
        confirmando = false
      })
    }
    window.addEventListener('online', confirmar)
    const intervalo = window.setInterval(confirmar, INTERVALO_RECONEXION_MS)
    return () => {
      window.removeEventListener('online', confirmar)
      window.clearInterval(intervalo)
    }
  }, [sinConexion, cargar])

  const registrarIngreso = useCallback(async (token: string) => {
    try {
      const cuenta = await servicioSesion.iniciar(token)
      cerrandoRef.current = false
      limpiarCierrePendiente()
      recordarCuenta(cuenta)
      setSesion({ estado: 'autenticado', cuenta })
    } catch (error) {
      await cerrarSesionLocal()
      throw new Error(error instanceof ErrorApi ? error.message : 'No se pudo iniciar sesión.')
    }
  }, [])

  const ingresar = useCallback(
    async (correo: string, contrasena: string) => {
      // Antes de entrar con otra cuenta, el servidor cierra la que se cerró sin red.
      await completarCierrePendiente()
      const { data, error } = await supabase.auth.signInWithPassword({
        email: correo.trim(),
        password: contrasena,
      })
      if (error || !data.session) {
        throw new Error(mensajeDeAuth(error?.code))
      }
      await registrarIngreso(data.session.access_token)
    },
    [registrarIngreso],
  )

  const completarIngreso = useCallback(async () => {
    const token = await tokenActual()
    if (!token) {
      throw new Error('La sesión del enlace ya no es válida. Solicita un enlace nuevo.')
    }
    await registrarIngreso(token)
  }, [registrarIngreso])

  const cerrarSesion = useCallback(async () => {
    cerrandoRef.current = true
    // Este celular deja de recibir avisos (N-159), mientras la sesión sigue vigente.
    await desactivarEsteDispositivo()
    // Primero el servidor (marca la sesión como cerrada); luego Auth en este navegador. Sin red
    // queda pendiente: se completa al volver la red, antes de abrir ninguna sesión. En modo sin
    // conexión ni se intenta: pedir el token a Auth puede tardar hasta 30 s.
    if (sesionRef.current.estado === 'sin_conexion') {
      marcarCierrePendiente()
    } else {
      await servicioSesion.cerrar().catch((error: unknown) => {
        if (esFaltaDeRed(error)) marcarCierrePendiente()
      })
    }
    setSesion({
      estado: 'anonimo',
      aviso: { tipo: 'info', texto: MENSAJE_SESION_CERRADA },
    })
    await cerrarSesionLocal()
  }, [])

  // Sin conexión el reloj sigue corriendo en el equipo (N-200); el envío al servidor falla y se ignora.
  const cuentaActiva =
    sesion.estado === 'autenticado' || sesion.estado === 'sin_conexion' ? sesion.cuenta : null
  useActividadHumana({
    activo: cuentaActiva !== null,
    venceEn: cuentaActiva?.sesion_vence_en ?? null,
    // N-167/N-227: 7 días para una cuenta solo de familia, ocho horas para el personal.
    plazoMs: cuentaActiva?.inactividad_segundos
      ? cuentaActiva.inactividad_segundos * 1000
      : undefined,
    enviarActividad: servicioSesion.registrarActividad,
    alVencer: () => {
      void terminarSesion(MENSAJE_INACTIVIDAD)
    },
  })

  const valor = useMemo<ValorSesion>(
    () => ({
      sesion,
      ingresar,
      completarIngreso,
      cerrarSesion,
      reintentar: () => {
        setSesion({ estado: 'cargando' })
        void cargar()
      },
    }),
    [sesion, ingresar, completarIngreso, cerrarSesion, cargar],
  )

  return <ContextoSesion.Provider value={valor}>{children}</ContextoSesion.Provider>
}
