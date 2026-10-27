import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { servicioAsistencia } from '../../services/asistencia'
import { servicioOrganizacion } from '../../services/organizacion'
import type { ResultadoCierre } from '../../types/asistencia'
import { ADMIN, ANIO_2026, AULA_1A, renderizarAutenticado } from '../organizacion/pruebas'
import { CierrePage } from './CierrePage'

const VISTA: ResultadoCierre = {
  fecha: '2026-10-20',
  alcance: 'SECUNDARIA',
  aulas: [
    {
      aula_id: AULA_1A.id,
      aula: '1.º A',
      estado: 'LISTA',
      con_ingreso: 20,
      sin_ingreso: 3,
      cierre: null,
    },
    {
      aula_id: 'aula-2a',
      aula: '2.º A',
      estado: 'ANTES_DE_HORA',
      con_ingreso: 0,
      sin_ingreso: 25,
      cierre: null,
    },
  ],
}

afterEach(() => vi.restoreAllMocks())

describe('CierrePage', () => {
  test('casillas por grado: «Todas» marca solo las cerrables y se cierran las marcadas (N-185)', async () => {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
    const vistaPrevia = vi.spyOn(servicioAsistencia, 'vistaPreviaCierre').mockResolvedValue({
      ...VISTA,
      aulas: [
        ...VISTA.aulas,
        {
          aula_id: 'aula-1b',
          aula: '1.º B',
          estado: 'LISTA',
          con_ingreso: 10,
          sin_ingreso: 2,
          cierre: null,
        },
      ],
    })
    vi.spyOn(servicioAsistencia, 'pendientes').mockResolvedValue({
      fecha: '2026-10-20',
      aulas: [{ aula_id: AULA_1A.id, aula: '1.º A', sin_ingreso: 3 }],
    })
    const cerrar = vi.spyOn(servicioAsistencia, 'cerrarAulas').mockResolvedValue({
      fecha: '2026-10-20',
      aulas: [{ ...VISTA.aulas[0]!, estado: 'CERRADA' }],
    })
    renderizarAutenticado(<CierrePage />)

    expect(await screen.findByText(/Aulas con cierre pendiente hoy/)).toHaveTextContent(
      '1.º A (3 sin ingreso)',
    )
    // La vista previa es de toda la secundaria: no hay selector de alcance.
    expect(screen.queryByLabelText('Alcance')).toBeNull()
    expect(vistaPrevia.mock.calls[0]![0]).toMatchObject({ alcance: 'SECUNDARIA' })

    const primero = await screen.findByRole('group', { name: '1.º grado' })
    const segundo = screen.getByRole('group', { name: '2.º grado' })
    // La que no se puede cerrar hoy se muestra con su motivo y no se marca.
    const antes = within(segundo).getByRole('checkbox', { name: /2\.º A/ })
    expect(antes).toBeDisabled()
    expect(segundo).toHaveTextContent('Todavía no')
    expect(screen.getByRole('button', { name: /^Cerrar/ })).toBeDisabled()

    await userEvent.click(screen.getByRole('checkbox', { name: 'Todas las aulas' }))
    expect(within(primero).getByRole('checkbox', { name: /1\.º A/ })).toBeChecked()
    expect(within(primero).getByRole('checkbox', { name: /1\.º B/ })).toBeChecked()
    expect(antes).not.toBeChecked()
    await userEvent.click(within(primero).getByRole('checkbox', { name: /1\.º B/ }))
    expect(screen.getByRole('checkbox', { name: 'Todas las aulas' })).not.toBeChecked()

    await userEvent.click(screen.getByRole('button', { name: 'Cerrar 1 aula(s)' }))
    const dialogo = screen.getByRole('dialog')
    expect(dialogo).toHaveTextContent('3 estudiante(s) quedarán con falta')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Cerrar ahora' }))

    expect(await screen.findByText(/1 aula\(s\) cerrada\(s\)/)).toBeInTheDocument()
    expect(cerrar.mock.calls[0]![1]).toEqual({ fecha: expect.any(String), aula_ids: [AULA_1A.id] })
  })

  test('«Todo el grado» marca las cerrables de ese grado', async () => {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
    vi.spyOn(servicioAsistencia, 'vistaPreviaCierre').mockResolvedValue({
      ...VISTA,
      aulas: [
        ...VISTA.aulas,
        {
          aula_id: 'aula-1b',
          aula: '1.º B',
          estado: 'LISTA',
          con_ingreso: 10,
          sin_ingreso: 2,
          cierre: null,
        },
      ],
    })
    vi.spyOn(servicioAsistencia, 'pendientes').mockResolvedValue({ fecha: '2026-10-20', aulas: [] })
    renderizarAutenticado(<CierrePage />)
    const primero = await screen.findByRole('group', { name: '1.º grado' })
    await userEvent.click(within(primero).getByRole('checkbox', { name: 'Todo el grado' }))
    expect(within(primero).getByRole('checkbox', { name: /1\.º A/ })).toBeChecked()
    expect(within(primero).getByRole('checkbox', { name: /1\.º B/ })).toBeChecked()
    expect(screen.getByRole('button', { name: 'Cerrar 2 aula(s)' })).toBeEnabled()
  })
})

describe('CierrePage · deshacer (RF-ASI-13)', () => {
  const CERRADA: ResultadoCierre = {
    ...VISTA,
    aulas: [
      {
        ...VISTA.aulas[0]!,
        estado: 'YA_CERRADA',
        cierre: { id: 'c-1', hora_efectiva: '2026-10-20T13:00:00Z', faltas: 3, presentes: 20 },
      },
    ],
  }

  function preparar() {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
    vi.spyOn(servicioAsistencia, 'vistaPreviaCierre').mockResolvedValue(CERRADA)
    vi.spyOn(servicioAsistencia, 'pendientes').mockResolvedValue({ fecha: '2026-10-20', aulas: [] })
  }

  test('el administrador deshace un cierre con motivo', async () => {
    preparar()
    const deshacer = vi.spyOn(servicioAsistencia, 'deshacerCierre').mockResolvedValue({
      ...VISTA.aulas[0]!,
      revertidos: 3,
    })
    renderizarAutenticado(<CierrePage />)

    await userEvent.click(await screen.findByRole('button', { name: 'Deshacer cierre' }))
    const dialogo = screen.getByRole('dialog', { name: /Deshacer el cierre de 1.º A/ })
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Se cerró antes de tiempo')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Deshacer cierre' }))

    expect(deshacer).toHaveBeenCalledWith(expect.any(String), {
      aula_id: AULA_1A.id,
      fecha: expect.any(String),
      motivo: 'Se cerró antes de tiempo',
    })
    expect(await screen.findByText(/3 estudiante\(s\) volvieron/)).toBeInTheDocument()
  })

  test('el auxiliar no ve la acción de deshacer', async () => {
    preparar()
    renderizarAutenticado(<CierrePage />, { ...ADMIN, roles: ['AUXILIAR'] })
    expect(await screen.findByText('Ya estaba cerrada')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Deshacer cierre' })).toBeNull()
  })
})
