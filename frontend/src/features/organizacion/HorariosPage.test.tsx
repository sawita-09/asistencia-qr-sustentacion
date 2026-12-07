import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { servicioOrganizacion } from '../../services/organizacion'
import { HORARIO_VACIO, validarHorarioTexto } from './horario'
import { HorariosPage } from './HorariosPage'
import { ANIO_2026, AULA_1A, renderizarAutenticado, VERSION_1 } from './pruebas'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('validarHorarioTexto', () => {
  test('exige horas completas y una tolerancia entera entre 0 y 180', () => {
    expect(validarHorarioTexto(HORARIO_VACIO)).toBeNull()
    expect(validarHorarioTexto({ ...HORARIO_VACIO, entrada: '' })).toMatch(/HH:MM/)
    expect(validarHorarioTexto({ ...HORARIO_VACIO, tolerancia_minutos: '-1' })).toMatch(/0 y 180/)
    expect(validarHorarioTexto({ ...HORARIO_VACIO, tolerancia_minutos: '1.5' })).toMatch(/entero/)
  })
})

describe('HorariosPage', () => {
  test('sin versiones avisa que no hay horario', async () => {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
    vi.spyOn(servicioOrganizacion, 'listarVersionesHorario').mockResolvedValue([])
    vi.spyOn(servicioOrganizacion, 'listarExcepcionesHorario').mockResolvedValue([])
    renderizarAutenticado(<HorariosPage />)

    expect(await screen.findByText(/Todavía no hay horario configurado/)).toBeInTheDocument()
  })

  test('muestra la versión vigente y crea una nueva con motivo', async () => {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
    vi.spyOn(servicioOrganizacion, 'listarVersionesHorario').mockResolvedValue([VERSION_1])
    vi.spyOn(servicioOrganizacion, 'listarExcepcionesHorario').mockResolvedValue([])
    const crear = vi
      .spyOn(servicioOrganizacion, 'crearVersionHorario')
      .mockResolvedValue({ ...VERSION_1, id: 'version-2', numero: 2, entrada: '07:35:00' })
    renderizarAutenticado(<HorariosPage />)

    expect(await screen.findByText(/Versión 1 · vigente desde/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Nueva versión del horario' }))
    const dialogo = screen.getByRole('dialog')
    // El formulario parte de la versión vigente.
    expect(within(dialogo).getByLabelText('Hora de entrada')).toHaveValue('07:30')
    await userEvent.clear(within(dialogo).getByLabelText('Hora de entrada'))
    await userEvent.type(within(dialogo).getByLabelText('Hora de entrada'), '07:35')
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Ajuste de la entrada')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Guardar versión' }))

    expect(await screen.findByText('Versión 2 del horario registrada.')).toBeInTheDocument()
    expect(crear.mock.calls[0]![1]).toEqual({
      apertura: '07:15',
      entrada: '07:35',
      tolerancia_minutos: 10,
      limite_qr: '07:45',
      salida_regular: '14:45',
      fin_salida: '15:30',
      motivo: 'Ajuste de la entrada',
    })
  })
})

describe('Versiones anteriores (07-12-2026)', () => {
  test('una línea por versión, las 5 más recientes y «Ver todas»', async () => {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
    const versiones = [8, 7, 6, 5, 4, 3, 2, 1].map((n) => ({
      ...VERSION_1,
      id: `version-${n}`,
      numero: n,
      motivo: `Cambio ${n}`,
    }))
    vi.spyOn(servicioOrganizacion, 'listarVersionesHorario').mockResolvedValue(versiones)
    vi.spyOn(servicioOrganizacion, 'listarExcepcionesHorario').mockResolvedValue([])
    renderizarAutenticado(<HorariosPage />)

    await userEvent.click(await screen.findByText('Versiones anteriores (7)'))
    const tabla = screen.getByRole('table')
    // La vigente (8) va arriba; en la tabla, de la 7 a la 3.
    expect(within(tabla).getAllByRole('row')).toHaveLength(1 + 5)
    expect(within(tabla).getByText('Cambio 7')).toBeInTheDocument()
    expect(within(tabla).queryByText('Cambio 2')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Ver todas (7)' }))
    expect(within(tabla).getAllByRole('row')).toHaveLength(1 + 7)
  })
})
