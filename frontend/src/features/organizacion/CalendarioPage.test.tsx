import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { servicioOrganizacion } from '../../services/organizacion'
import type { ExcepcionCalendario } from '../../types/organizacion'
import { describirObjetivo } from './alcance'
import { CalendarioPage } from './CalendarioPage'
import { ANIO_2026, AULA_1A, renderizarAutenticado } from './pruebas'

const FERIADO: ExcepcionCalendario = {
  id: 'exc-1',
  anio_id: ANIO_2026.id,
  fecha: '2026-04-06',
  alcance: 'INSTITUCION',
  grado: null,
  aula_id: null,
  aula: null,
  tipo: 'NO_LECTIVO',
  hora_interrupcion: null,
  motivo: 'Feriado local',
  creada_en: '2026-10-19T20:00:00Z',
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('describirObjetivo', () => {
  test('describe el alcance en palabras', () => {
    expect(describirObjetivo({ alcance: 'INSTITUCION', grado: null, aula: null })).toBe(
      'Toda la institución',
    )
    expect(describirObjetivo({ alcance: 'GRADO', grado: 1, aula: null })).toBe('1.º grado')
    expect(describirObjetivo({ alcance: 'AULA', grado: null, aula: '1.º A' })).toBe('Aula 1.º A')
  })
})

describe('CalendarioPage', () => {
  test('lista las excepciones del año y permite consultar un día', async () => {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
    vi.spyOn(servicioOrganizacion, 'listarCalendario').mockResolvedValue([FERIADO])
    const consultar = vi.spyOn(servicioOrganizacion, 'consultarDia').mockResolvedValue({
      aula_id: AULA_1A.id,
      fecha: '2026-04-06',
      lectivo: false,
      origen: 'EXCEPCION_INSTITUCION',
      tipo: 'NO_LECTIVO',
      excepcion_id: FERIADO.id,
      hora_interrupcion: null,
    })
    renderizarAutenticado(<CalendarioPage />)

    expect(await screen.findByText('Feriado local')).toBeInTheDocument()
    expect(screen.getByText('Toda la institución')).toBeInTheDocument()

    await screen.findByRole('option', { name: '1.º A' })
    await userEvent.clear(screen.getByLabelText('Fecha'))
    await userEvent.type(screen.getByLabelText('Fecha'), '2026-04-06')
    await userEvent.click(screen.getByRole('button', { name: 'Consultar' }))

    expect(await screen.findByText(/día no lectivo/)).toHaveTextContent('excepción institucional')
    expect(consultar.mock.calls[0]!.slice(0, 2)).toEqual(['aula-1a', '2026-04-06'])
  })

  test('registra una interrupción con hora, alcance de grado y motivo', async () => {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
    vi.spyOn(servicioOrganizacion, 'listarCalendario').mockResolvedValue([])
    const crear = vi
      .spyOn(servicioOrganizacion, 'crearExcepcionCalendario')
      .mockResolvedValue({ ...FERIADO, tipo: 'INTERRUPCION', hora_interrupcion: '10:30:00' })
    renderizarAutenticado(<CalendarioPage />)

    await screen.findByText(/Sin excepciones/)
    await userEvent.click(screen.getByRole('button', { name: 'Nueva excepción' }))
    const dialogo = screen.getByRole('dialog')
    await userEvent.clear(within(dialogo).getByLabelText('Fecha'))
    await userEvent.type(within(dialogo).getByLabelText('Fecha'), '2026-04-07')
    await userEvent.selectOptions(within(dialogo).getByLabelText('Tipo'), 'INTERRUPCION')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar' }))
    expect(within(dialogo).getByText('Indica la hora de la interrupción.')).toBeInTheDocument()

    await userEvent.type(within(dialogo).getByLabelText('Hora de la interrupción'), '10:30')
    await userEvent.selectOptions(within(dialogo).getByLabelText('Alcance'), 'GRADO')
    await userEvent.selectOptions(within(dialogo).getByLabelText('Grado'), '2')
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Corte de agua')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar' }))

    expect(await screen.findByText(/Excepción del .* registrada\./)).toBeInTheDocument()
    expect(crear.mock.calls[0]![1]).toEqual({
      anio_id: 'anio-2026',
      fecha: '2026-04-07',
      alcance: 'GRADO',
      grado: 2,
      aula_id: null,
      tipo: 'INTERRUPCION',
      hora_interrupcion: '10:30',
      motivo: 'Corte de agua',
    })
  })
})
