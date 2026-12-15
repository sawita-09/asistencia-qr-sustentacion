import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'

import { ErrorApi } from '../../services/api'
import { servicioEstudiantes } from '../../services/estudiantes'
import type { MesEstudiante } from '../../types/estudiantes'
import { moverMes } from '../familia/presentacion'
import { hoyIso } from '../organizacion/formato'
import { CalendarioEstudiante } from './CalendarioEstudiante'

// Datos ficticios.
const hoy = hoyIso()
const MES = `${hoy.slice(0, 7)}-01`
const DIA_2 = `${hoy.slice(0, 7)}-02`
const ANIO = Number(hoy.slice(0, 4))
const CONTEO = {
  puntuales: 1,
  tardanzas: 0,
  tardanzas_justificadas: 0,
  faltas: 0,
  justificadas: 0,
  pendientes: 0,
  porcentaje: 100,
}

function mesCon(dias: MesEstudiante['dias'], mes = MES): MesEstudiante {
  return {
    estudiante: { id: 'est-1', codigo: 'EST-000001', apellidos: 'Quispe Rojas', nombres: 'Ana' },
    aula: '1.º A',
    // Un año amplio para poder ir y volver de mes en cualquier fecha en que corra la prueba.
    anio: { anio: ANIO, inicio: `${ANIO - 1}-01-01`, fin: `${ANIO + 1}-12-31` },
    mes,
    dias,
    resumen_mes: CONTEO,
    resumen_anio: CONTEO,
  }
}

afterEach(() => vi.restoreAllMocks())

test('muestra el mes día por día y el detalle del día que se toca (N-230)', async () => {
  const mes = vi.spyOn(servicioEstudiantes, 'mes').mockResolvedValue(
    mesCon([
      {
        fecha: MES,
        estado: 'PUNTUAL',
        hora_ingreso: '07:40',
        hora_salida: '13:30',
        movimientos: [{ tipo: 'SALIDA_TEMPORAL', hora: '10:00' }],
      },
      { fecha: DIA_2, estado: 'FALTA' },
    ]),
  )
  render(<CalendarioEstudiante estudianteId="est-1" />)

  const calendario = await screen.findByRole('grid', { name: /Asistencia de/ })
  expect(mes).toHaveBeenCalledWith('est-1', MES, expect.anything())
  expect(within(calendario).getByRole('gridcell', { name: /: Falta$/ })).toBeInTheDocument()

  await userEvent.click(within(calendario).getByRole('gridcell', { name: /Llegó 07:40/ }))
  const detalle = screen.getByRole('region', { name: 'Detalle del día' })
  expect(within(detalle).getByText('Llegó 07:40 · Puntual')).toBeInTheDocument()
  expect(within(detalle).getByText('Salida: 13:30')).toBeInTheDocument()
  expect(within(detalle).getByText('Salida temporal: 10:00')).toBeInTheDocument()
})

test('al tutor, un día en otra aula le llega sin detalle y así se muestra', async () => {
  vi.spyOn(servicioEstudiantes, 'mes').mockResolvedValue(
    mesCon([
      { fecha: MES, estado: 'PUNTUAL', hora_ingreso: '07:40' },
      { fecha: DIA_2, estado: 'OTRA_AULA' },
    ]),
  )
  render(<CalendarioEstudiante estudianteId="est-1" />)

  const celda = await screen.findByRole('gridcell', { name: /: En otra aula$/ })
  expect(screen.getByText('Borde punteado: en otra aula')).toBeInTheDocument()
  await userEvent.click(celda)
  expect(
    within(screen.getByRole('region', { name: 'Detalle del día' })).getByText(
      /estuvo en otra aula/,
    ),
  ).toBeInTheDocument()
})

test('cambia de mes con las flechas', async () => {
  const anterior = moverMes(MES, -1)
  const mes = vi
    .spyOn(servicioEstudiantes, 'mes')
    .mockImplementation(async (_id, pedido) =>
      mesCon([{ fecha: pedido, estado: 'SIN_CLASES' }], pedido),
    )
  render(<CalendarioEstudiante estudianteId="est-1" />)

  await userEvent.click(await screen.findByRole('button', { name: 'Mes anterior' }))
  expect(mes).toHaveBeenLastCalledWith('est-1', anterior, expect.anything())
  expect(await screen.findByRole('gridcell', { name: /: Sin clases$/ })).toBeInTheDocument()
})

test('si el servidor no lo permite, dice por qué', async () => {
  vi.spyOn(servicioEstudiantes, 'mes').mockRejectedValue(
    new ErrorApi({
      tipo: 'http',
      estado: 422,
      codigo: 'fuera_del_anio',
      mensaje: 'Solo se consulta el año escolar actual.',
    }),
  )
  render(<CalendarioEstudiante estudianteId="est-1" />)
  expect(await screen.findByText('Solo se consulta el año escolar actual.')).toBeInTheDocument()
})

test('en vacaciones (enero) muestra el último mes del año escolar que terminó', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-01-15T15:00:00Z'))
  try {
    const mes = vi.spyOn(servicioEstudiantes, 'mes').mockImplementation(async (_id, pedido) => {
      if (pedido > '2026-12-01')
        throw new ErrorApi({
          tipo: 'http',
          estado: 422,
          codigo: 'fuera_del_anio',
          mensaje: 'Solo se consulta el año escolar actual.',
        })
      return {
        ...mesCon(
          [
            { fecha: `${pedido.slice(0, 8)}18`, estado: 'PUNTUAL', hora_ingreso: '07:40' },
            { fecha: `${pedido.slice(0, 8)}31`, estado: 'SIN_CLASES' },
          ],
          pedido,
        ),
        anio: { anio: 2026, inicio: '2026-03-01', fin: '2026-12-31' },
      }
    })
    render(<CalendarioEstudiante estudianteId="est-1" />)

    expect(await screen.findByText(/Qué pasó cada día de diciembre de 2026/)).toBeInTheDocument()
    expect(mes).toHaveBeenNthCalledWith(1, 'est-1', '2027-01-01', expect.anything())
    expect(mes).toHaveBeenNthCalledWith(2, 'est-1', '2026-12-01', expect.anything())
    expect(screen.queryByText('Solo se consulta el año escolar actual.')).toBeNull()
    // No se puede ir a enero, pero sí volver a noviembre.
    expect(screen.getByRole('button', { name: 'Mes siguiente' })).toBeDisabled()
    // El detalle abierto es el último día del año.
    expect(screen.getByRole('region', { name: 'Detalle del día' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Mes anterior' }))
    expect(mes).toHaveBeenLastCalledWith('est-1', '2026-11-01', expect.anything())
    expect(await screen.findByText(/Qué pasó cada día de noviembre de 2026/)).toBeInTheDocument()
  } finally {
    vi.useRealTimers()
  }
})
