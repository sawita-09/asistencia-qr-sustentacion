/**
 * Arranque sin red (F12b-2, N-199 a N-201, ADR-16): la última cuenta conocida abre el modo «Sin
 * conexión» sin consultar a Supabase; al volver la red el servidor confirma la sesión. Y el
 * cierre de sesión sin red no se pierde (RF-ACC-06).
 */
import { AuthRetryableFetchError } from '@supabase/supabase-js'
import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

const avisos = vi.hoisted(() => ({ desactivarEsteDispositivo: vi.fn(async () => {}) }))
vi.mock('../services/avisos', () => avisos)

import { ADMIN } from '../features/organizacion/pruebas'
import { supabase } from '../lib/supabase'
import { ErrorApi } from '../services/api'
import { servicioSesion } from '../services/sesion'
import { CLAVE_ACTIVIDAD_COMPARTIDA } from './actividad'
import { MENSAJE_SESION_CERRADA, useSesion } from './contexto'
import {
  cuentaConocida,
  hayCierrePendiente,
  marcarCierrePendiente,
  recordarCuenta,
} from './cuentaConocida'
import { ProveedorSesion } from './ProveedorSesion'

type Oyente = (evento: string) => void

const MINUTO = 60_000

const errorDeRed = () =>
  new ErrorApi({
    tipo: 'red',
    codigo: 'sin_conexion',
    mensaje: 'No hay conexión con el servidor. Revisa la red e intenta nuevamente.',
  })
const errorDePlazo = () =>
  new ErrorApi({
    tipo: 'plazo',
    codigo: 'plazo_vencido',
    mensaje: 'El servidor tardó demasiado en responder.',
  })
const sesionRechazada = () =>
  new ErrorApi({
    tipo: 'http',
    estado: 401,
    codigo: 'sesion_invalida',
    mensaje: 'La sesión se cerró. Inicia sesión nuevamente.',
  })

function auxiliar(venceEnMs = Date.now() + 30 * MINUTO) {
  return {
    ...ADMIN,
    id: 'aux-1',
    nombres: 'Rosa',
    apellidos: 'Díaz',
    correo: null,
    roles: ['AUXILIAR' as const],
    sesion_vence_en: new Date(venceEnMs).toISOString(),
    inactividad_segundos: 3600,
  }
}

let oyente: Oyente = () => {}

/** Auth falso: con token guardado, o sin él porque no pudo renovarlo sin red. */
function prepararAuth({ token = true, sinRedParaRenovar = false } = {}) {
  vi.spyOn(supabase.auth, 'onAuthStateChange').mockImplementation(((cb: Oyente) => {
    oyente = cb
    return { data: { subscription: { unsubscribe: () => {} } } }
  }) as never)
  vi.spyOn(supabase.auth, 'getSession').mockResolvedValue(
    (token
      ? { data: { session: { access_token: 'token-ficticio' } }, error: null }
      : {
          data: { session: null },
          error: sinRedParaRenovar ? new AuthRetryableFetchError('Failed to fetch', 0) : null,
        }) as never,
  )
  return vi.spyOn(supabase.auth, 'signOut').mockResolvedValue({ error: null } as never)
}

function Estado() {
  const { sesion, cerrarSesion } = useSesion()
  return (
    <div>
      <p>estado: {sesion.estado}</p>
      {'cuenta' in sesion ? <p>cuenta: {sesion.cuenta.nombres}</p> : null}
      {sesion.estado === 'anonimo' && sesion.aviso ? <p>{sesion.aviso.texto}</p> : null}
      <button onClick={() => void cerrarSesion()}>cerrar</button>
    </div>
  )
}

function montar() {
  return render(
    <ProveedorSesion>
      <Estado />
    </ProveedorSesion>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  localStorage.clear()
})

describe('arranque sin red (N-199)', () => {
  test('con la última cuenta conocida vigente entra en modo sin conexión', async () => {
    recordarCuenta(auxiliar())
    prepararAuth()
    vi.spyOn(servicioSesion, 'yo').mockRejectedValue(errorDeRed())
    montar()
    expect(await screen.findByText('estado: sin_conexion')).toBeInTheDocument()
    expect(screen.getByText('cuenta: Rosa')).toBeInTheDocument()
  })

  test('también si el servidor no responde a tiempo', async () => {
    recordarCuenta(auxiliar())
    prepararAuth()
    vi.spyOn(servicioSesion, 'yo').mockRejectedValue(errorDePlazo())
    montar()
    expect(await screen.findByText('estado: sin_conexion')).toBeInTheDocument()
  })

  test('sin red y con el token de Supabase vencido no depende de Supabase', async () => {
    recordarCuenta(auxiliar())
    prepararAuth({ token: false, sinRedParaRenovar: true })
    const yo = vi.spyOn(servicioSesion, 'yo')
    montar()
    expect(await screen.findByText('estado: sin_conexion')).toBeInTheDocument()
    expect(yo).not.toHaveBeenCalled()
  })

  test('sin cuenta conocida, sin red se ve el error de siempre', async () => {
    prepararAuth()
    vi.spyOn(servicioSesion, 'yo').mockRejectedValue(errorDeRed())
    montar()
    expect(await screen.findByText('estado: error')).toBeInTheDocument()
  })

  test('sin sesión de Supabase (y sin problema de red) va al ingreso aunque haya cuenta', async () => {
    recordarCuenta(auxiliar())
    prepararAuth({ token: false })
    montar()
    expect(await screen.findByText('estado: anonimo')).toBeInTheDocument()
  })

  test('un rechazo del servidor no abre el modo sin conexión y olvida la cuenta', async () => {
    recordarCuenta(auxiliar())
    prepararAuth()
    vi.spyOn(servicioSesion, 'yo').mockRejectedValue(sesionRechazada())
    montar()
    expect(await screen.findByText('estado: anonimo')).toBeInTheDocument()
    expect(cuentaConocida()).toBeNull()
  })
})

describe('límite: una hora sin actividad en el equipo (N-200)', () => {
  test('con actividad reciente abre aunque el servidor ya diera la sesión por vencida', async () => {
    recordarCuenta(auxiliar(Date.now() - 2 * 60 * MINUTO))
    localStorage.setItem(CLAVE_ACTIVIDAD_COMPARTIDA, String(Date.now() - 10 * MINUTO))
    prepararAuth({ token: false, sinRedParaRenovar: true })
    montar()
    expect(await screen.findByText('estado: sin_conexion')).toBeInTheDocument()
  })

  test('pasada la hora sin actividad pide ingresar y olvida la cuenta', async () => {
    recordarCuenta(auxiliar(Date.now() - 2 * 60 * MINUTO))
    localStorage.setItem(CLAVE_ACTIVIDAD_COMPARTIDA, String(Date.now() - 61 * MINUTO))
    prepararAuth({ token: false, sinRedParaRenovar: true })
    montar()
    expect(await screen.findByText('estado: anonimo')).toBeInTheDocument()
    expect(
      screen.getByText('La sesión venció por inactividad. Inicia sesión nuevamente.'),
    ).toBeInTheDocument()
    expect(cuentaConocida()).toBeNull()
  })

  test('dentro del modo sin conexión, pasada la hora sin actividad, se cierra', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    recordarCuenta(auxiliar())
    prepararAuth()
    vi.spyOn(servicioSesion, 'yo').mockRejectedValue(errorDeRed())
    montar()
    expect(await screen.findByText('estado: sin_conexion')).toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(61 * MINUTO)
    })
    expect(await screen.findByText('estado: anonimo')).toBeInTheDocument()
  })
})

describe('cuenta conocida al confirmar la sesión', () => {
  test('el servidor confirma al auxiliar y el equipo lo recuerda', async () => {
    prepararAuth()
    vi.spyOn(servicioSesion, 'yo').mockResolvedValue(auxiliar())
    montar()
    expect(await screen.findByText('estado: autenticado')).toBeInTheDocument()
    expect(cuentaConocida()?.id).toBe('aux-1')
  })

  test('si Auth cierra la sesión, el equipo la olvida', async () => {
    prepararAuth()
    vi.spyOn(servicioSesion, 'yo').mockResolvedValue(auxiliar())
    montar()
    expect(await screen.findByText('estado: autenticado')).toBeInTheDocument()
    act(() => oyente('SIGNED_OUT'))
    expect(await screen.findByText('estado: anonimo')).toBeInTheDocument()
    expect(cuentaConocida()).toBeNull()
  })
})

describe('al volver la red (N-201)', () => {
  test('si la sesión sigue vigente, todo vuelve a la normalidad', async () => {
    recordarCuenta(auxiliar())
    prepararAuth()
    vi.spyOn(servicioSesion, 'yo')
      .mockRejectedValueOnce(errorDeRed())
      .mockResolvedValueOnce(auxiliar())
    montar()
    expect(await screen.findByText('estado: sin_conexion')).toBeInTheDocument()
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    expect(await screen.findByText('estado: autenticado')).toBeInTheDocument()
  })

  test('si el servidor la rechaza, pide ingresar y la cola se conserva', async () => {
    recordarCuenta(auxiliar())
    localStorage.setItem('escaner.cola.aux-1', '[{"id":"op-1"}]')
    prepararAuth()
    vi.spyOn(servicioSesion, 'yo')
      .mockRejectedValueOnce(errorDeRed())
      .mockRejectedValueOnce(sesionRechazada())
    montar()
    expect(await screen.findByText('estado: sin_conexion')).toBeInTheDocument()
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    expect(await screen.findByText('estado: anonimo')).toBeInTheDocument()
    expect(screen.getByText('La sesión se cerró. Inicia sesión nuevamente.')).toBeInTheDocument()
    expect(localStorage.getItem('escaner.cola.aux-1')).toBe('[{"id":"op-1"}]')
  })

  test('sin el aviso del navegador, lo intenta cada 30 s', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    recordarCuenta(auxiliar())
    prepararAuth()
    const yo = vi
      .spyOn(servicioSesion, 'yo')
      .mockRejectedValueOnce(errorDeRed())
      .mockResolvedValueOnce(auxiliar())
    montar()
    expect(await screen.findByText('estado: sin_conexion')).toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(29_000)
    })
    expect(yo).toHaveBeenCalledOnce()
    act(() => {
      vi.advanceTimersByTime(1_000)
    })
    expect(await screen.findByText('estado: autenticado')).toBeInTheDocument()
  })

  test('sigue sin red: se queda en modo sin conexión', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    recordarCuenta(auxiliar())
    prepararAuth()
    const yo = vi.spyOn(servicioSesion, 'yo').mockRejectedValue(errorDeRed())
    montar()
    expect(await screen.findByText('estado: sin_conexion')).toBeInTheDocument()
    await act(async () => {
      vi.advanceTimersByTime(30_000)
    })
    expect(yo).toHaveBeenCalledTimes(2)
    expect(screen.getByText('estado: sin_conexion')).toBeInTheDocument()
  })
})

describe('cerrar sesión sin red (RF-ACC-06)', () => {
  test('cierra en el equipo y deja el cierre pendiente para el servidor', async () => {
    recordarCuenta(auxiliar())
    prepararAuth()
    vi.spyOn(servicioSesion, 'yo').mockRejectedValue(errorDeRed())
    vi.spyOn(servicioSesion, 'cerrar').mockRejectedValue(errorDeRed())
    montar()
    expect(await screen.findByText('estado: sin_conexion')).toBeInTheDocument()
    await act(async () => {
      screen.getByRole('button', { name: 'cerrar' }).click()
    })
    expect(await screen.findByText('estado: anonimo')).toBeInTheDocument()
    expect(screen.getByText(MENSAJE_SESION_CERRADA)).toBeInTheDocument()
    expect(hayCierrePendiente()).toBe(true)
    expect(cuentaConocida()).toBeNull()
  })

  test('con red no deja nada pendiente', async () => {
    prepararAuth()
    vi.spyOn(servicioSesion, 'yo').mockResolvedValue(auxiliar())
    vi.spyOn(servicioSesion, 'cerrar').mockResolvedValue(undefined)
    montar()
    expect(await screen.findByText('estado: autenticado')).toBeInTheDocument()
    await act(async () => {
      screen.getByRole('button', { name: 'cerrar' }).click()
    })
    expect(await screen.findByText('estado: anonimo')).toBeInTheDocument()
    expect(hayCierrePendiente()).toBe(false)
  })

  test('al arrancar con red completa el cierre antes de abrir ninguna sesión', async () => {
    marcarCierrePendiente()
    const signOut = prepararAuth()
    const yo = vi.spyOn(servicioSesion, 'yo').mockResolvedValue(auxiliar())
    const cerrar = vi.spyOn(servicioSesion, 'cerrar').mockResolvedValue(undefined)
    montar()
    expect(await screen.findByText('estado: anonimo')).toBeInTheDocument()
    expect(cerrar).toHaveBeenCalledOnce()
    expect(signOut).toHaveBeenCalled()
    expect(yo).not.toHaveBeenCalled()
    expect(hayCierrePendiente()).toBe(false)
  })

  test('si la sesión ya no existía en el servidor, el cierre también se da por hecho', async () => {
    marcarCierrePendiente()
    prepararAuth()
    vi.spyOn(servicioSesion, 'cerrar').mockRejectedValue(sesionRechazada())
    montar()
    expect(await screen.findByText('estado: anonimo')).toBeInTheDocument()
    expect(hayCierrePendiente()).toBe(false)
  })

  test('al arrancar todavía sin red, no abre nada y el cierre sigue pendiente', async () => {
    marcarCierrePendiente()
    recordarCuenta(auxiliar())
    prepararAuth()
    const yo = vi.spyOn(servicioSesion, 'yo')
    vi.spyOn(servicioSesion, 'cerrar').mockRejectedValue(errorDeRed())
    montar()
    expect(await screen.findByText('estado: anonimo')).toBeInTheDocument()
    expect(yo).not.toHaveBeenCalled()
    expect(hayCierrePendiente()).toBe(true)
  })

  test('ingresar con un cierre pendiente cierra antes la sesión anterior', async () => {
    marcarCierrePendiente()
    prepararAuth({ token: false })
    const cerrar = vi.spyOn(servicioSesion, 'cerrar').mockRejectedValue(errorDeRed())
    function Ingreso() {
      const { sesion, ingresar } = useSesion()
      return (
        <div>
          <p>estado: {sesion.estado}</p>
          <button onClick={() => void ingresar('rosa@prueba.pe', 'clave-ficticia')}>
            ingresar
          </button>
        </div>
      )
    }
    render(
      <ProveedorSesion>
        <Ingreso />
      </ProveedorSesion>,
    )
    expect(await screen.findByText('estado: anonimo')).toBeInTheDocument()
    cerrar.mockReset().mockResolvedValue(undefined)
    const iniciarAuth = vi
      .spyOn(supabase.auth, 'signInWithPassword')
      .mockResolvedValue({ data: { session: { access_token: 'nuevo' } }, error: null } as never)
    vi.spyOn(servicioSesion, 'iniciar').mockResolvedValue(auxiliar())
    await act(async () => {
      screen.getByRole('button', { name: 'ingresar' }).click()
    })
    expect(await screen.findByText('estado: autenticado')).toBeInTheDocument()
    expect(cerrar).toHaveBeenCalledOnce()
    expect(cerrar.mock.invocationCallOrder[0]).toBeLessThan(
      iniciarAuth.mock.invocationCallOrder[0]!,
    )
    expect(hayCierrePendiente()).toBe(false)
  })
})
