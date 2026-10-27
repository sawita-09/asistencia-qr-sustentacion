import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { servicioCorrecciones } from '../../services/correcciones'
import { servicioEstudiantes } from '../../services/estudiantes'
import type { Justificacion } from '../../types/correcciones'
import { renderizarAutenticado } from '../organizacion/pruebas'
import { JustificacionesPage } from './JustificacionesPage'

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

const JUSTIFICACION: Justificacion = {
  id: 'j-1',
  estudiante_id: 'e-1',
  alcance: 'FALTA',
  referencia: 'Descanso médico 123',
  estado: 'ACTIVA',
  creada_en: '2026-10-20T15:00:00Z',
  creada_por: 'Nombre Apellido',
  anulada_en: null,
  motivo_anulacion: null,
  fechas: ['2026-10-19', '2026-10-20'],
}

async function elegirEstudiante() {
  vi.spyOn(servicioEstudiantes, 'buscar').mockResolvedValue({
    total: 1,
    limite: 8,
    desplazamiento: 0,
    fecha: '2026-10-20',
    filas: [ESTUDIANTE],
  })
  renderizarAutenticado(<JustificacionesPage />)
  await userEvent.type(screen.getByLabelText('Estudiante'), 'qui')
  await userEvent.click(await screen.findByRole('button', { name: /Quispe, Ana/ }))
}

afterEach(() => vi.restoreAllMocks())

describe('JustificacionesPage', () => {
  test('registra un rango (el servidor omite los días sin clases) e informa los omitidos', async () => {
    vi.spyOn(servicioCorrecciones, 'justificaciones').mockResolvedValue([])
    const justificar = vi.spyOn(servicioCorrecciones, 'justificar').mockResolvedValue({
      justificacion: { ...JUSTIFICACION, fechas: ['2026-10-23', '2026-10-26'] },
      omitidas: [
        { fecha: '2026-10-24', razon: 'NO_LECTIVO' },
        { fecha: '2026-10-25', razon: 'NO_LECTIVO' },
      ],
    })
    await elegirEstudiante()
    expect(await screen.findByText('Este estudiante no tiene justificaciones.')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Registrar justificación' }))
    const dialogo = screen.getByRole('dialog', { name: 'Registrar justificación' })
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar' }))
    expect(within(dialogo).getByRole('alert')).toHaveTextContent('Elige qué justifica')
    expect(justificar).not.toHaveBeenCalled()

    await userEvent.click(within(dialogo).getByRole('radio', { name: 'Falta' }))
    const desde = within(dialogo).getByLabelText('Desde')
    const hasta = within(dialogo).getByLabelText('Hasta')
    await userEvent.clear(desde)
    await userEvent.type(desde, '2026-10-23')
    await userEvent.clear(hasta)
    await userEvent.type(hasta, '2026-10-26')
    await userEvent.type(within(dialogo).getByLabelText('Referencia'), 'Oficio 45')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar' }))

    expect(justificar.mock.calls[0]![1]).toEqual({
      estudiante_id: 'e-1',
      fechas: ['2026-10-23', '2026-10-24', '2026-10-25', '2026-10-26'],
      alcance: 'FALTA',
      referencia: 'Oficio 45',
    })
    const aviso = await screen.findByText(/Justificación registrada para 2 día/)
    expect(aviso.closest('[role="status"]')).toHaveTextContent('sin clases')
  })

  test('lista las justificaciones y anula una activa con motivo', async () => {
    vi.spyOn(servicioCorrecciones, 'justificaciones').mockResolvedValue([
      JUSTIFICACION,
      {
        ...JUSTIFICACION,
        id: 'j-2',
        estado: 'ANULADA',
        anulada_en: '2026-10-20T16:00:00Z',
        motivo_anulacion: 'Error',
      },
    ])
    const anular = vi.spyOn(servicioCorrecciones, 'anularJustificacion').mockResolvedValue({
      justificacion: { ...JUSTIFICACION, estado: 'ANULADA' },
      omitidas: [],
    })
    await elegirEstudiante()

    const botones = await screen.findAllByRole('button', { name: 'Anular' })
    expect(botones).toHaveLength(1)
    expect(screen.getByText('Anulada')).toBeInTheDocument()

    await userEvent.click(botones[0]!)
    const dialogo = screen.getByRole('dialog', { name: 'Anular la justificación' })
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Registrada por error')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Anular justificación' }))
    expect(anular).toHaveBeenCalledWith(expect.any(String), 'j-1', 'Registrada por error')
    expect(await screen.findByText('Justificación anulada.')).toBeInTheDocument()
  })
})

describe('Justificaciones con el estudiante ya elegido (N-178)', () => {
  test('llega desde la ficha con «?estudiante=»', async () => {
    vi.spyOn(servicioEstudiantes, 'obtener').mockResolvedValue({
      id: 'e-9',
      codigo: 'EST-000009',
      apellidos: 'Zapata',
      nombres: 'Elena',
      aula: null,
      proxima_aula: null,
      fecha_nacimiento: null,
      documento: null,
      creado_en: null,
      documentos: null,
      asignaciones: null,
      casos_abiertos: 0,
    })
    const lista = vi.spyOn(servicioCorrecciones, 'justificaciones').mockResolvedValue([])
    renderizarAutenticado(
      <JustificacionesPage />,
      undefined,
      '/asistencia/justificaciones?estudiante=e-9',
    )
    expect(await screen.findByText('Zapata, Elena')).toBeInTheDocument()
    expect(lista.mock.calls[0]![0]).toBe('e-9')
  })
})
