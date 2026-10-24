import { screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { servicioAsistencia } from '../../services/asistencia'
import { servicioOrganizacion } from '../../services/organizacion'
import type { CuentaActual } from '../../types/acceso'
import type { RelacionDiaria } from '../../types/asistencia'
import { ADMIN, ANIO_2026, AULA_1A, renderizarAutenticado } from '../organizacion/pruebas'
import { RelacionDiariaPage } from './RelacionDiariaPage'

const RELACION: RelacionDiaria = {
  fecha: '2026-10-20',
  generado_en: '2026-10-20T15:00:00Z',
  aulas: [],
  filas: [
    {
      estudiante_id: 'e-1',
      codigo: 'EST-000001',
      apellidos: 'Quispe',
      nombres: 'Ana',
      documento: null,
      aula_id: AULA_1A.id,
      aula: '1.º A',
      grado: 1,
      seccion: 'A',
      estado: 'FALTA',
      origen: 'CIERRE',
      ingreso: null,
      salida: null,
    },
  ],
}

beforeEach(() => {
  vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
  vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
  vi.spyOn(servicioAsistencia, 'relacion').mockResolvedValue(RELACION)
})
afterEach(() => vi.restoreAllMocks())

describe('RelacionDiariaPage: corregir desde la fila (N-178)', () => {
  test('el auxiliar abre «Corregir asistencia» con el estudiante y la fecha de la relación', async () => {
    renderizarAutenticado(<RelacionDiariaPage />, { ...ADMIN, roles: ['AUXILIAR'] })
    const fila = await screen.findByRole('row', { name: /Quispe, Ana/ })
    expect(within(fila).getByRole('link', { name: 'Corregir: Quispe, Ana' })).toHaveAttribute(
      'href',
      '/asistencia/correccion?estudiante=e-1&fecha=2026-10-20',
    )
  })

  test('el docente no corrige', async () => {
    const docente: CuentaActual = { ...ADMIN, roles: ['DOCENTE'] }
    renderizarAutenticado(<RelacionDiariaPage />, docente)
    await screen.findByRole('row', { name: /Quispe, Ana/ })
    expect(screen.queryByRole('link', { name: /Corregir/ })).toBeNull()
  })
})
