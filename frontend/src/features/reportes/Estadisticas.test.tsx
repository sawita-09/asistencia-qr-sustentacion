import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { servicioOrganizacion } from '../../services/organizacion'
import { servicioReportes } from '../../services/reportes'
import type { Conteo } from '../../types/reportes'
import { ADMIN, ANIO_2026, AULA_1A, renderizarAutenticado } from '../organizacion/pruebas'
import { ActividadPage } from './ActividadPage'
import { AuditoriaPage } from './AuditoriaPage'
import { EstadisticasPage } from './EstadisticasPage'

const C: Conteo = {
  puntuales: 8,
  tardanzas: 1,
  tardanzas_justificadas: 1,
  faltas: 2,
  justificadas: 3,
  pendientes: 1,
  porcentaje: 83.3,
}

beforeEach(() => {
  vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
  vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
})
afterEach(() => vi.restoreAllMocks())

describe('EstadisticasPage', () => {
  test('muestra el porcentaje, los pendientes y «sin días evaluables»', async () => {
    vi.spyOn(servicioReportes, 'estadisticas').mockResolvedValue({
      desde: '2026-09-01',
      hasta: '2026-09-30',
      alcance: 'SECUNDARIA',
      total: C,
      grados: [
        { ...C, grado: 1 },
        { ...C, grado: 2, porcentaje: null },
      ],
      aulas: [
        { ...C, aula_id: 'a', aula: '1.º A' },
        { ...C, aula_id: 'b', aula: '2.º A', porcentaje: null },
      ],
      estudiantes: null,
    })
    renderizarAutenticado(<EstadisticasPage />)
    expect(await screen.findAllByText('83,3 %')).not.toHaveLength(0)
    expect(screen.getAllByText('Sin días evaluables')).toHaveLength(2)
    expect(screen.getByText(/1 día\(s\) con puntualidad pendiente/)).toBeInTheDocument()
  })

  test('el docente solo elige un aula', async () => {
    const est = vi.spyOn(servicioReportes, 'estadisticas')
    renderizarAutenticado(<EstadisticasPage />, { ...ADMIN, roles: ['DOCENTE'] })
    const alcance = await screen.findByLabelText('Alcance')
    expect(
      within(alcance)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Un aula (por estudiante)'])
    expect(est).not.toHaveBeenCalled()
  })
})

test('actividad: una fila por persona y los automáticos aparte', async () => {
  vi.spyOn(servicioReportes, 'actividad').mockResolvedValue({
    desde: '2026-10-20',
    hasta: '2026-10-20',
    personas: [
      {
        cuenta_id: 'p',
        nombre: 'Auxiliar Uno',
        ingresos_qr: 120,
        ingresos_manuales: 4,
        salidas: 100,
        correcciones: 2,
        cierres_diarios: 5,
        cierres_mensuales: 0,
      },
    ],
    automaticos: { cierres_diarios: 3 },
  })
  renderizarAutenticado(<ActividadPage />)
  const fila = await screen.findByRole('row', { name: /Auxiliar Uno/ })
  expect(within(fila).getByText('120')).toBeInTheDocument()
  expect(screen.getByRole('row', { name: /Procesos automáticos/ })).toHaveTextContent('3')
})

test('auditoría: filtra por acción y muestra el detalle', async () => {
  const auditoria = vi.spyOn(servicioReportes, 'auditoria').mockResolvedValue({
    total: 1,
    limite: 25,
    desplazamiento: 0,
    filas: [
      {
        id: 1,
        ocurrido_en: '2026-10-20T15:00:00Z',
        tipo_actor: 'USUARIO',
        actor: 'Auxiliar Uno',
        accion: 'asistencia.regularizar',
        entidad: 'regularizacion',
        entidad_id: 'r-1',
        motivo: 'No vino',
        antes: null,
        despues: { clasificacion_final: 'FALTA' },
        request_id: 'abc-123',
      },
    ],
  })
  renderizarAutenticado(<AuditoriaPage />)
  expect(await screen.findByText('asistencia.regularizar')).toBeInTheDocument()
  expect(screen.getByText('Motivo: No vino')).toBeInTheDocument()
  await userEvent.type(screen.getByLabelText('Acción (empieza con)'), 'asistencia.')
  await userEvent.click(screen.getByRole('button', { name: 'Filtrar' }))
  expect(auditoria.mock.lastCall![0]).toMatchObject({ accion: 'asistencia.', desplazamiento: 0 })
  await userEvent.click(screen.getByText('Ver detalle'))
  expect(screen.getByText('abc-123')).toBeInTheDocument()
})
