import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { servicioAsistencia } from '../../services/asistencia'
import { servicioEstudiantes } from '../../services/estudiantes'
import type { ResultadoAsistencia } from '../../types/asistencia'
import { renderizarAutenticado } from '../organizacion/pruebas'
import { RegistroManualPage } from './RegistroManualPage'

const ESTUDIANTE = {
  id: 'e-1',
  codigo: 'EST-000001',
  apellidos: 'Quispe',
  nombres: 'Ana',
  aula: { id: 'a', nombre: '1.º A', anio: 2026, asignacion_id: 's' },
  proxima_aula: null,
  fecha_nacimiento: null,
  documento: null,
}

afterEach(() => vi.restoreAllMocks())

describe('RegistroManualPage', () => {
  test('exige elegir la clasificación (nada preseleccionado) y envía el ingreso manual', async () => {
    vi.spyOn(servicioEstudiantes, 'buscar').mockResolvedValue({
      total: 1,
      limite: 8,
      desplazamiento: 0,
      fecha: '2026-10-20',
      filas: [ESTUDIANTE],
    })
    vi.spyOn(servicioAsistencia, 'motivos').mockResolvedValue([
      { codigo: 'OLVIDO_CARNET', nombre: 'Olvidó el carnet' },
    ])
    const ingreso = vi.spyOn(servicioAsistencia, 'ingresoManual').mockResolvedValue({
      resultado: 'CONFIRMADO',
      fecha: '2026-10-20',
      estudiante: ESTUDIANTE,
      hecho: { tipo: 'INGRESO', origen: 'MANUAL', clasificacion: 'TARDANZA', hora_observada: null },
      estado: null,
    } as unknown as ResultadoAsistencia)
    renderizarAutenticado(<RegistroManualPage />)

    await userEvent.type(screen.getByLabelText('Estudiante'), 'qui')
    await userEvent.click(await screen.findByRole('button', { name: /Quispe, Ana/ }))
    expect(screen.getByRole('radio', { name: 'Puntual' })).not.toBeChecked()
    expect(screen.getByRole('radio', { name: 'Tardanza' })).not.toBeChecked()

    await userEvent.click(screen.getByRole('button', { name: 'Registrar ingreso' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Elige la clasificación')
    expect(ingreso).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('radio', { name: 'Tardanza' }))
    await userEvent.selectOptions(screen.getByLabelText('Motivo (opcional)'), 'OLVIDO_CARNET')
    await userEvent.click(screen.getByRole('button', { name: 'Registrar ingreso' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Quispe, Ana')
    const datos = ingreso.mock.calls[0]![1]
    expect(datos.estudiante_id).toBe('e-1')
    expect(datos.clasificacion).toBe('TARDANZA')
    expect(datos.hora_observada).toBeNull()
    expect(datos.motivo_codigo).toBe('OLVIDO_CARNET')
  })
})
