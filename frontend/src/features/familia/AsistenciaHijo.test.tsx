import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ErrorApi } from '../../services/api'
import { servicioFamilia } from '../../services/familia'
import type { CuentaActual } from '../../types/acceso'
import type { Conteo, DiaFamilia, MesFamilia } from '../../types/familia'
import { hoyIso } from '../organizacion/formato'
import { ADMIN, renderizarAutenticado } from '../organizacion/pruebas'
import { AsistenciaHijoPage } from './AsistenciaHijoPage'
import { moverMes } from './presentacion'
import { MiFamiliaPage } from './MiFamiliaPage'

const FAMILIA: CuentaActual = { ...ADMIN, tipo: 'FAMILIA', roles: [], apoderado: true }
const HOY = hoyIso()
const MES = `${HOY.slice(0, 7)}-01`
const CONTEO: Conteo = {
  puntuales: 10,
  tardanzas: 1,
  tardanzas_justificadas: 0,
  faltas: 1,
  justificadas: 1,
  pendientes: 0,
  porcentaje: 91.7,
}

function diasDelMes(): DiaFamilia[] {
  const [a, m] = MES.split('-').map(Number)
  const total = new Date(Date.UTC(a!, m!, 0)).getUTCDate()
  return Array.from({ length: total }, (_, n) => {
    const fecha = `${MES.slice(0, 8)}${String(n + 1).padStart(2, '0')}`
    if (fecha === HOY)
      return {
        fecha,
        estado: 'PUNTUAL',
        cierre_pendiente: false,
        hora_ingreso: '07:42',
        hora_salida: '13:30',
        justificacion: null,
        movimientos: [
          { tipo: 'SALIDA_TEMPORAL', hora: '10:00' },
          { tipo: 'RETORNO', hora: '10:40' },
        ],
      }
    return { fecha, estado: fecha > HOY ? 'FUTURO' : 'SIN_CLASES' }
  })
}

const MES_DATOS: MesFamilia = {
  estudiante: { id: 'e-1', codigo: 'EST-000001', apellidos: 'Quispe', nombres: 'Ana' },
  aula: '1.º A',
  anio: { anio: Number(HOY.slice(0, 4)), inicio: MES, fin: `${HOY.slice(0, 4)}-12-30` },
  mes: MES,
  dias: diasDelMes(),
  resumen_mes: CONTEO,
  resumen_anio: CONTEO,
}

function renderizar() {
  renderizarAutenticado(
    <Routes>
      <Route path="/familia/estudiantes/:id" element={<AsistenciaHijoPage />} />
    </Routes>,
    FAMILIA,
    '/familia/estudiantes/e-1',
  )
}

afterEach(() => vi.restoreAllMocks())

describe('AsistenciaHijoPage', () => {
  test('muestra el calendario del mes y el detalle de hoy con sus movimientos (N-133)', async () => {
    const mes = vi.spyOn(servicioFamilia, 'mes').mockResolvedValue(MES_DATOS)
    renderizar()

    expect(await screen.findByRole('heading', { name: 'Quispe, Ana' })).toBeInTheDocument()
    expect(mes).toHaveBeenCalledWith('e-1', MES, expect.anything())
    const detalle = screen.getByRole('region', { name: 'Detalle del día' })
    expect(detalle).toHaveTextContent('Llegó 07:42 · Puntual')
    expect(detalle).toHaveTextContent('Salida: 13:30')
    expect(within(detalle).getByRole('list', { name: 'Movimientos' })).toHaveTextContent(
      'Salida temporal: 10:00Retorno: 10:40',
    )
    expect(screen.getByRole('region', { name: /hasta hoy/ })).toHaveTextContent(
      'Asistencia: 91.7 %',
    )
    expect(screen.getByText(/El registro oficial es el reporte mensual/)).toBeInTheDocument()
    // El año empieza este mes: no se puede retroceder.
    expect(screen.getByRole('button', { name: 'Mes anterior' })).toBeDisabled()
  })

  test('un aviso al celular abre el mes y el día del aviso (N-161)', async () => {
    const pasado = `${moverMes(MES, -1).slice(0, 7)}-15`
    const mes = vi.spyOn(servicioFamilia, 'mes').mockResolvedValue(MES_DATOS)
    renderizarAutenticado(
      <Routes>
        <Route path="/familia/estudiantes/:id" element={<AsistenciaHijoPage />} />
      </Routes>,
      FAMILIA,
      `/familia/estudiantes/e-1?fecha=${pasado}`,
    )
    await screen.findByRole('heading', { name: 'Quispe, Ana' })
    expect(mes).toHaveBeenCalledWith('e-1', `${pasado.slice(0, 7)}-01`, expect.anything())
  })

  test('una fecha inválida o futura en la dirección se ignora', async () => {
    const mes = vi.spyOn(servicioFamilia, 'mes').mockResolvedValue(MES_DATOS)
    renderizarAutenticado(
      <Routes>
        <Route path="/familia/estudiantes/:id" element={<AsistenciaHijoPage />} />
      </Routes>,
      FAMILIA,
      `/familia/estudiantes/e-1?fecha=${Number(HOY.slice(0, 4)) + 1}-01-01`,
    )
    await screen.findByRole('heading', { name: 'Quispe, Ana' })
    expect(mes).toHaveBeenCalledWith('e-1', MES, expect.anything())
  })

  test('al tocar otro día se ve su detalle', async () => {
    vi.spyOn(servicioFamilia, 'mes').mockResolvedValue(MES_DATOS)
    renderizar()
    await screen.findByRole('heading', { name: 'Quispe, Ana' })
    const otro = screen
      .getAllByRole('gridcell')
      .find((c) => !c.getAttribute('aria-label')?.includes('Puntual'))!
    await userEvent.click(otro)
    expect(otro).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('region', { name: 'Detalle del día' })).not.toHaveTextContent(
      'Llegó 07:42',
    )
  })

  test('un estudiante ajeno o revocado muestra el error del servidor', async () => {
    vi.spyOn(servicioFamilia, 'mes').mockRejectedValue(
      new ErrorApi({
        tipo: 'http',
        estado: 404,
        codigo: 'estudiante_no_encontrado',
        mensaje: 'El estudiante no existe.',
      }),
    )
    renderizar()
    expect(await screen.findByText('El estudiante no existe.')).toBeInTheDocument()
  })
})

describe('AsistenciaHijoPage en vacaciones', () => {
  test('en enero muestra el último mes del año escolar que terminó', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-01-15T15:00:00Z'))
    try {
      const mes = vi.spyOn(servicioFamilia, 'mes').mockImplementation(async (_id, pedido) => {
        if (pedido > '2026-12-01')
          throw new ErrorApi({
            tipo: 'http',
            estado: 422,
            codigo: 'fuera_del_anio',
            mensaje: 'Solo se consulta el año escolar actual.',
          })
        return {
          ...MES_DATOS,
          anio: { anio: 2026, inicio: '2026-03-01', fin: '2026-12-31' },
          mes: pedido,
          dias: [
            { fecha: '2026-12-18', estado: 'FALTA' },
            { fecha: '2026-12-31', estado: 'SIN_CLASES' },
          ],
        }
      })
      renderizar()

      expect(await screen.findByRole('heading', { name: 'Quispe, Ana' })).toBeInTheDocument()
      expect(mes).toHaveBeenNthCalledWith(1, 'e-1', '2027-01-01', expect.anything())
      expect(mes).toHaveBeenLastCalledWith('e-1', '2026-12-01', expect.anything())
      expect(
        screen.getByRole('region', { name: 'Resumen de diciembre de 2026' }),
      ).toBeInTheDocument()
      expect(screen.queryByText('Solo se consulta el año escolar actual.')).toBeNull()
      expect(screen.getByRole('button', { name: 'Mes siguiente' })).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Mes anterior' })).toBeEnabled()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('MiFamiliaPage: hijos de hoy (N-141)', () => {
  test('cada hijo aprobado muestra su estado de hoy y lleva a su asistencia', async () => {
    vi.spyOn(servicioFamilia, 'resumen').mockResolvedValue({ apoderado: null, solicitudes: [] })
    vi.spyOn(servicioFamilia, 'estudiantes').mockResolvedValue([
      {
        id: 'e-1',
        codigo: 'EST-000001',
        apellidos: 'Quispe',
        nombres: 'Ana',
        parentesco: 'MADRE',
        parentesco_otro: null,
        aula: '1.º A',
        hoy: { fecha: HOY, estado: 'SIN_REGISTRO', cierre_pendiente: true },
      },
    ])
    renderizarAutenticado(<MiFamiliaPage />, FAMILIA, '/familia')

    const hijos = await screen.findByRole('list', { name: 'Mis hijos' })
    expect(hijos).toHaveTextContent('Aún sin registro')
    expect(within(hijos).getByRole('link')).toHaveAttribute('href', '/familia/estudiantes/e-1')
  })
})
