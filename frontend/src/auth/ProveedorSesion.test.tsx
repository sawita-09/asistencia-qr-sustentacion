import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

// Se captura el aviso «el servidor terminó la sesión» que el proveedor entrega a la API,
// para dispararlo en el instante exacto de la carrera (ver la prueba del 401 en vuelo).
const capturado = vi.hoisted(() => ({ alTerminarSesion: null as null | ((e: unknown) => void) }))
vi.mock('../services/api', async (original) => {
  const real = await original<typeof import('../services/api')>()
  return {
    ...real,
    configurarApi: (cambios: Parameters<typeof real.configurarApi>[0]) => {
      if (cambios.alTerminarSesion) capturado.alTerminarSesion = cambios.alTerminarSesion as never
      real.configurarApi(cambios)
    },
  }
})

// Al cerrar sesión, este celular deja de recibir avisos (N-159).
const avisos = vi.hoisted(() => ({ desactivarEsteDispositivo: vi.fn(async () => {}) }))
vi.mock('../services/avisos', () => avisos)

import { supabase } from '../lib/supabase'
import { ErrorApi } from '../services/api'
import { servicioSesion } from '../services/sesion'
import { ADMIN } from '../features/organizacion/pruebas'
import { MENSAJE_SESION_CERRADA, useSesion } from './contexto'
import { ProveedorSesion } from './ProveedorSesion'

type Oyente = (evento: string) => void

// Con un vencimiento pasado (como el de ADMIN), el reloj de inactividad cerraría la
// sesión apenas monta el proveedor y la prueba dependería de la velocidad del equipo.
function cuentaVigente() {
  return { ...ADMIN, sesion_vence_en: new Date(Date.now() + 60 * 60_000).toISOString() }
}

function Estado() {
  const { sesion, cerrarSesion } = useSesion()
  return (
    <div>
      <p>estado: {sesion.estado}</p>
      {sesion.estado === 'anonimo' && sesion.aviso ? <p>{sesion.aviso.texto}</p> : null}
      <button onClick={() => void cerrarSesion()}>cerrar</button>
    </div>
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ProveedorSesion: cerrar sesión', () => {
  test('el aviso de sesión cerrada se ve aunque Auth anuncie SIGNED_OUT antes de redibujar', async () => {
    let oyente: Oyente = () => {}
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockImplementation(((cb: Oyente) => {
      oyente = cb
      return { data: { subscription: { unsubscribe: () => {} } } }
    }) as never)
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { access_token: 'token-ficticio' } },
      error: null,
    } as never)
    vi.spyOn(servicioSesion, 'yo').mockResolvedValue(cuentaVigente())
    vi.spyOn(servicioSesion, 'cerrar').mockResolvedValue(undefined)
    // Como en una máquina lenta: el evento llega dentro de signOut, antes del siguiente render.
    vi.spyOn(supabase.auth, 'signOut').mockImplementation((async () => {
      oyente('SIGNED_OUT')
      return { error: null }
    }) as never)

    render(
      <ProveedorSesion>
        <Estado />
      </ProveedorSesion>,
    )
    expect(await screen.findByText('estado: autenticado')).toBeInTheDocument()

    await act(async () => {
      screen.getByRole('button', { name: 'cerrar' }).click()
    })

    expect(await screen.findByText('estado: anonimo')).toBeInTheDocument()
    expect(screen.getByText(MENSAJE_SESION_CERRADA)).toBeInTheDocument()
    // Primero los avisos (con la sesión todavía vigente) y luego el cierre en el servidor.
    expect(avisos.desactivarEsteDispositivo).toHaveBeenCalledOnce()
    expect(avisos.desactivarEsteDispositivo.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(servicioSesion.cerrar).mock.invocationCallOrder[0]!,
    )
  })

  test('una petición en vuelo que vuelve con 401 durante el cierre no cambia el aviso', async () => {
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockImplementation((() => ({
      data: { subscription: { unsubscribe: () => {} } },
    })) as never)
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { access_token: 'token-ficticio' } },
      error: null,
    } as never)
    vi.spyOn(servicioSesion, 'yo').mockResolvedValue(cuentaVigente())
    vi.spyOn(servicioSesion, 'cerrar').mockResolvedValue(undefined)
    // Como en la CI: una consulta de Inicio que ya iba en camino vuelve con 401 justo
    // después de que el cierre puso su aviso y antes del siguiente redibujado.
    vi.spyOn(supabase.auth, 'signOut').mockImplementation((async () => {
      capturado.alTerminarSesion?.(
        new ErrorApi({
          tipo: 'http',
          estado: 401,
          codigo: 'sesion_invalida',
          mensaje: 'La sesión se cerró. Inicia sesión nuevamente.',
        }),
      )
      return { error: null }
    }) as never)

    render(
      <ProveedorSesion>
        <Estado />
      </ProveedorSesion>,
    )
    expect(await screen.findByText('estado: autenticado')).toBeInTheDocument()

    await act(async () => {
      screen.getByRole('button', { name: 'cerrar' }).click()
    })

    expect(await screen.findByText('estado: anonimo')).toBeInTheDocument()
    expect(screen.getByText(MENSAJE_SESION_CERRADA)).toBeInTheDocument()
    expect(screen.queryByText('La sesión se cerró. Inicia sesión nuevamente.')).toBeNull()
  })

  test('si la sesión se cierra en otra pestaña, esta vuelve al ingreso', async () => {
    let oyente: Oyente = () => {}
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockImplementation(((cb: Oyente) => {
      oyente = cb
      return { data: { subscription: { unsubscribe: () => {} } } }
    }) as never)
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { access_token: 'token-ficticio' } },
      error: null,
    } as never)
    vi.spyOn(servicioSesion, 'yo').mockResolvedValue(cuentaVigente())

    render(
      <ProveedorSesion>
        <Estado />
      </ProveedorSesion>,
    )
    expect(await screen.findByText('estado: autenticado')).toBeInTheDocument()

    act(() => oyente('SIGNED_OUT'))

    expect(await screen.findByText('estado: anonimo')).toBeInTheDocument()
  })
})

describe('ProveedorSesion: plazo de inactividad (N-143, N-167)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  function iniciarComo(cuenta: ReturnType<typeof cuentaVigente>) {
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockImplementation((() => ({
      data: { subscription: { unsubscribe: () => {} } },
    })) as never)
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { access_token: 'token-ficticio' } },
      error: null,
    } as never)
    vi.spyOn(supabase.auth, 'signOut').mockResolvedValue({ error: null } as never)
    vi.spyOn(servicioSesion, 'yo').mockResolvedValue(cuenta)
    // Solo el reloj y el intervalo de revisión son falsos: las esperas de la prueba siguen reales.
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    render(
      <ProveedorSesion>
        <Estado />
      </ProveedorSesion>,
    )
  }

  test('una cuenta solo de familia sigue conectada pasada la hora y se cierra a los 7 días', async () => {
    const sieteDias = 7 * 24 * 60 * 60_000
    iniciarComo({
      ...cuentaVigente(),
      tipo: 'FAMILIA',
      roles: [],
      sesion_vence_en: new Date(Date.now() + sieteDias).toISOString(),
      inactividad_segundos: 604800,
    })
    expect(await screen.findByText('estado: autenticado')).toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(61 * 60_000)
    })
    expect(screen.getByText('estado: autenticado')).toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(sieteDias)
    })
    expect(await screen.findByText('estado: anonimo')).toBeInTheDocument()
  })

  test('el personal se sigue cerrando a la hora', async () => {
    iniciarComo({ ...cuentaVigente(), inactividad_segundos: 3600 })
    expect(await screen.findByText('estado: autenticado')).toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(61 * 60_000)
    })
    expect(await screen.findByText('estado: anonimo')).toBeInTheDocument()
  })
})
