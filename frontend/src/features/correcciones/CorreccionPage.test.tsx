import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { servicioAsistencia } from '../../services/asistencia'
import { servicioCorrecciones } from '../../services/correcciones'
import { servicioOrganizacion } from '../../services/organizacion'
import { servicioEstudiantes } from '../../services/estudiantes'
import type { FilaRelacion } from '../../types/asistencia'
import type { DiaEstudiante } from '../../types/correcciones'
import { ANIO_2026, AULA_1A, renderizarAutenticado } from '../organizacion/pruebas'
import { CorreccionPage } from './CorreccionPage'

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

const HECHO = {
  id: 'h-ingreso',
  tipo: 'INGRESO',
  origen: 'MANUAL' as const,
  fecha: '2026-10-20',
  hora_observada: '07:20:00',
  registrada_en: '2026-10-20T12:20:00Z',
  clasificacion: 'PUNTUAL' as const,
  motivo_codigo: null,
  nota: null,
  motivo: null,
  aula_id: 'a',
  aula: '1.º A',
  anulado_en: null,
  motivo_anulacion: null,
  relacionado_id: null,
}

function dia(cambios: Partial<DiaEstudiante> = {}): DiaEstudiante {
  return {
    fecha: '2026-10-20',
    estudiante: ESTUDIANTE,
    lectivo: true,
    con_asignacion: true,
    cerrado: false,
    estado: null,
    hechos: [],
    regularizaciones: [],
    justificaciones: [],
    ...cambios,
  }
}

async function elegirEstudiante() {
  vi.spyOn(servicioEstudiantes, 'buscar').mockResolvedValue({
    total: 1,
    limite: 8,
    desplazamiento: 0,
    fecha: '2026-10-20',
    filas: [ESTUDIANTE],
  })
  renderizarAutenticado(<CorreccionPage />)
  await userEvent.type(screen.getByLabelText('Estudiante'), 'qui')
  await userEvent.click(await screen.findByRole('button', { name: /Quispe, Ana/ }))
}

afterEach(() => vi.restoreAllMocks())

describe('CorreccionPage', () => {
  test('un ingreso leído sin conexión se marca con la hora del equipo (N-196)', async () => {
    vi.spyOn(servicioCorrecciones, 'dia').mockResolvedValue(
      dia({
        hechos: [
          {
            ...HECHO,
            origen: 'QR' as never,
            diferido: true,
            hora_dispositivo: '2026-10-20T12:20:00Z',
          },
        ],
      }),
    )
    await elegirEstudiante()
    expect(await screen.findByText('Sin conexión')).toBeInTheDocument()
    expect(screen.getByText(/hora del equipo/)).toBeInTheDocument()
  })

  test('regularizar exige elegir la clasificación (nada preseleccionado) y el fundamento', async () => {
    vi.spyOn(servicioCorrecciones, 'dia').mockResolvedValue(dia())
    const regularizar = vi.spyOn(servicioCorrecciones, 'regularizar').mockResolvedValue(dia())
    await elegirEstudiante()

    expect(await screen.findByText('Sin ingreso registrado')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Corregir el día' }))
    const dialogo = screen.getByRole('dialog', { name: 'Corregir el día' })
    for (const radio of within(dialogo).getAllByRole('radio')) {
      expect(radio).not.toBeChecked()
    }

    await userEvent.click(within(dialogo).getByRole('button', { name: 'Corregir el día' }))
    expect(within(dialogo).getByText('Elige la clasificación.')).toBeInTheDocument()

    await userEvent.click(within(dialogo).getByRole('radio', { name: 'Falta (F)' }))
    await userEvent.type(within(dialogo).getByLabelText('Fundamento'), 'Lista de clase')
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'No vino')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Corregir el día' }))

    expect(regularizar).toHaveBeenCalledOnce()
    expect(regularizar.mock.calls[0]![1]).toEqual({
      estudiante_id: 'e-1',
      fecha: expect.any(String),
      clasificacion: 'FALTA',
      motivo: 'No vino',
      fundamento: 'Lista de clase',
    })
    expect(await screen.findByText('Día corregido.')).toBeInTheDocument()
  })

  test('con ingreso vigente se ofrece anularlo y se advierte que su salida también se anula', async () => {
    const salida = {
      ...HECHO,
      id: 'h-salida',
      tipo: 'SALIDA_MANUAL',
      clasificacion: null,
      hora_observada: '11:05:00',
      motivo: 'Cita médica',
      relacionado_id: 'h-ingreso',
    }
    vi.spyOn(servicioCorrecciones, 'dia').mockResolvedValue(
      dia({
        hechos: [HECHO, salida],
        estado: {
          resultado_base: 'PUNTUAL',
          origen: 'MANUAL',
          clasificacion_final: 'PUNTUAL',
          hecho_id: 'h-ingreso',
          cierre_id: null,
          regularizacion_id: null,
          justificacion_id: null,
        },
      }),
    )
    const anular = vi.spyOn(servicioCorrecciones, 'anularIngreso').mockResolvedValue(dia())
    await elegirEstudiante()

    await userEvent.click(await screen.findByRole('button', { name: 'Anular el ingreso' }))
    expect(screen.queryByRole('button', { name: 'Confirmar presencia sin hora' })).toBeNull()
    const dialogo = screen.getByRole('dialog', { name: 'Anular el ingreso' })
    expect(dialogo).toHaveTextContent('También se anulará su salida manual de las 11:05.')

    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Se registró al hermano')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Anular ingreso' }))
    expect(anular).toHaveBeenCalledWith(expect.any(String), 'h-ingreso', 'Se registró al hermano')
  })

  test('un día sin clases no ofrece correcciones', async () => {
    vi.spyOn(servicioCorrecciones, 'dia').mockResolvedValue(dia({ lectivo: false }))
    await elegirEstudiante()
    expect(await screen.findByText('Ese día no hubo clases para su aula.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Corregir el día' })).toBeNull()
  })
})

describe('Corregir asistencia con el estudiante ya elegido (N-178)', () => {
  test('desde la ficha o la relación diaria llega con el estudiante y la fecha', async () => {
    vi.spyOn(servicioEstudiantes, 'obtener').mockResolvedValue({
      ...ESTUDIANTE,
      creado_en: null,
      documentos: null,
      asignaciones: null,
      casos_abiertos: 0,
    })
    const consulta = vi
      .spyOn(servicioCorrecciones, 'dia')
      .mockResolvedValue(dia({ fecha: '2026-10-15' }))
    renderizarAutenticado(
      <CorreccionPage />,
      undefined,
      '/asistencia/correccion?estudiante=e-1&fecha=2026-10-15',
    )
    expect(await screen.findByRole('heading', { name: 'Corregir asistencia' })).toBeInTheDocument()
    expect(await screen.findByText('Quispe, Ana')).toBeInTheDocument()
    expect(screen.getByLabelText('Fecha')).toHaveValue('2026-10-15')
    expect(consulta.mock.calls[0]!.slice(0, 2)).toEqual(['e-1', '2026-10-15'])
  })
})

const FILA: FilaRelacion = {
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
}

describe('CorreccionPage: abre con la lista del día (W16)', () => {
  function conLista() {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
    return vi.spyOn(servicioAsistencia, 'relacion').mockResolvedValue({
      fecha: '2026-10-20',
      generado_en: '2026-10-20T15:00:00Z',
      aulas: [],
      filas: [
        FILA,
        { ...FILA, estudiante_id: 'e-2', apellidos: 'Rojas', nombres: 'Juan', estado: 'PUNTUAL' },
        { ...FILA, estudiante_id: 'e-3', apellidos: 'Soto', nombres: 'Eva', estado: 'SIN_INGRESO' },
      ],
    })
  }

  test('muestra primero a quienes hay que revisar y se filtra por aula y por estado', async () => {
    const relacion = conLista()
    const usuario = userEvent.setup()
    renderizarAutenticado(<CorreccionPage />)

    const lista = await screen.findByRole('list', { name: 'Lista del día' })
    expect(within(lista).getByText('Quispe, Ana')).toBeInTheDocument()
    expect(within(lista).getByText('Soto, Eva')).toBeInTheDocument()
    expect(within(lista).queryByText('Rojas, Juan')).toBeNull()
    const estados = screen.getByRole('group', { name: 'Estado' })
    expect(within(estados).getByRole('button', { name: 'Por revisar 2' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    // Solo la falta (o la tardanza) se justifica; todos se pueden corregir.
    expect(screen.getByRole('button', { name: 'Justificar: Quispe, Ana' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Justificar: Soto, Eva' })).toBeNull()

    await usuario.click(within(estados).getByRole('button', { name: 'Todos 3' }))
    expect(within(lista).getByText('Rojas, Juan')).toBeInTheDocument()

    await usuario.selectOptions(
      await screen.findByLabelText('Aula o grado'),
      await screen.findByRole('option', { name: 'Aula 1.º A' }),
    )
    expect(relacion).toHaveBeenLastCalledWith(
      expect.objectContaining({ aula_id: AULA_1A.id }),
      expect.anything(),
    )
  })

  test('«Justificar» abre el registro con la fecha de la lista', async () => {
    conLista()
    vi.spyOn(servicioCorrecciones, 'justificaciones').mockResolvedValue([])
    const usuario = userEvent.setup()
    renderizarAutenticado(<CorreccionPage />, undefined, '/asistencia/correccion?fecha=2026-10-20')

    await usuario.click(await screen.findByRole('button', { name: 'Justificar: Quispe, Ana' }))

    const dialogo = await screen.findByRole('dialog', { name: 'Registrar justificación' })
    expect(within(dialogo).getByLabelText('Desde')).toHaveValue('2026-10-20')
    expect(within(dialogo).getByLabelText('Hasta')).toHaveValue('2026-10-20')
  })

  test('«Corregir» abre el día del estudiante y «Volver a la lista» regresa', async () => {
    conLista()
    vi.spyOn(servicioEstudiantes, 'obtener').mockResolvedValue({
      ...ESTUDIANTE,
      creado_en: null,
      documentos: null,
      asignaciones: null,
      casos_abiertos: 0,
    })
    const consultaDia = vi.spyOn(servicioCorrecciones, 'dia').mockResolvedValue(dia())
    const usuario = userEvent.setup()
    renderizarAutenticado(<CorreccionPage />, undefined, '/asistencia/correccion?fecha=2026-10-20')

    await usuario.click(await screen.findByRole('button', { name: 'Corregir: Quispe, Ana' }))

    expect(await screen.findByText('Quispe, Ana')).toBeInTheDocument()
    expect(await screen.findByText('Registros del día')).toBeInTheDocument()
    expect(consultaDia).toHaveBeenLastCalledWith('e-1', '2026-10-20', expect.anything())

    await usuario.click(screen.getByRole('button', { name: 'Volver a la lista' }))
    expect(await screen.findByRole('list', { name: 'Lista del día' })).toBeInTheDocument()
  })
})
