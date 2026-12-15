import { screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { servicioAlertas } from '../../services/alertas'
import { ADMIN, renderizarAutenticado } from '../organizacion/pruebas'
import { ALERTA } from './pruebas'
import { AlertasDelEstudiante } from './AlertasDelEstudiante'
import { useAlertasEstudiante } from './marcasPatron'

/** Como en la ficha: la consulta se hace fuera y se pasa al bloque. */
function Bloque({ estudianteId }: { estudianteId: string }) {
  const alertas = useAlertasEstudiante(estudianteId, true)
  return <AlertasDelEstudiante estudianteId={estudianteId} alertas={alertas} />
}

afterEach(() => vi.restoreAllMocks())

describe('AlertasDelEstudiante', () => {
  test('muestra las abiertas del estudiante con su explicación y el enlace a todas', async () => {
    const listar = vi.spyOn(servicioAlertas, 'listar').mockResolvedValue({
      total: 1,
      abiertas: 4,
      limite: 20,
      desplazamiento: 0,
      filas: [ALERTA],
    })
    renderizarAutenticado(<Bloque estudianteId="e-1" />, {
      ...ADMIN,
      roles: ['AUXILIAR'],
    })
    const seccion = await screen.findByRole('region', { name: 'Alertas de asistencia' })
    expect(seccion).toHaveTextContent('Más faltas de lo habitual')
    expect(seccion).toHaveTextContent('Faltó 4 de sus últimos 10 días evaluables')
    expect(screen.getByRole('link', { name: 'Ver detalle' })).toHaveAttribute(
      'href',
      '/asistencia/alertas/al-1',
    )
    expect(screen.getByRole('link', { name: 'Ver todas sus alertas' })).toHaveAttribute(
      'href',
      '/asistencia/alertas?estudiante=e-1&estado=TODAS',
    )
    expect(screen.getByRole('button', { name: 'Marcar revisada' })).toBeInTheDocument()
    expect(listar.mock.calls[0]![0]).toEqual({
      estado: 'ABIERTA',
      estudiante_id: 'e-1',
      limite: 20,
      desplazamiento: 0,
    })
  })

  test('sin alertas abiertas solo ofrece ver las anteriores', async () => {
    vi.spyOn(servicioAlertas, 'listar').mockResolvedValue({
      total: 0,
      abiertas: 0,
      limite: 20,
      desplazamiento: 0,
      filas: [],
    })
    renderizarAutenticado(<Bloque estudianteId="e-1" />)
    await vi.waitFor(() => expect(servicioAlertas.listar).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 0))
    // Mientras carga no se muestra nada; ya cargado, solo el enlace a las anteriores.
    expect(await screen.findByRole('link', { name: 'Ver sus alertas anteriores' })).toHaveAttribute(
      'href',
      '/asistencia/alertas?estudiante=e-1&estado=TODAS',
    )
    expect(screen.queryByRole('region', { name: 'Alertas de asistencia' })).not.toBeInTheDocument()
  })
})
