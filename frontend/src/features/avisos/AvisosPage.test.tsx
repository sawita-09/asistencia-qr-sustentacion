import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'

import { servicioMensual } from '../../services/mensual'
import { renderizarAutenticado } from '../organizacion/pruebas'
import { AvisosPage } from './AvisosPage'

afterEach(() => vi.restoreAllMocks())

test('lista los avisos y marca uno como leído', async () => {
  const avisos = vi.spyOn(servicioMensual, 'avisos').mockResolvedValue({
    no_leidos: 1,
    avisos: [
      {
        id: 'a-1',
        tipo: 'CIERRE_MENSUAL',
        titulo: 'Se cerró 1.º A · 09/2026 (versión 1)',
        referencia: {},
        creado_en: '2026-10-01T15:00:00Z',
        leido_en: null,
      },
    ],
  })
  const marcar = vi.spyOn(servicioMensual, 'marcarLeido').mockResolvedValue({ no_leidos: 0 })
  renderizarAutenticado(<AvisosPage />)

  expect(await screen.findByText('Se cerró 1.º A · 09/2026 (versión 1)')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Marcar como leído' }))
  expect(marcar).toHaveBeenCalledWith('a-1')
  await userEvent.click(screen.getByLabelText('Solo los no leídos'))
  expect(avisos).toHaveBeenLastCalledWith(true, expect.anything())
})
