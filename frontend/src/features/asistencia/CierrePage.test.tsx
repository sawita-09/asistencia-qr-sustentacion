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
  test('muestra la vista previa, los pendientes y cierra solo las aulas listas', async () => {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
    vi.spyOn(servicioAsistencia, 'vistaPreviaCierre').mockResolvedValue(VISTA)
    vi.spyOn(servicioAsistencia, 'pendientes').mockResolvedValue({
      fecha: '2026-10-20',
      aulas: [{ aula_id: AULA_1A.id, aula: '1.º A', sin_ingreso: 3 }],
    })
    const cerrar = vi.spyOn(servicioAsistencia, 'cerrar').mockResolvedValue({
      ...VISTA,
      aulas: [{ ...VISTA.aulas[0]!, estado: 'CERRADA' }, VISTA.aulas[1]!],
    })
    renderizarAutenticado(<CierrePage />)

    expect(await screen.findByText(/Aulas con cierre pendiente hoy/)).toHaveTextContent(
      '1.º A (3 sin ingreso)',
    )
    expect(await screen.findByText('Lista para cerrar')).toBeInTheDocument()
    expect(screen.getByText(/Todavía no/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Cerrar 1 aula(s)' }))
    const dialogo = screen.getByRole('dialog')
    expect(dialogo).toHaveTextContent('3 estudiante(s) quedarán con falta')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Cerrar ahora' }))

    expect(await screen.findByText(/1 aula\(s\) cerrada\(s\), 1 sin cambios/)).toBeInTheDocument()
    const [operationId, datos] = cerrar.mock.calls[0]!
    expect(operationId).toMatch(/^[0-9a-f-]{36}$/)
    expect(datos.alcance).toBe('SECUNDARIA')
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
