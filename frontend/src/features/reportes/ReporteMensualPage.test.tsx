import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import * as archivos from '../../lib/archivos'
import { servicioOrganizacion } from '../../services/organizacion'
import { servicioReportes } from '../../services/reportes'
import type { AulaReporte, ReporteMensual } from '../../types/reportes'
import { ANIO_2026, AULA_1A, renderizarAutenticado } from '../organizacion/pruebas'
import { ReporteMensualPage } from './ReporteMensualPage'

const AULA: AulaReporte = {
  aula_id: AULA_1A.id,
  aula: '1.º A',
  grado: 1,
  grado_nombre: 'PRIMERO',
  seccion: 'A',
  anio: 2026,
  tipo: 'PRELIMINAR',
  version: null,
  cerrado_en: null,
  dias: [
    { dia: 1, fecha: '2026-09-01', inicial: 'M', lectivo: true },
    { dia: 2, fecha: '2026-09-02', inicial: 'X', lectivo: true },
    { dia: 5, fecha: '2026-09-05', inicial: 'S', lectivo: false },
  ],
  filas: [
    {
      orden: 1,
      estudiante_id: 'e-1',
      codigo: 'EST-000001',
      apellidos: 'Quispe',
      nombres: 'Ana',
      documento: null,
      celdas: [{ s: 'T' }, { s: '', z: 'TRASLADADO' }, { s: '', z: 'NO_ACADEMICO' }],
    },
  ],
}

function reporte(aula: AulaReporte): ReporteMensual {
  return { mes: '2026-09-01', generado_en: '2026-10-20T20:00:00Z', institucion: {}, aulas: [aula] }
}

beforeEach(() => {
  vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
  vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
})
afterEach(() => vi.restoreAllMocks())

describe('ReporteMensualPage', () => {
  test('el preliminar se marca, muestra la matriz y descarga el Excel', async () => {
    const mensual = vi.spyOn(servicioReportes, 'mensual').mockResolvedValue(reporte(AULA))
    const blob = new Blob(['x'])
    vi.spyOn(servicioReportes, 'mensualExcel').mockResolvedValue({
      blob,
      nombre: 'informe-asistencia-2026-09-1A-PRELIMINAR.xlsx',
    })
    const guardar = vi.spyOn(archivos, 'guardarArchivo').mockImplementation(() => {})
    renderizarAutenticado(<ReporteMensualPage />)

    await screen.findByRole('option', { name: '1.º A' })
    await userEvent.selectOptions(screen.getByLabelText('Aula'), AULA_1A.id)
    const tabla = await screen.findByRole('table', { name: 'Asistencia de 1.º A' })
    expect(within(tabla).getByRole('rowheader', { name: 'QUISPE, ANA' })).toBeInTheDocument()
    expect(within(tabla).getByText('T')).toBeInTheDocument()
    expect(within(tabla).getByText('TR')).toBeInTheDocument()
    expect(screen.getAllByText('PRELIMINAR').length).toBeGreaterThan(0)
    expect(screen.getByText(/Preliminar: el mes aún no está cerrado/)).toBeInTheDocument()
    expect(mensual.mock.lastCall![0]).toMatchObject({ alcance: 'AULA', aula_id: AULA_1A.id })

    await userEvent.click(screen.getByRole('button', { name: 'Descargar Excel (preliminar)' }))
    expect(guardar).toHaveBeenCalledWith(blob, 'informe-asistencia-2026-09-1A-PRELIMINAR.xlsx')
  })

  test('el definitivo muestra su versión', async () => {
    vi.spyOn(servicioReportes, 'mensual').mockResolvedValue(
      reporte({ ...AULA, tipo: 'DEFINITIVO', version: 2, cerrado_en: '2026-10-01T15:00:00Z' }),
    )
    renderizarAutenticado(<ReporteMensualPage />)
    await screen.findByRole('option', { name: '1.º A' })
    await userEvent.selectOptions(screen.getByLabelText('Aula'), AULA_1A.id)
    expect(await screen.findByText('Definitivo · versión 2')).toBeInTheDocument()
    expect(screen.queryByText(/Preliminar: el mes/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Descargar Excel' })).toBeEnabled()
  })
})
