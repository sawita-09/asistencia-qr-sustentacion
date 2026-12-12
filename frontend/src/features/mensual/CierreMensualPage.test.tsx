import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { servicioMensual } from '../../services/mensual'
import { servicioOrganizacion } from '../../services/organizacion'
import type { AulaMensual } from '../../types/mensual'
import { ADMIN, ANIO_2026, AULA_1A, renderizarAutenticado } from '../organizacion/pruebas'
import { CierreMensualPage } from './CierreMensualPage'

function aula(cambios: Partial<AulaMensual>): AulaMensual {
  return {
    aula_id: AULA_1A.id,
    aula: '1.º A',
    mes: '2026-09-01',
    estado: 'LISTO',
    dias_sin_cerrar: [],
    pendientes: 0,
    salidas_sin_registrar: 0,
    estudiantes: 30,
    cierre: null,
    version_anterior: null,
    ...cambios,
  }
}

const VISTA = {
  mes: '2026-09-01',
  alcance: 'SECUNDARIA' as const,
  aulas: [
    aula({ salidas_sin_registrar: 4 }),
    aula({
      aula_id: 'b',
      aula: '1.º B',
      estado: 'DIAS_SIN_CERRAR',
      dias_sin_cerrar: ['2026-09-14', '2026-09-15'],
    }),
    aula({
      aula_id: 'c',
      aula: '2.º A',
      estado: 'YA_CERRADO',
      cierre: { id: 'x', version: 1, cerrado_en: '2026-10-01T15:00:00Z', cerrado_por: 'Directora' },
    }),
    aula({
      aula_id: 'd',
      aula: '2.º B',
      estado: 'SIN_CLASIFICAR',
      sin_clasificar: [
        {
          estudiante_id: 'z',
          codigo: 'EST-000007',
          apellidos: 'Zapata Prueba',
          nombres: 'Nuevo',
          fecha: '2026-09-14',
        },
        {
          estudiante_id: 'z',
          codigo: 'EST-000007',
          apellidos: 'Zapata Prueba',
          nombres: 'Nuevo',
          fecha: '2026-09-15',
        },
      ],
    }),
  ],
}

function preparar() {
  vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
  vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
  vi.spyOn(servicioMensual, 'pendientes').mockResolvedValue([
    { mes: '2026-09-01', aulas: ['1.º A', '1.º B'] },
  ])
  vi.spyOn(servicioMensual, 'historial').mockResolvedValue([])
  return vi.spyOn(servicioMensual, 'vistaPrevia').mockResolvedValue(VISTA)
}

afterEach(() => vi.restoreAllMocks())

describe('CierreMensualPage', () => {
  test('explica cada aula y cierra solo las listas', async () => {
    preparar()
    const cerrar = vi.spyOn(servicioMensual, 'cerrar').mockResolvedValue({
      ...VISTA,
      aulas: [aula({ estado: 'CERRADO' })],
    })
    renderizarAutenticado(<CierreMensualPage />, { ...ADMIN, roles: ['AUXILIAR'] })

    expect(await screen.findByText(/Meses terminados sin cerrar/)).toHaveTextContent('1.º A, 1.º B')
    expect(
      await screen.findByText('Días sin cerrar: 14, 15.', { exact: false }),
    ).toBeInTheDocument()
    expect(screen.getByText(/4 ingresos sin salida registrada/)).toBeInTheDocument()
    // N-61: quien quedó sin clasificar en días cerrados, agrupado por estudiante.
    expect(screen.getByText('Hay estudiantes sin clasificar')).toBeInTheDocument()
    expect(screen.getByText('Zapata Prueba, Nuevo (EST-000007): días 14, 15')).toBeInTheDocument()
    // El auxiliar no reabre.
    expect(screen.queryByRole('button', { name: 'Reabrir' })).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Cerrar 1 aula' }))
    const dialogo = screen.getByRole('dialog')
    expect(dialogo).toHaveTextContent('1.º A')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Cerrar el mes' }))
    expect(cerrar.mock.calls[0]![1]).toMatchObject({
      alcance: 'SECUNDARIA',
      mes: expect.any(String),
    })
    expect(await screen.findByText(/1 aula cerrada/)).toBeInTheDocument()
  })

  test('al cambiar el alcance no deja cerrar con la lista del alcance anterior', async () => {
    // Antes la lista de «Toda la secundaria» seguía a la vista mientras cargaba la del grado:
    // se podía confirmar «1 aula» y enviar el cierre de otro alcance (revisión del 12-12-2026).
    const vista = preparar()
    renderizarAutenticado(<CierreMensualPage />, { ...ADMIN, roles: ['AUXILIAR'] })
    expect(await screen.findByRole('button', { name: 'Cerrar 1 aula' })).toBeEnabled()

    vista.mockReturnValue(new Promise(() => undefined)) // la consulta del grado no termina
    await userEvent.selectOptions(screen.getByLabelText('Alcance'), 'GRADO')

    expect(screen.queryByRole('button', { name: 'Cerrar 1 aula' })).toBeNull()
    expect(screen.queryByText('Días sin cerrar: 14, 15.', { exact: false })).toBeNull()
  })

  test('el administrador reabre un mes cerrado con motivo', async () => {
    preparar()
    const reabrir = vi
      .spyOn(servicioMensual, 'reabrir')
      .mockResolvedValue(aula({ aula_id: 'c', aula: '2.º A', version_anterior: 1 }))
    renderizarAutenticado(<CierreMensualPage />)

    await userEvent.click(await screen.findByRole('button', { name: 'Reabrir' }))
    const dialogo = screen.getByRole('dialog')
    expect(dialogo).toHaveTextContent('versión 1 queda guardada como sustituida')
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Carga de contingencia')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Reabrir el mes' }))
    expect(reabrir).toHaveBeenCalledWith(expect.any(String), {
      aula_id: 'c',
      mes: '2026-09-01',
      motivo: 'Carga de contingencia',
    })
  })
})
