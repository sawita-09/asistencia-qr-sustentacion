import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { servicioCorrecciones } from '../../services/correcciones'
import { servicioEstudiantes } from '../../services/estudiantes'
import type { Suspension } from '../../types/correcciones'
import type { CuentaActual } from '../../types/acceso'
import { hoyIso } from '../organizacion/formato'
import { ADMIN, renderizarAutenticado } from '../organizacion/pruebas'
import { SuspensionesPage } from './SuspensionesPage'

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

// Fechas relativas a hoy: la suspensión está vigente cuando corre la prueba.
const HOY = hoyIso()
const EN_5 = new Date(Date.parse(`${HOY}T12:00:00Z`) + 5 * 86_400_000).toISOString().slice(0, 10)

const SUSPENSION: Suspension = {
  id: 's-1',
  estudiante_id: 'e-1',
  desde: HOY,
  hasta: EN_5,
  hasta_efectivo: EN_5,
  referencia: 'Resolución 12-2026',
  motivo: 'Falta grave',
  creada_en: '2026-10-20T15:00:00Z',
  creada_por: 'Nombre Apellido',
  levantada_desde: null,
  levantada_en: null,
  motivo_levantamiento: null,
  excepciones: [],
}

async function elegirEstudiante(cuenta: CuentaActual = ADMIN) {
  vi.spyOn(servicioEstudiantes, 'buscar').mockResolvedValue({
    total: 1,
    limite: 8,
    desplazamiento: 0,
    fecha: HOY,
    filas: [ESTUDIANTE],
  })
  renderizarAutenticado(<SuspensionesPage />, cuenta)
  await userEvent.type(screen.getByLabelText('Estudiante'), 'qui')
  await userEvent.click(await screen.findByRole('button', { name: /Quispe, Ana/ }))
}

afterEach(() => vi.restoreAllMocks())

describe('SuspensionesPage', () => {
  test('el auxiliar registra una suspensión y se le avisa del caso en revisión', async () => {
    vi.spyOn(servicioCorrecciones, 'suspensiones').mockResolvedValue([])
    const suspender = vi.spyOn(servicioCorrecciones, 'suspender').mockResolvedValue({
      suspension: SUSPENSION,
      caso_revision_id: 'caso-1',
    })
    await elegirEstudiante({ ...ADMIN, roles: ['AUXILIAR'] })

    await userEvent.click(await screen.findByRole('button', { name: 'Registrar suspensión' }))
    const dialogo = screen.getByRole('dialog', { name: 'Registrar suspensión' })
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar' }))
    expect(within(dialogo).getByRole('alert')).toHaveTextContent('Indica la referencia')
    expect(suspender).not.toHaveBeenCalled()

    await userEvent.type(within(dialogo).getByLabelText('Referencia'), 'Resolución 12-2026')
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Falta grave')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar' }))

    expect(suspender.mock.calls[0]![1]).toEqual({
      estudiante_id: 'e-1',
      desde: HOY,
      hasta: HOY,
      referencia: 'Resolución 12-2026',
      motivo: 'Falta grave',
    })
    expect(await screen.findByText(/se abrió un caso en revisión/)).toBeInTheDocument()
  })

  test('el auxiliar no ve las acciones del administrador', async () => {
    vi.spyOn(servicioCorrecciones, 'suspensiones').mockResolvedValue([SUSPENSION])
    await elegirEstudiante({ ...ADMIN, roles: ['AUXILIAR'] })
    expect(await screen.findByText('Vigente')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Levantar' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Autorizar excepción' })).toBeNull()
  })

  test('el administrador levanta la suspensión desde una fecha, con motivo', async () => {
    vi.spyOn(servicioCorrecciones, 'suspensiones').mockResolvedValue([SUSPENSION])
    const levantar = vi.spyOn(servicioCorrecciones, 'levantarSuspension').mockResolvedValue({
      suspension: { ...SUSPENSION, levantada_desde: HOY },
    })
    await elegirEstudiante()

    await userEvent.click(await screen.findByRole('button', { name: 'Levantar' }))
    const dialogo = screen.getByRole('dialog', { name: 'Levantar la suspensión' })
    expect(within(dialogo).getByLabelText('Deja de regir desde')).toHaveValue(HOY)
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Apelación aceptada')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Levantar' }))

    expect(levantar).toHaveBeenCalledWith(expect.any(String), 's-1', HOY, 'Apelación aceptada')
    expect(await screen.findByText('Suspensión levantada.')).toBeInTheDocument()
  })
})

describe('Suspensiones con el estudiante ya elegido (N-178)', () => {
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
    const lista = vi.spyOn(servicioCorrecciones, 'suspensiones').mockResolvedValue([])
    renderizarAutenticado(
      <SuspensionesPage />,
      undefined,
      '/asistencia/suspensiones?estudiante=e-9',
    )
    expect(await screen.findByText('Zapata, Elena')).toBeInTheDocument()
    expect(lista.mock.calls[0]![0]).toBe('e-9')
  })
})
