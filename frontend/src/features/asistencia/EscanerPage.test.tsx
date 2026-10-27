import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { servicioOrganizacion } from '../../services/organizacion'
import { ADMIN, renderizarAutenticado, VERSION_1 } from '../organizacion/pruebas'
import { EscanerPage } from './EscanerPage'
import * as camara from './useCamara'

// La cámara real (zxing) no existe en las pruebas: se observa qué se le pide.
vi.mock('./useCamara', async (importar) => {
  const real = await importar<typeof import('./useCamara')>()
  return { ...real, useCamara: vi.fn(), useCamarasDisponibles: vi.fn(() => []) }
})

const AUXILIAR = { ...ADMIN, roles: ['AUXILIAR' as const] }

beforeEach(() => {
  vi.spyOn(servicioOrganizacion, 'listarVersionesHorario').mockResolvedValue([VERSION_1])
  vi.mocked(camara.useCamarasDisponibles).mockReturnValue([])
  localStorage.clear()
})
afterEach(() => vi.restoreAllMocks())

describe('EscanerPage: horarios y cámara (N-184)', () => {
  test('la franja muestra el horario general del día', async () => {
    renderizarAutenticado(<EscanerPage />, AUXILIAR)
    const franja = await screen.findByRole('region', { name: 'Horario de hoy' })
    expect(franja).toHaveTextContent('Apertura 07:15')
    expect(franja).toHaveTextContent('Entrada 07:30')
    expect(franja).toHaveTextContent('Puntual hasta 07:40')
    expect(franja).toHaveTextContent('Límite del QR 07:45')
    expect(franja).toHaveTextContent('Salida 14:45')
  })

  test('con una sola cámara no hay «Cambiar cámara»; por defecto se pide la trasera', async () => {
    vi.mocked(camara.useCamarasDisponibles).mockReturnValue([{ deviceId: 'a', label: 'Cámara 1' }])
    renderizarAutenticado(<EscanerPage />, AUXILIAR)
    await screen.findByRole('region', { name: 'Horario de hoy' })
    expect(screen.queryByRole('button', { name: /Cambiar cámara/ })).toBeNull()
    expect(screen.queryByLabelText('Dispositivo')).toBeNull()
    expect(vi.mocked(camara.useCamara).mock.lastCall![0]).toMatchObject({
      facingMode: 'environment',
    })
  })

  test('con varias cámaras, «Cambiar cámara» alterna trasera y frontal y lo recuerda', async () => {
    vi.mocked(camara.useCamarasDisponibles).mockReturnValue([
      { deviceId: 'a', label: 'camera2 0, facing back' },
      { deviceId: 'b', label: 'camera2 1, facing front' },
    ])
    const { unmount } = renderizarAutenticado(<EscanerPage />, AUXILIAR)
    const seccion = await screen.findByRole('region', { name: 'Cámara' })
    expect(within(seccion).getByText(/Cámara trasera/)).toBeInTheDocument()
    await userEvent.click(within(seccion).getByRole('button', { name: 'Cambiar cámara' }))
    expect(within(seccion).getByText(/Cámara frontal/)).toBeInTheDocument()
    expect(vi.mocked(camara.useCamara).mock.lastCall![0]).toMatchObject({ facingMode: 'user' })
    unmount()

    renderizarAutenticado(<EscanerPage />, AUXILIAR)
    expect(await screen.findByText(/Cámara frontal/)).toBeInTheDocument()
  })
})
