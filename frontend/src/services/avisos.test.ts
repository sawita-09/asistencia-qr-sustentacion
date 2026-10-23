import { afterEach, describe, expect, test, vi } from 'vitest'

const navegador = vi.hoisted(() => ({
  endpointActual: vi.fn<() => Promise<string | null>>(),
  desuscribir: vi.fn<() => Promise<void>>(),
}))
vi.mock('../lib/avisosNavegador', () => navegador)

import { ErrorApi } from './api'
import { desactivarEsteDispositivo, servicioAvisos } from './avisos'

const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/1'

afterEach(() => {
  vi.restoreAllMocks()
  navegador.endpointActual.mockReset()
  navegador.desuscribir.mockReset()
})

describe('al cerrar sesión, este celular deja de recibir avisos (N-159)', () => {
  test('sin suscripción en el navegador no llama a la API', async () => {
    navegador.endpointActual.mockResolvedValue(null)
    const desactivar = vi.spyOn(servicioAvisos, 'desactivar')
    await desactivarEsteDispositivo()
    expect(desactivar).not.toHaveBeenCalled()
  })

  test('desactiva en el servidor y quita la suscripción del navegador', async () => {
    navegador.endpointActual.mockResolvedValue(ENDPOINT)
    navegador.desuscribir.mockResolvedValue()
    const desactivar = vi
      .spyOn(servicioAvisos, 'desactivar')
      .mockResolvedValue({ activa: false, dispositivos: 0 })
    await desactivarEsteDispositivo()
    expect(desactivar).toHaveBeenCalledWith(expect.any(String), ENDPOINT)
    expect(navegador.desuscribir).toHaveBeenCalled()
  })

  test('si la red falla, igual quita la suscripción del navegador', async () => {
    navegador.endpointActual.mockResolvedValue(ENDPOINT)
    navegador.desuscribir.mockResolvedValue()
    vi.spyOn(servicioAvisos, 'desactivar').mockRejectedValue(
      new ErrorApi({ tipo: 'red', codigo: 'red', mensaje: 'Sin conexión' }),
    )
    await desactivarEsteDispositivo()
    expect(navegador.desuscribir).toHaveBeenCalled()
  })

  test('una cuenta que no es apoderado no toca la suscripción de otra persona del equipo', async () => {
    navegador.endpointActual.mockResolvedValue(ENDPOINT)
    vi.spyOn(servicioAvisos, 'desactivar').mockRejectedValue(
      new ErrorApi({
        tipo: 'http',
        estado: 403,
        codigo: 'no_apoderado',
        mensaje: 'Los avisos son para los apoderados.',
      }),
    )
    await desactivarEsteDispositivo()
    expect(navegador.desuscribir).not.toHaveBeenCalled()
  })

  test('nunca bloquea el cierre de sesión', async () => {
    navegador.endpointActual.mockResolvedValue(ENDPOINT)
    vi.spyOn(servicioAvisos, 'desactivar').mockReturnValue(new Promise(() => {}))
    const inicio = Date.now()
    await desactivarEsteDispositivo(50)
    expect(Date.now() - inicio).toBeLessThan(1000)
  })
})
