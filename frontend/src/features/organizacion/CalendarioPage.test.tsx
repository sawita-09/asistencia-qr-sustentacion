import { screen, waitFor, within } from '@testing-library/react'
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

    // El 6 de abril ya pasó: por defecto solo se ven las próximas.
    await userEvent.click(await screen.findByRole('radio', { name: 'Todas' }))
    expect(await screen.findByText('Feriado local')).toBeInTheDocument()
    expect(screen.getByText('Toda la institución')).toBeInTheDocument()

    await screen.findAllByRole('option', { name: '1.º A' })
    // «¿Hay clases ese día?» responde sola al cambiar la fecha (07-12-2026), sin «Consultar».
    const consulta = screen.getByRole('region', { name: '¿Hay clases ese día?' })
    await userEvent.clear(within(consulta).getByLabelText('Fecha'))
    await userEvent.type(within(consulta).getByLabelText('Fecha'), '2026-04-06')

    const respuesta = await within(consulta).findByRole('status')
    await waitFor(() => expect(respuesta).toHaveTextContent('NO hay clases.'))
    expect(respuesta).toHaveTextContent('para todo el colegio')
    expect(consultar.mock.lastCall!.slice(0, 2)).toEqual(['aula-1a', '2026-04-06'])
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
      categoria: null,
      motivo: 'Corte de agua',
    })
  })

  test('marca una semana sin clases de una vez, solo de lunes a viernes (N-212)', async () => {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
    vi.spyOn(servicioOrganizacion, 'listarCalendario').mockResolvedValue([])
    const uno = vi.spyOn(servicioOrganizacion, 'crearExcepcionCalendario')
    const rango = vi.spyOn(servicioOrganizacion, 'crearExcepcionesEnRango').mockResolvedValue({
      excepciones: [],
      dias: 5,
      casos_revision: 0,
    })
    renderizarAutenticado(<CalendarioPage />)

    await screen.findByText(/Sin excepciones/)
    await userEvent.click(screen.getByRole('button', { name: 'Nueva excepción' }))
    const dialogo = screen.getByRole('dialog')
    await userEvent.clear(within(dialogo).getByLabelText('Fecha'))
    await userEvent.type(within(dialogo).getByLabelText('Fecha'), '2026-11-16')
    await userEvent.selectOptions(within(dialogo).getByLabelText('Categoría'), 'VACACIONES')
    await userEvent.click(within(dialogo).getByLabelText(/Varios días seguidos/))
    const hasta = within(dialogo).getByLabelText('Hasta')
    await userEvent.clear(hasta)
    await userEvent.type(hasta, '2026-12-20')
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Semana de vacaciones')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar' }))
    expect(
      within(dialogo).getByText('Se pueden marcar hasta 31 días seguidos de una vez.'),
    ).toBeInTheDocument()

    await userEvent.clear(hasta)
    await userEvent.type(hasta, '2026-11-22')
    expect(within(dialogo).getByText(/Se marcarán 5 días de lunes a viernes\./)).toBeInTheDocument()
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar' }))

    expect(
      await screen.findByText(/5 días sin clases registrados, del .* al .*\./),
    ).toBeInTheDocument()
    expect(uno).not.toHaveBeenCalled()
    expect(rango.mock.calls[0]![1]).toEqual({
      anio_id: 'anio-2026',
      desde: '2026-11-16',
      hasta: '2026-11-22',
      alcance: 'INSTITUCION',
      grado: null,
      aula_id: null,
      categoria: 'VACACIONES',
      motivo: 'Semana de vacaciones',
    })
  })

  test('el mes se ve por colores; tocar un día lo elige y «Agregar un cambio» usa esa fecha', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-07-15T15:00:00Z'))
    try {
      vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
      vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
      vi.spyOn(servicioOrganizacion, 'listarCalendario').mockResolvedValue([
        { ...FERIADO, fecha: '2026-07-28', motivo: 'Fiestas Patrias', categoria: 'FERIADO' },
        {
          ...FERIADO,
          id: 'exc-2',
          fecha: '2026-07-31',
          motivo: 'Cancelación',
          categoria: 'SIN_CLASES',
        },
      ])
      const crear = vi
        .spyOn(servicioOrganizacion, 'crearExcepcionCalendario')
        .mockResolvedValue({ ...FERIADO, fecha: '2026-07-29' })
      renderizarAutenticado(<CalendarioPage />)

      const mes = await screen.findByRole('grid', { name: 'Julio 2026' })
      // Las excepciones llegan después de dibujar el mes: se espera a que lo pinten.
      expect(
        await within(mes).findByRole('gridcell', { name: /^28 de Julio: Feriado/ }),
      ).toBeInTheDocument()
      expect(
        within(mes).getByRole('gridcell', { name: /^31 de Julio: Sin clases/ }),
      ).toBeInTheDocument()
      expect(
        within(mes).getByRole('gridcell', { name: '15 de Julio: Lectivo' }),
      ).toBeInTheDocument()
      expect(
        within(mes).getByRole('gridcell', { name: '18 de Julio: Fin de semana' }),
      ).toBeInTheDocument()
      expect(screen.getByRole('list', { name: 'Leyenda' })).toHaveTextContent('Feriado')

      // Tocar un día lo elige; el formulario se abre desde «Agregar un cambio para este día».
      await userEvent.click(within(mes).getByRole('gridcell', { name: '29 de Julio: Lectivo' }))
      expect(within(mes).getByRole('gridcell', { name: '29 de Julio: Lectivo' })).toHaveAttribute(
        'aria-selected',
        'true',
      )
      expect(screen.queryByRole('dialog')).toBeNull()
      await userEvent.click(screen.getByRole('button', { name: 'Agregar un cambio para este día' }))
      const dialogo = screen.getByRole('dialog', { name: 'Nueva excepción del calendario' })
      expect(within(dialogo).getByLabelText('Fecha')).toHaveValue('2026-07-29')
      await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Feriado de Fiestas Patrias')
      await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar' }))
      expect(
        within(dialogo).getByText('Elige si es feriado, vacaciones o sin clases.'),
      ).toBeInTheDocument()
      await userEvent.selectOptions(within(dialogo).getByLabelText('Categoría'), 'FERIADO')
      await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar' }))
      expect(crear.mock.calls[0]![1]).toMatchObject({
        fecha: '2026-07-29',
        tipo: 'NO_LECTIVO',
        categoria: 'FERIADO',
      })
    } finally {
      vi.useRealTimers()
    }
  })

  test('por defecto muestra las próximas, la más cercana primero, y pagina de 10 en 10', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-20T15:00:00Z'))
    try {
      vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
      vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
      const futuras = Array.from({ length: 11 }, (_, i) => ({
        ...FERIADO,
        id: `f-${i}`,
        fecha: `2026-11-${String(30 - i).padStart(2, '0')}`,
        motivo: `Futura ${30 - i}`,
      }))
      vi.spyOn(servicioOrganizacion, 'listarCalendario').mockResolvedValue([
        { ...FERIADO, id: 'semana', fecha: '2026-10-27', motivo: 'La próxima semana' },
        { ...FERIADO, id: 'manana', fecha: '2026-10-21', motivo: 'Mañana' },
        { ...FERIADO, id: 'pasada', fecha: '2026-10-01', motivo: 'Ya pasó' },
        ...futuras,
      ])
      renderizarAutenticado(<CalendarioPage />)

      const tabla = await screen.findByRole('table')
      const motivos = () =>
        within(screen.getByRole('table'))
          .getAllByRole('row')
          .slice(1)
          .map((f) => (f as HTMLTableRowElement).cells[3]!.textContent)
      expect(await within(tabla).findByText('Mañana')).toBeInTheDocument()
      expect(motivos().slice(0, 2)).toEqual(['Mañana', 'La próxima semana'])
      expect(motivos()).toHaveLength(10)
      expect(screen.queryByText('Ya pasó')).toBeNull()

      await userEvent.click(screen.getByRole('button', { name: 'Mostrar más (3 restantes)' }))
      expect(motivos()).toHaveLength(13)

      await userEvent.click(screen.getByRole('radio', { name: 'Pasadas' }))
      expect(motivos()).toEqual(['Ya pasó'])

      await userEvent.click(screen.getByRole('radio', { name: 'Por fechas' }))
      const desde = screen.getByLabelText('Desde')
      const hasta = screen.getByLabelText('Hasta')
      await userEvent.clear(hasta)
      await userEvent.type(hasta, '2026-10-27')
      await userEvent.clear(desde)
      await userEvent.type(desde, '2026-10-21')
      expect(motivos()).toEqual(['Mañana', 'La próxima semana'])
    } finally {
      vi.useRealTimers()
    }
  })
})
