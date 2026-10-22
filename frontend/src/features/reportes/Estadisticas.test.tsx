import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { servicioEstudiantes } from '../../services/estudiantes'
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

  test('tarjetas, barras por grado y anillo con cifras', async () => {
    vi.spyOn(servicioReportes, 'estadisticas').mockResolvedValue({
      desde: '2026-09-01',
      hasta: '2026-09-30',
      alcance: 'SECUNDARIA',
      total: C,
      grados: [
        { ...C, grado: 1 },
        { ...C, grado: 2, porcentaje: 91 },
      ],
      aulas: [],
      estudiantes: null,
    })
    renderizarAutenticado(<EstadisticasPage />)

    const resumen = within(await screen.findByRole('region', { name: 'Resumen del periodo' }))
    // Tardanzas = T + U; las J van aparte de las faltas.
    expect(resumen.getByText('Tardanzas').closest('div')?.parentElement).toHaveTextContent('2')
    expect(resumen.getByText('Además, 3 falta(s) justificada(s) (J)')).toBeInTheDocument()
    const barras = within(screen.getByRole('region', { name: 'Asistencia por grado' }))
    expect(barras.getByText('2.º grado')).toBeInTheDocument()
    expect(barras.getByText('91,0 %')).toBeInTheDocument()
    expect(
      screen.getByRole('img', { name: /Puntuales: 8, Tardanzas \(T\): 1, .*Faltas \(F\): 2/ }),
    ).toBeInTheDocument()
  })

  test('en un aula: los 3 sin faltas y los 3 con más faltas, con enlace a la ficha', async () => {
    const usuario = userEvent.setup()
    const est = (id: string, apellidos: string, cambios: Partial<Conteo>) => ({
      ...C,
      faltas: 0,
      tardanzas: 0,
      tardanzas_justificadas: 0,
      porcentaje: 100,
      ...cambios,
      estudiante_id: id,
      codigo: id,
      apellidos,
      nombres: 'Ana',
    })
    vi.spyOn(servicioReportes, 'estadisticas').mockResolvedValue({
      desde: '2026-09-01',
      hasta: '2026-09-30',
      alcance: 'AULA',
      total: C,
      grados: [],
      aulas: [],
      estudiantes: [
        est('a', 'Alva', { puntuales: 10 }),
        est('b', 'Bravo', { puntuales: 12, tardanzas: 2 }),
        est('c', 'Cano', { faltas: 3, porcentaje: 80 }),
        est('d', 'Díaz', { faltas: 5, porcentaje: 70 }),
        est('e', 'Egas', { puntuales: 12 }),
        est('f', 'Flores', { puntuales: 5 }),
      ],
    })
    renderizarAutenticado(<EstadisticasPage />)
    await usuario.selectOptions(await screen.findByLabelText('Alcance'), 'AULA')
    await usuario.selectOptions(await screen.findByLabelText('Aula'), AULA_1A.id)

    const nombres = (region: string) =>
      within(screen.getByRole('region', { name: region }))
        .getAllByRole('link')
        .map((l) => l.textContent)
    await screen.findByRole('region', { name: 'Sin faltas' })
    // Empate en puntuales: primero el de menos tardanzas.
    expect(nombres('Sin faltas')).toEqual(['Egas, Ana', 'Bravo, Ana', 'Alva, Ana'])
    expect(screen.getByText('y 1 más sin faltas.')).toBeInTheDocument()
    expect(nombres('Con más faltas')).toEqual(['Díaz, Ana', 'Cano, Ana'])
    expect(
      within(screen.getByRole('region', { name: 'Con más faltas' })).getByRole('link', {
        name: 'Díaz, Ana',
      }),
    ).toHaveAttribute('href', '/estudiantes/d')
    // La relación completa ya no se repite en barras.
    expect(screen.queryByRole('region', { name: 'Asistencia por estudiante' })).toBeNull()
  })

  test('se entra de la secundaria a un grado, a un aula y a la ficha', async () => {
    const usuario = userEvent.setup()
    const aula1b = { ...AULA_1A, id: 'aula-1b', seccion: 'B', nombre: '1.º B' }
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A, aula1b])
    const est = vi.spyOn(servicioReportes, 'estadisticas').mockImplementation(async (f) => ({
      desde: f.desde,
      hasta: f.hasta,
      alcance: f.alcance,
      total: C,
      grados: [
        { ...C, grado: 1 },
        { ...C, grado: 2 },
      ],
      aulas: [
        { ...C, aula_id: AULA_1A.id, aula: '1.º A' },
        { ...C, aula_id: 'aula-1b', aula: '1.º B' },
      ],
      estudiantes:
        f.alcance === 'AULA'
          ? [{ ...C, estudiante_id: 'est-9', codigo: 'EST-9', apellidos: 'Rojas', nombres: 'Luz' }]
          : null,
    }))
    renderizarAutenticado(<EstadisticasPage />)

    const porGrado = within(
      await screen.findByRole('region', { name: 'Resumen comparativo por grado' }),
    )
    await usuario.click(porGrado.getByRole('link', { name: '1.º grado' }))
    expect(est).toHaveBeenLastCalledWith(
      expect.objectContaining({ alcance: 'GRADO', grado: 1 }),
      expect.anything(),
    )
    const ruta = within(screen.getByRole('navigation', { name: 'Ruta' }))
    expect(ruta.getByText('1.º grado')).toHaveAttribute('aria-current', 'page')

    // Una tarjeta con su anillo por cada aula del grado.
    const aulas = within(await screen.findByRole('region', { name: 'Aulas de 1.º grado' }))
    expect(aulas.getAllByRole('img', { name: /Distribución de registros/ })).toHaveLength(2)
    await usuario.click(aulas.getByRole('link', { name: /1\.º B/ }))
    expect(est).toHaveBeenLastCalledWith(
      expect.objectContaining({ alcance: 'AULA', aula_id: 'aula-1b' }),
      expect.anything(),
    )
    expect(ruta.getByRole('link', { name: '1.º grado' })).toBeInTheDocument()
    expect(ruta.getByText('1.º B')).toHaveAttribute('aria-current', 'page')

    const detalle = within(await screen.findByRole('region', { name: 'Detalle por estudiante' }))
    expect(detalle.getByRole('link', { name: 'Rojas, Luz' })).toHaveAttribute(
      'href',
      '/estudiantes/est-9',
    )
  })

  test('en un aula salen todos sus estudiantes en orden alfabético, con o sin registros', async () => {
    const usuario = userEvent.setup()
    const persona = (id: string, apellidos: string) => ({
      id,
      codigo: id,
      apellidos,
      nombres: 'Ana',
      aula: null,
      proxima_aula: null,
      fecha_nacimiento: null,
      documento: null,
    })
    const buscar = vi.spyOn(servicioEstudiantes, 'buscar').mockResolvedValue({
      total: 3,
      limite: 100,
      desplazamiento: 0,
      fecha: '2026-09-30',
      filas: [persona('z', 'Zapata'), persona('a', 'Álvarez'), persona('r', 'Rojas')],
    })
    vi.spyOn(servicioReportes, 'estadisticas').mockResolvedValue({
      desde: '2026-09-01',
      hasta: '2026-09-30',
      alcance: 'AULA',
      total: C,
      grados: [],
      aulas: [],
      estudiantes: [{ ...C, estudiante_id: 'r', codigo: 'r', apellidos: 'Rojas', nombres: 'Ana' }],
    })
    renderizarAutenticado(<EstadisticasPage />)
    await usuario.selectOptions(await screen.findByLabelText('Alcance'), 'AULA')
    await usuario.selectOptions(await screen.findByLabelText('Aula'), AULA_1A.id)

    const detalle = within(await screen.findByRole('region', { name: 'Detalle por estudiante' }))
    await detalle.findByText('Zapata, Ana')
    const filas = detalle.getAllByRole('row').slice(1)
    expect(filas.map((f) => within(f).getByRole('rowheader').textContent)).toEqual([
      'Álvarez, Ana',
      'Rojas, Ana',
      'Zapata, Ana',
    ])
    expect(filas[0]).toHaveTextContent('Sin registro en el periodo')
    expect(filas[1]).toHaveTextContent('83,3 %')
    expect(buscar).toHaveBeenCalledWith(
      expect.objectContaining({ aula_id: AULA_1A.id, limite: 100, desplazamiento: 0 }),
      expect.anything(),
    )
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
