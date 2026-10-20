import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { servicioOrganizacion } from '../../services/organizacion'
import { AniosPage } from './AniosPage'
import { ANIO_2026, ANIO_2027, AULA_1A, renderizarAutenticado } from './pruebas'
import { anioPorDefecto } from './useAnioElegido'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('anioPorDefecto', () => {
  test('prefiere el año activo; si no hay, el primero de la lista', () => {
    expect(anioPorDefecto([ANIO_2027, ANIO_2026])?.id).toBe('anio-2026')
    expect(anioPorDefecto([ANIO_2027])?.id).toBe('anio-2027')
    expect(anioPorDefecto([])).toBeNull()
  })
})

describe('AniosPage', () => {
  test('lista los años y las aulas del año activo', async () => {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2027, ANIO_2026])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
    renderizarAutenticado(<AniosPage />)

    expect(await screen.findByText('Año 2026')).toBeInTheDocument()
    expect(screen.getByText('Activo')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Activar' })).toBeInTheDocument()
    expect(await screen.findByText('Aulas del año 2026')).toBeInTheDocument()
    expect(await screen.findByText('1.º A')).toBeInTheDocument()
  })

  test('crea un año nuevo con operation_id y fechas', async () => {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([])
    const crear = vi.spyOn(servicioOrganizacion, 'crearAnio').mockResolvedValue(ANIO_2027)
    renderizarAutenticado(<AniosPage />)

    await screen.findByText(/Todavía no hay años escolares/)
    await userEvent.click(screen.getByRole('button', { name: 'Nuevo año escolar' }))
    const dialogo = screen.getByRole('dialog')
    await userEvent.clear(within(dialogo).getByLabelText('Año'))
    await userEvent.type(within(dialogo).getByLabelText('Año'), '2027')
    await userEvent.type(within(dialogo).getByLabelText('Inicio'), '2027-03-15')
    await userEvent.type(within(dialogo).getByLabelText('Fin'), '2027-12-17')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Crear año' }))

    expect(await screen.findByText('Año 2027 creado en preparación.')).toBeInTheDocument()
    const [operationId, datos] = crear.mock.calls[0]!
    expect(operationId).toMatch(/^[0-9a-f-]{36}$/)
    expect(datos).toEqual({ anio: 2027, inicio: '2027-03-15', fin: '2027-12-17' })
  })

  test('inhabilitar un aula exige motivo y lo envía', async () => {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
    const cambiar = vi
      .spyOn(servicioOrganizacion, 'cambiarEstadoAula')
      .mockResolvedValue({ ...AULA_1A, estado: 'INHABILITADA' })
    renderizarAutenticado(<AniosPage />)

    await userEvent.click(await screen.findByRole('button', { name: 'Inhabilitar 1.º A' }))
    const dialogo = screen.getByRole('dialog')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Inhabilitar aula' }))
    expect(within(dialogo).getByText(/Indica el motivo/)).toBeInTheDocument()
    expect(cambiar).not.toHaveBeenCalled()

    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Se fusionó con 1.º B')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Inhabilitar aula' }))

    expect(await screen.findByText('Aula 1.º A inhabilitada.')).toBeInTheDocument()
    expect(cambiar.mock.calls[0]![1]).toBe('aula-1a')
    expect(cambiar.mock.calls[0]![2]).toEqual({
      estado: 'INHABILITADA',
      motivo: 'Se fusionó con 1.º B',
    })
  })
})
