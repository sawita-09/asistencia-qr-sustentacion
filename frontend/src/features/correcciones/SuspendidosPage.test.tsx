import { screen, within } from '@testing-library/react'
import { fireEvent } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { servicioCorrecciones } from '../../services/correcciones'
import { hoyIso } from '../organizacion/formato'
import { renderizarAutenticado } from '../organizacion/pruebas'
import { SuspendidosPage } from './SuspendidosPage'

const hoy = hoyIso()

const FILA = {
  id: 'sus-1',
  estudiante_id: 'e-1',
  desde: hoy,
  hasta: hoy,
  hasta_efectivo: hoy,
  referencia: 'Resolución 12',
  motivo: 'Falta grave',
  creada_en: '2026-10-20T13:00:00Z',
  creada_por: 'Luis Benites',
  levantada_desde: null,
  levantada_en: null,
  motivo_levantamiento: null,
  excepciones: [],
  estudiante: {
    id: 'e-1',
    codigo: 'EST-000001',
    apellidos: 'Quispe',
    nombres: 'Ana',
    aula: '1.º A',
  },
}

beforeEach(() => {
  vi.spyOn(servicioCorrecciones, 'suspensionesVigentes').mockResolvedValue({
    fecha: hoy,
    total: 1,
    filas: [FILA],
  })
})
afterEach(() => vi.restoreAllMocks())

describe('SuspendidosPage (N-180)', () => {
  test('lista a los suspendidos del día, cada uno lleva a su ficha, y se puede ver otra fecha', async () => {
    renderizarAutenticado(<SuspendidosPage />)
    const fila = await screen.findByRole('row', { name: /Quispe, Ana/ })
    expect(within(fila).getByRole('link', { name: 'Quispe, Ana' })).toHaveAttribute(
      'href',
      '/estudiantes/e-1',
    )
    expect(fila).toHaveTextContent('1.º A')
    expect(fila).toHaveTextContent('Resolución 12')
    expect(servicioCorrecciones.suspensionesVigentes).toHaveBeenCalledWith(hoy, expect.anything())

    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2026-10-05' } })
    expect(servicioCorrecciones.suspensionesVigentes).toHaveBeenLastCalledWith(
      '2026-10-05',
      expect.anything(),
    )
  })

  test('filtra por aula entre las aulas de la lista (W15)', async () => {
    vi.mocked(servicioCorrecciones.suspensionesVigentes).mockResolvedValue({
      fecha: hoy,
      total: 2,
      filas: [
        { ...FILA, id: 'sus-1' },
        {
          ...FILA,
          id: 'sus-2',
          estudiante_id: 'e-2',
          estudiante: {
            id: 'e-2',
            codigo: 'EST-000002',
            apellidos: 'Rojas',
            nombres: 'Juan',
            aula: '2.º B',
          },
        },
      ],
    })
    renderizarAutenticado(<SuspendidosPage />)
    expect(await screen.findByRole('row', { name: /Rojas, Juan/ })).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Aula'), { target: { value: '1.º A' } })

    expect(screen.getByRole('row', { name: /Quispe, Ana/ })).toBeInTheDocument()
    expect(screen.queryByRole('row', { name: /Rojas, Juan/ })).toBeNull()
  })
})
