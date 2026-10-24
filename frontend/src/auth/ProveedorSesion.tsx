import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { supabase } from '../lib/supabase'
import { configurarApi, ErrorApi } from '../services/api'
import { desactivarEsteDispositivo } from '../services/avisos'
import { servicioSesion } from '../services/sesion'
import { limpiarActividadCompartida, useActividadHumana } from './actividad'
import {
  ContextoSesion,
  MENSAJE_SESION_CERRADA,
  type EstadoSesion,
  type ValorSesion,
} from './contexto'

const MENSAJE_CREDENCIALES = 'Correo o contraseña incorrectos.'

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

/** Cierra la sesión en este navegador (y la revoca en Auth si aún es válida). */
async function cerrarSesionLocal() {
  limpiarActividadCompartida()
  await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
}

export function ProveedorSesion({ children }: { children: ReactNode }) {
  const [sesion, setSesion] = useState<EstadoSesion>({ estado: 'cargando' })
  const sesionRef = useRef(sesion)
  useEffect(() => {
    sesionRef.current = sesion
  }, [sesion])
  // Cierre voluntario en curso: una petición que ya iba en camino puede volver con 401
  // (el servidor ya cerró la sesión) y no debe cambiar el aviso por «la sesión se cerró».
  const cerrandoRef = useRef(false)

  const terminarSesion = useCallback(async (texto: string) => {
    if (cerrandoRef.current || sesionRef.current.estado !== 'autenticado') {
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

  const cargar = useCallback(async (senal?: AbortSignal) => {
    if (!(await tokenActual())) {
      setSesion({ estado: 'anonimo', aviso: null })
      return
    }
    try {
      const cuenta = await servicioSesion.yo(senal)
      setSesion({ estado: 'autenticado', cuenta })
    } catch (error) {
      if (error instanceof ErrorApi && error.tipo === 'cancelado') {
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
      setSesion({
        estado: 'error',
        mensaje:
          error instanceof ErrorApi
            ? error.message
            : 'No se pudo verificar la sesión. Intenta nuevamente.',
      })
    }
  }, [])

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
        setSesion((previa) =>
          previa.estado === 'autenticado' ? { estado: 'anonimo', aviso: null } : previa,
        )
      }
    })
    return () => {
      controlador.abort()
      data.subscription.unsubscribe()
    }
  }, [cargar])

  const registrarIngreso = useCallback(async (token: string) => {
    try {
      const cuenta = await servicioSesion.iniciar(token)
      cerrandoRef.current = false
      setSesion({ estado: 'autenticado', cuenta })
    } catch (error) {
      await cerrarSesionLocal()
      throw new Error(error instanceof ErrorApi ? error.message : 'No se pudo iniciar sesión.')
    }
  }, [])

  const ingresar = useCallback(
    async (correo: string, contrasena: string) => {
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
    // Primero el servidor (marca la sesión como cerrada); luego Auth en este navegador.
    await servicioSesion.cerrar().catch(() => {})
    setSesion({
      estado: 'anonimo',
      aviso: { tipo: 'info', texto: MENSAJE_SESION_CERRADA },
    })
    await cerrarSesionLocal()
  }, [])

  useActividadHumana({
    activo: sesion.estado === 'autenticado',
    venceEn: sesion.estado === 'autenticado' ? sesion.cuenta.sesion_vence_en : null,
    // N-167: 7 días para una cuenta solo de familia, una hora para el personal.
    plazoMs:
      sesion.estado === 'autenticado' && sesion.cuenta.inactividad_segundos
        ? sesion.cuenta.inactividad_segundos * 1000
        : undefined,
    enviarActividad: servicioSesion.registrarActividad,
    alVencer: () => {
      void terminarSesion('La sesión venció por inactividad. Inicia sesión nuevamente.')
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
