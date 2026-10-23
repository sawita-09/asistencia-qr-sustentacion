import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { servicioTareas } from '../../services/tareas'
import type { EstadoTareas } from '../../types/tareas'
import { ADMIN, renderizarAutenticado } from './pruebas'
import { TareasAutomaticasPage } from './TareasAutomaticasPage'

const ESTADO: EstadoTareas = {
  fecha: '2026-10-22',
  generado_en: '2026-10-22T20:00:00Z',
  tareas: [
    {
      tarea: 'CIERRE_DIARIO',
      activa: true,
      minutos: 15,
      actualizada_en: '2026-10-22T13:00:00Z',
      actualizada_por: 'Auxiliar Uno',
      ultima: { fecha: '2026-10-22', hora_efectiva: '2026-10-22T13:16:00Z', estado: 'HECHA' },
      fallos: 0,
    },
    {
      tarea: 'SALIDA_AUTOMATICA',
      activa: false,
      minutos: 30,
      actualizada_en: '2026-10-22T13:00:00Z',
      actualizada_por: null,
      ultima: null,
      fallos: 0,
    },
  ],
  hoy: [
    {
      aula_id: 'a',
      aula: '1.º A',
      lectivo: true,
      limite_qr: '08:00:00',
      fin_salida: '14:30:00',
      cierre_previsto: '08:15:00',
      salida_prevista: '15:00:00',
    },
  ],
  ejecuciones: [
    {
      tarea: 'CIERRE_DIARIO',
      fecha: '2026-10-22',
      aula_id: 'a',
      aula: '1.º A',
      hora_prevista: '2026-10-22T13:15:00Z',
      hora_efectiva: '2026-10-22T13:40:00Z',
      retraso_minutos: 25,
      intentos: 1,
      estado: 'HECHA',
      origen: 'PG_CRON',
      detalle: { faltas: 3, presentes: 28 },
      error: null,
    },
    {
      tarea: 'CIERRE_DIARIO',
      fecha: '2026-10-21',
      aula_id: 'b',
      aula: '1.º B',
      hora_prevista: '2026-10-21T13:15:00Z',
      hora_efectiva: '2026-10-22T13:40:00Z',
      retraso_minutos: 1465,
      intentos: 3,
      estado: 'FALLO',
      origen: 'PG_CRON',
      detalle: {},
      error: 'Falla simulada',
    },
  ],
}

afterEach(() => vi.restoreAllMocks())

describe('TareasAutomaticasPage', () => {
  test('muestra cada tarea, el horario de hoy y las ejecuciones con retraso y fallos', async () => {
    vi.spyOn(servicioTareas, 'estado').mockResolvedValue(ESTADO)
    renderizarAutenticado(<TareasAutomaticasPage />, { ...ADMIN, roles: ['AUXILIAR'] })

    const cierre = await screen.findByRole('region', { name: 'Cierre automático del día' })
    expect(within(cierre).getByText('Activa')).toBeInTheDocument()
    expect(
      within(screen.getByRole('region', { name: 'Salida automática' })).getByText('Desactivada'),
    ).toBeInTheDocument()
    const fila = screen.getByRole('row', { name: /1\.º A/ })
    expect(
      within(fila)
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['08:00', '08:15', '14:30', 'Desactivada'])
    expect(screen.getByText('25 min de retraso')).toBeInTheDocument()
    expect(screen.getByText(/3 falta\(s\), 28 con evidencia/)).toBeInTheDocument()
    expect(screen.getByText(/Falla simulada/)).toBeInTheDocument()
    expect(screen.getByText(/3 intentos/)).toBeInTheDocument()
    // «Ejecutar ahora» es solo del administrador (N-80).
    expect(screen.queryByRole('button', { name: 'Ejecutar ahora' })).toBeNull()
  })

  test('configurar envía activa, minutos y motivo; el administrador ejecuta ahora', async () => {
    vi.spyOn(servicioTareas, 'estado').mockResolvedValue(ESTADO)
    const configurar = vi.spyOn(servicioTareas, 'configurar').mockResolvedValue({
      ...ESTADO.tareas[1]!,
      activa: true,
      minutos: 45,
    })
    const ejecutar = vi
      .spyOn(servicioTareas, 'ejecutarAhora')
      .mockResolvedValue({ instante: '2026-10-22T20:00:00Z', hechas: 2, omitidas: 1, fallos: 0 })
    renderizarAutenticado(<TareasAutomaticasPage />)

    const salida = await screen.findByRole('region', { name: 'Salida automática' })
    await userEvent.click(within(salida).getByRole('button', { name: 'Cambiar' }))
    const dialogo = screen.getByRole('dialog', { name: 'Salida automática' })
    await userEvent.click(within(dialogo).getByLabelText('Activa'))
    const minutos = within(dialogo).getByLabelText('Minutos después del fin de la salida')
    await userEvent.clear(minutos)
    await userEvent.type(minutos, '45')
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Piloto de salida automática')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }))
    expect(configurar.mock.calls[0]!.slice(1)).toEqual([
      'SALIDA_AUTOMATICA',
      { activa: true, minutos: 45, motivo: 'Piloto de salida automática' },
    ])
    expect(await screen.findByText('Salida automática: activa, 45 min.')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Ejecutar ahora' }))
    await userEvent.click(
      within(screen.getByRole('dialog', { name: 'Ejecutar ahora' })).getByRole('button', {
        name: 'Ejecutar',
      }),
    )
    expect(ejecutar).toHaveBeenCalledOnce()
    expect(
      await screen.findByText('Revisión hecha: 2 tarea(s) hecha(s), 1 omitida(s), 0 con fallo.'),
    ).toBeInTheDocument()
  })
})
