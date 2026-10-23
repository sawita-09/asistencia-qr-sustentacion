import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const navegador = vi.hoisted(() => ({
  soporteAvisos: vi.fn<() => 'soportado' | 'instalar_en_ios' | 'no_soportado'>(),
  permisoAvisos: vi.fn<() => NotificationPermission>(),
  endpointActual: vi.fn<() => Promise<string | null>>(),
  suscribir: vi.fn(),
  desuscribir: vi.fn<() => Promise<void>>(),
  esBrave: vi.fn<() => Promise<boolean>>(),
}))
vi.mock('../../lib/avisosNavegador', () => navegador)

import { ErrorApi } from '../../services/api'
import { servicioAvisos } from '../../services/avisos'
import type { CuentaActual } from '../../types/acceso'
import { ADMIN, renderizarAutenticado } from '../organizacion/pruebas'
import { AvisosDispositivo } from './AvisosDispositivo'

const FAMILIA: CuentaActual = { ...ADMIN, tipo: 'FAMILIA', roles: [], apoderado: true }
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/1'
const DESTINO = { endpoint: ENDPOINT, p256dh: 'B' + 'x'.repeat(86), auth: 'a'.repeat(22) }

beforeEach(() => {
  navegador.soporteAvisos.mockReturnValue('soportado')
  navegador.permisoAvisos.mockReturnValue('default')
  navegador.endpointActual.mockResolvedValue(null)
  navegador.desuscribir.mockResolvedValue()
  navegador.esBrave.mockResolvedValue(false)
  vi.spyOn(servicioAvisos, 'configuracion').mockResolvedValue({
    disponible: true,
    clave_publica: 'BClave',
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  Object.values(navegador).forEach((f) => f.mockReset())
})

const seccion = () => screen.findByRole('region', { name: 'Avisos en este celular' })

describe('Avisos en este celular (F11e)', () => {
  test('activar pide permiso al navegador y registra el celular', async () => {
    vi.spyOn(servicioAvisos, 'estado')
      .mockResolvedValueOnce({ activa: false, dispositivos: 0 })
      .mockResolvedValueOnce({ activa: true, dispositivos: 1 })
    navegador.suscribir.mockResolvedValue(DESTINO)
    const activar = vi
      .spyOn(servicioAvisos, 'activar')
      .mockResolvedValue({ activa: true, dispositivos: 1 })
    renderizarAutenticado(<AvisosDispositivo />, FAMILIA)

    await userEvent.click(await screen.findByRole('button', { name: 'Activar avisos' }))

    expect(navegador.suscribir).toHaveBeenCalledWith('BClave')
    expect(activar).toHaveBeenCalledWith(expect.any(String), DESTINO)
    expect(await screen.findByText('Este celular recibe avisos')).toBeInTheDocument()
    expect(await seccion()).toHaveTextContent('solo aparece el nombre de pila')
  })

  test('si la persona no da permiso, explica cómo permitirlo y no registra nada', async () => {
    vi.spyOn(servicioAvisos, 'estado').mockResolvedValue({ activa: false, dispositivos: 0 })
    navegador.suscribir.mockResolvedValue(null)
    const activar = vi.spyOn(servicioAvisos, 'activar')
    renderizarAutenticado(<AvisosDispositivo />, FAMILIA)

    navegador.permisoAvisos.mockReturnValue('denied')
    await userEvent.click(await screen.findByRole('button', { name: 'Activar avisos' }))

    expect(await screen.findByText(/Bloqueaste los avisos de este sitio/)).toBeInTheDocument()
    expect(activar).not.toHaveBeenCalled()
  })

  test('desactivar da de baja el celular en el servidor y en el navegador', async () => {
    navegador.endpointActual.mockResolvedValue(ENDPOINT)
    vi.spyOn(servicioAvisos, 'estado')
      .mockResolvedValueOnce({ activa: true, dispositivos: 2 })
      .mockResolvedValueOnce({ activa: false, dispositivos: 1 })
    const desactivar = vi
      .spyOn(servicioAvisos, 'desactivar')
      .mockResolvedValue({ activa: false, dispositivos: 1 })
    renderizarAutenticado(<AvisosDispositivo />, FAMILIA)

    expect(await seccion()).toHaveTextContent('Tienes avisos activos en 2 celulares.')
    await userEvent.click(screen.getByRole('button', { name: 'Desactivar' }))

    expect(desactivar).toHaveBeenCalledWith(expect.any(String), ENDPOINT)
    expect(navegador.desuscribir).toHaveBeenCalled()
    expect(await screen.findByRole('button', { name: 'Activar avisos' })).toBeInTheDocument()
  })

  test('el estado se consulta con el endpoint de este navegador', async () => {
    navegador.endpointActual.mockResolvedValue(ENDPOINT)
    const estado = vi
      .spyOn(servicioAvisos, 'estado')
      .mockResolvedValue({ activa: true, dispositivos: 1 })
    renderizarAutenticado(<AvisosDispositivo />, FAMILIA)
    await screen.findByText('Este celular recibe avisos')
    expect(estado).toHaveBeenCalledWith(ENDPOINT, expect.anything())
  })

  test('en iPhone sin instalar explica cómo agregar la página a la pantalla de inicio (N-162)', async () => {
    navegador.soporteAvisos.mockReturnValue('instalar_en_ios')
    const estado = vi.spyOn(servicioAvisos, 'estado')
    renderizarAutenticado(<AvisosDispositivo />, FAMILIA)
    expect(await seccion()).toHaveTextContent('Agregar a inicio')
    expect(screen.queryByRole('button', { name: 'Activar avisos' })).not.toBeInTheDocument()
    expect(estado).not.toHaveBeenCalled()
  })

  test('sin la clave VAPID en el servidor, los avisos figuran como no disponibles', async () => {
    vi.spyOn(servicioAvisos, 'configuracion').mockResolvedValue({
      disponible: false,
      clave_publica: null,
    })
    renderizarAutenticado(<AvisosDispositivo />, FAMILIA)
    expect(await seccion()).toHaveTextContent('todavía no están disponibles')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  test('un error del servidor al activar se muestra y no deja el celular como activo', async () => {
    vi.spyOn(servicioAvisos, 'estado').mockResolvedValue({ activa: false, dispositivos: 0 })
    navegador.suscribir.mockResolvedValue(DESTINO)
    vi.spyOn(servicioAvisos, 'activar').mockRejectedValue(
      new ErrorApi({
        tipo: 'http',
        estado: 422,
        codigo: 'destino_invalido',
        mensaje: 'Este navegador no entregó una suscripción de avisos válida.',
      }),
    )
    renderizarAutenticado(<AvisosDispositivo />, FAMILIA)
    await userEvent.click(await screen.findByRole('button', { name: 'Activar avisos' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'no entregó una suscripción de avisos válida',
    )
    expect(screen.getByRole('button', { name: 'Activar avisos' })).toBeInTheDocument()
  })

  test('en Brave, si el navegador no logra suscribirse, explica cómo activarlo o usar Chrome', async () => {
    vi.spyOn(servicioAvisos, 'estado').mockResolvedValue({ activa: false, dispositivos: 0 })
    navegador.suscribir.mockRejectedValue(
      new DOMException('Registration failed - push service error', 'AbortError'),
    )
    navegador.esBrave.mockResolvedValue(true)
    const activar = vi.spyOn(servicioAvisos, 'activar')
    renderizarAutenticado(<AvisosDispositivo />, FAMILIA)
    await userEvent.click(await screen.findByRole('button', { name: 'Activar avisos' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Usar los servicios de Google para la mensajería push',
    )
    expect(activar).not.toHaveBeenCalled()
  })

  test('en otro navegador, el mismo fallo da el mensaje general', async () => {
    vi.spyOn(servicioAvisos, 'estado').mockResolvedValue({ activa: false, dispositivos: 0 })
    navegador.suscribir.mockRejectedValue(new DOMException('fallo', 'AbortError'))
    renderizarAutenticado(<AvisosDispositivo />, FAMILIA)
    await userEvent.click(await screen.findByRole('button', { name: 'Activar avisos' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudo cambiar los avisos de este celular',
    )
  })
})
