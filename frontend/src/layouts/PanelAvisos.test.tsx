import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { servicioMensual } from '../services/mensual'
import { servicioMovimientos } from '../services/movimientos'
import { ADMIN, renderizarAutenticado } from '../features/organizacion/pruebas'
import { PanelAvisos } from './PanelAvisos'

afterEach(() => vi.restoreAllMocks())

describe('PanelAvisos', () => {
  test('el resumen de alertas nuevas abre la bandeja; un aviso sin destino no es enlace (N-205)', async () => {
    vi.spyOn(servicioMensual, 'avisos').mockResolvedValue({
      no_leidos: 2,
      avisos: [
        {
          id: 'av-1',
          tipo: 'ALERTAS_ASISTENCIA',
          titulo: '3 alertas nuevas de asistencia por revisar (1 alta)',
          referencia: { ejecucion_id: 'ej-1', nuevas: 3, altas: 1 },
          creado_en: '2026-10-29T01:30:00Z',
          leido_en: null,
        },
        {
          id: 'av-2',
          tipo: 'CIERRE_MENSUAL',
          titulo: 'Se cerró 1.º A · 09/2026 (versión 1)',
          referencia: {},
          creado_en: '2026-10-01T15:00:00Z',
          leido_en: null,
        },
      ],
    })
    vi.spyOn(servicioMovimientos, 'fuera').mockResolvedValue({
      fecha: '2026-10-29',
      generado_en: '2026-10-29T15:00:00Z',
      filas: [],
    })
    vi.spyOn(servicioMovimientos, 'permanencias').mockResolvedValue({
      fecha: '2026-10-29',
      generado_en: '2026-10-29T15:00:00Z',
      permanencias: [],
    })
    renderizarAutenticado(<PanelAvisos />, { ...ADMIN, roles: ['AUXILIAR'] })

    await userEvent.click(await screen.findByRole('button', { name: 'Avisos, 2 sin leer' }))
    const panel = screen.getByRole('region', { name: 'Avisos' })
    expect(
      within(panel).getByRole('link', {
        name: '3 alertas nuevas de asistencia por revisar (1 alta)',
      }),
    ).toHaveAttribute('href', '/asistencia/alertas')
    expect(within(panel).queryByRole('link', { name: /Se cerró 1.º A/ })).toBeNull()
    expect(within(panel).getByText(/Se cerró 1.º A/)).toBeInTheDocument()
  })
})
