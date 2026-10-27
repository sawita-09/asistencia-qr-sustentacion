import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { servicioCorrecciones } from '../../services/correcciones'
import { servicioOrganizacion } from '../../services/organizacion'
import { ANIO_2026, AULA_1A, renderizarAutenticado } from '../organizacion/pruebas'
import { ListaJustificacionesPage } from './ListaJustificacionesPage'

beforeEach(() => {
  vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
  vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
  vi.spyOn(servicioCorrecciones, 'justificacionesRecientes').mockResolvedValue({
    total: 1,
    limite: 20,
    desplazamiento: 0,
    filas: [
      {
        id: 'j-1',
        estudiante_id: 'e-1',
        alcance: 'AMBAS',
        referencia: 'Certificado 12',
        estado: 'ANULADA',
        creada_en: '2026-10-21T14:00:00Z',
        creada_por: 'Luis Benites',
        anulada_en: '2026-10-22T14:00:00Z',
        motivo_anulacion: 'Duplicada',
        fechas: ['2026-10-20', '2026-10-21'],
        estudiante: {
          id: 'e-1',
          codigo: 'EST-000001',
          apellidos: 'Quispe',
          nombres: 'Ana',
          aula: '1.º A',
        },
      },
    ],
  })
})
afterEach(() => vi.restoreAllMocks())

describe('ListaJustificacionesPage (N-180)', () => {
  test('lista con filtros por estado, fechas y aula; cada fila lleva a la ficha', async () => {
    renderizarAutenticado(<ListaJustificacionesPage />)
    const fila = await screen.findByRole('row', { name: /Quispe, Ana/ })
    expect(within(fila).getByRole('link', { name: 'Quispe, Ana' })).toHaveAttribute(
      'href',
      '/estudiantes/e-1',
    )
    expect(fila).toHaveTextContent('Falta y tardanza')
    expect(fila).toHaveTextContent('Anulada')
    expect(servicioCorrecciones.justificacionesRecientes).toHaveBeenCalledWith(
      expect.objectContaining({ estado: 'ACTIVA', limite: 20, desplazamiento: 0 }),
      expect.anything(),
    )

    await userEvent.selectOptions(screen.getByLabelText('Estado'), 'TODAS')
    await userEvent.selectOptions(await screen.findByLabelText('Aula'), AULA_1A.id)
    expect(servicioCorrecciones.justificacionesRecientes).toHaveBeenLastCalledWith(
      expect.objectContaining({ estado: 'TODAS', aula_id: AULA_1A.id, desplazamiento: 0 }),
      expect.anything(),
    )
  })
})
