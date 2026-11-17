import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'

import { ErrorApi } from '../../services/api'
import { servicioMensual } from '../../services/mensual'
import { renderizarAutenticado } from '../organizacion/pruebas'
import { AvisosPage } from './AvisosPage'
import { alMarcarAvisos } from './leidos'

afterEach(() => vi.restoreAllMocks())

const NUEVO = {
  id: 'a-1',
  tipo: 'CIERRE_MENSUAL',
  titulo: 'Se cerró 1.º A · 09/2026 (versión 1)',
  referencia: {},
  creado_en: '2026-10-01T15:00:00Z',
  leido_en: null,
}
const VIEJO = {
  id: 'a-0',
  tipo: 'CIERRE_MENSUAL',
  titulo: 'Se cerró 1.º A · 08/2026 (versión 1)',
  referencia: {},
  creado_en: '2026-09-01T15:00:00Z',
  leido_en: '2026-09-02T12:00:00Z',
}

test('al entrar, los avisos sin leer quedan leídos de una vez y siguen marcados como nuevos (N-222)', async () => {
  const avisos = vi
    .spyOn(servicioMensual, 'avisos')
    .mockResolvedValue({ no_leidos: 1, avisos: [NUEVO, VIEJO] })
  const marcar = vi
    .spyOn(servicioMensual, 'marcarLeidos')
    .mockResolvedValue({ marcados: 1, no_leidos: 0 })
  const campana = vi.fn()
  const dejarDeEscuchar = alMarcarAvisos(campana)
  renderizarAutenticado(<AvisosPage />)

  const nuevo = (await screen.findByText(NUEVO.titulo)).closest('li')!
  await waitFor(() => expect(marcar).toHaveBeenCalledWith(['a-1']))
  // Solo se marca lo que estaba sin leer, y una sola vez.
  expect(marcar).toHaveBeenCalledTimes(1)
  // La campana se entera para bajar su número.
  await waitFor(() => expect(campana).toHaveBeenCalledTimes(1))
  // Sigue distinguido en esta vista; el que ya estaba leído, no.
  expect(within(nuevo).getByText('Nuevo')).toBeInTheDocument()
  expect(
    within(screen.getByText(VIEJO.titulo).closest('li')!).getByText('Leído'),
  ).toBeInTheDocument()
  // Ya no hay que marcar uno por uno, y la lista no se vuelve a pedir sola.
  expect(screen.queryByRole('button', { name: 'Marcar como leído' })).toBeNull()
  expect(avisos).toHaveBeenCalledTimes(1)

  await userEvent.click(screen.getByLabelText('Solo los no leídos'))
  expect(avisos).toHaveBeenLastCalledWith(true, expect.anything())
  dejarDeEscuchar()
})

test('sin avisos nuevos no se llama al servidor para marcar', async () => {
  vi.spyOn(servicioMensual, 'avisos').mockResolvedValue({ no_leidos: 0, avisos: [VIEJO] })
  const marcar = vi.spyOn(servicioMensual, 'marcarLeidos')
  renderizarAutenticado(<AvisosPage />)

  expect(await screen.findByText(VIEJO.titulo)).toBeInTheDocument()
  expect(marcar).not.toHaveBeenCalled()
})

test('si no se pudieron marcar, lo dice y los avisos siguen a la vista', async () => {
  vi.spyOn(servicioMensual, 'avisos').mockResolvedValue({ no_leidos: 1, avisos: [NUEVO] })
  vi.spyOn(servicioMensual, 'marcarLeidos').mockRejectedValue(
    new ErrorApi({
      tipo: 'red',
      codigo: 'sin_conexion',
      mensaje: 'No hay conexión con el servidor.',
    }),
  )
  renderizarAutenticado(<AvisosPage />)

  expect(await screen.findByText('No hay conexión con el servidor.')).toBeInTheDocument()
  expect(screen.getByText(NUEVO.titulo)).toBeInTheDocument()
})
