import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { servicioCorrecciones } from '../../services/correcciones'
import type { CasoRevision } from '../../types/correcciones'
import { renderizarAutenticado } from '../organizacion/pruebas'
import { CasosRevisionPage } from './CasosRevisionPage'

const CASO: CasoRevision = {
  id: 'c-1',
  tipo: 'SUSPENSION_RETROACTIVA',
  estado: 'ABIERTO',
  estudiante: { id: 'e-1', codigo: 'EST-000001', apellidos: 'Quispe', nombres: 'Ana' },
  aula_id: 'a',
  aula: '1.º A',
  desde: '2026-10-20',
  hasta: '2026-10-20',
  referencias: { fechas: ['2026-10-20'] },
  creado_en: '2026-10-20T15:00:00Z',
  creado_por: 'María Gómez',
  resuelto_en: null,
  resuelto_por: null,
  resolucion: null,
}

afterEach(() => vi.restoreAllMocks())

describe('CasosRevisionPage', () => {
  test('muestra los abiertos y cierra uno eligiendo cómo queda, con resolución', async () => {
    const casos = vi.spyOn(servicioCorrecciones, 'casos').mockResolvedValue({
      total: 1,
      abiertos: 1,
      limite: 20,
      desplazamiento: 0,
      filas: [CASO],
    })
    const resolver = vi.spyOn(servicioCorrecciones, 'resolverCaso').mockResolvedValue({
      ...CASO,
      estado: 'DESCARTADO',
    })
    renderizarAutenticado(<CasosRevisionPage />)

    expect(await screen.findByText('Suspensión sobre días con asistencia')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Quispe, Ana' })).toHaveAttribute(
      'href',
      '/estudiantes/e-1',
    )
    expect(casos.mock.calls[0]![0]).toEqual({
      estado: 'ABIERTO',
      tipo: undefined,
      limite: 20,
      desplazamiento: 0,
    })

    await userEvent.click(screen.getByRole('button', { name: 'Cerrar caso' }))
    const dialogo = screen.getByRole('dialog', { name: 'Cerrar el caso' })
    await userEvent.type(within(dialogo).getByLabelText('Resolución'), 'La presencia era correcta.')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Cerrar caso' }))
    expect(within(dialogo).getByText('Elige si quedó resuelto o se descarta.')).toBeInTheDocument()
    expect(resolver).not.toHaveBeenCalled()

    await userEvent.click(within(dialogo).getByRole('radio', { name: /Descartado/ }))
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Cerrar caso' }))
    expect(resolver).toHaveBeenCalledWith(
      expect.any(String),
      'c-1',
      'DESCARTADO',
      'La presencia era correcta.',
    )
    expect(await screen.findByText('Caso descartado.')).toBeInTheDocument()
  })

  test('filtra por estado y muestra la resolución de los atendidos', async () => {
    const casos = vi.spyOn(servicioCorrecciones, 'casos').mockResolvedValue({
      total: 1,
      abiertos: 0,
      limite: 20,
      desplazamiento: 0,
      filas: [
        {
          ...CASO,
          estado: 'RESUELTO',
          resuelto_en: '2026-10-20T16:00:00Z',
          resuelto_por: 'María Gómez',
          resolucion: 'Se regularizó el día.',
        },
      ],
    })
    renderizarAutenticado(<CasosRevisionPage />)
    await userEvent.selectOptions(screen.getByLabelText('Estado'), 'RESUELTO')
    expect(await screen.findByText(/Se regularizó el día/)).toBeInTheDocument()
    expect(casos.mock.lastCall![0].estado).toBe('RESUELTO')
    expect(screen.queryByRole('button', { name: 'Cerrar caso' })).toBeNull()
  })
  test('al cerrar el último caso de la página 2 vuelve a la página con casos (12-12-2026)', async () => {
    const primeros = Array.from({ length: 20 }, (_, i) => ({ ...CASO, id: `c-${i + 10}` }))
    let cerrado = false
    const casos = vi.spyOn(servicioCorrecciones, 'casos').mockImplementation(async (filtros) => {
      const total = cerrado ? 20 : 21
      const filas =
        filtros.desplazamiento === 0 ? primeros : cerrado ? [] : [{ ...CASO, id: 'c-ultimo' }]
      return { total, abiertos: total, limite: 20, desplazamiento: filtros.desplazamiento, filas }
    })
    vi.spyOn(servicioCorrecciones, 'resolverCaso').mockImplementation(async () => {
      cerrado = true
      return { ...CASO, id: 'c-ultimo', estado: 'RESUELTO' }
    })
    renderizarAutenticado(<CasosRevisionPage />)

    await userEvent.click(await screen.findByRole('button', { name: 'Siguiente' }))
    expect(await screen.findByText('Página 2 de 2')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar caso' }))
    const dialogo = screen.getByRole('dialog', { name: 'Cerrar el caso' })
    await userEvent.click(within(dialogo).getByRole('radio', { name: /Resuelto/ }))
    await userEvent.type(within(dialogo).getByLabelText('Resolución'), 'Revisado con el tutor.')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Cerrar caso' }))

    expect(await screen.findByText('Caso resuelto.')).toBeInTheDocument()
    await vi.waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Cerrar caso' })).toHaveLength(20),
    )
    expect(screen.queryByText('No hay casos pendientes de revisión.')).toBeNull()
    expect(casos.mock.lastCall![0].desplazamiento).toBe(0)
  })
  test('si otra persona vació la página, ofrece volver a la primera (12-12-2026)', async () => {
    let vacia = false
    const casos = vi.spyOn(servicioCorrecciones, 'casos').mockImplementation(async (filtros) => {
      const filas =
        filtros.desplazamiento === 0
          ? Array.from({ length: 20 }, (_, i) => ({ ...CASO, id: `c-${i + 10}` }))
          : vacia
            ? []
            : [{ ...CASO, id: 'c-ultimo' }]
      return { total: 21, abiertos: 21, limite: 20, desplazamiento: filtros.desplazamiento, filas }
    })
    renderizarAutenticado(<CasosRevisionPage />)
    vacia = true
    await userEvent.click(await screen.findByRole('button', { name: 'Siguiente' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Ir a la primera página' }))
    expect(screen.queryByText('No hay casos pendientes de revisión.')).toBeNull()
    expect(casos.mock.lastCall![0].desplazamiento).toBe(0)
  })
})
