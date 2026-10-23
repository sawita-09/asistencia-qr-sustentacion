import { fireEvent, screen, within } from '@testing-library/react'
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
    // En toda la secundaria ya no va la tabla por aula (está al entrar a cada grado).
    expect(screen.getAllByText('Sin días evaluables')).toHaveLength(1)
    expect(screen.queryByRole('region', { name: 'Resumen comparativo por aula' })).toBeNull()
    expect(screen.getByText(/1 día\(s\) con puntualidad pendiente/)).toBeInTheDocument()
  })

  test('al cambiar el periodo no muestra los datos anteriores mientras carga', async () => {
    const est = vi
      .spyOn(servicioReportes, 'estadisticas')
      .mockResolvedValueOnce({
        desde: '2026-10-01',
        hasta: '2026-10-31',
        alcance: 'SECUNDARIA',
        total: C,
        grados: [],
        aulas: [],
        estudiantes: null,
      })
      .mockImplementation(() => new Promise(() => {}))
    renderizarAutenticado(
      <EstadisticasPage />,
      ADMIN,
      '/?desde=2026-10-01&hasta=2026-10-31&alcance=SECUNDARIA',
    )
    expect(await screen.findAllByText('83,3 %')).not.toHaveLength(0)

    // Como el selector de fecha del navegador: un solo cambio.
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-10-20' } })
    expect(est).toHaveBeenLastCalledWith(
      expect.objectContaining({ desde: '2026-10-01', hasta: '2026-10-20' }),
      expect.anything(),
    )
    expect(screen.queryByText('83,3 %')).toBeNull()
    expect(screen.getByText('Calculando…')).toBeInTheDocument()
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
    renderizarAutenticado(<EstadisticasPage />, ADMIN, `/?alcance=AULA&aula=${AULA_1A.id}`)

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
    ).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/estudiantes\/d\?desde=\d{4}-\d{2}-01&hasta=/),
    )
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
    // (Luego consulta cada aula del grado para los destacados.)
    expect(est).toHaveBeenCalledWith(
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
    // La ficha abre con el mismo periodo.
    expect(detalle.getByRole('link', { name: 'Rojas, Luz' })).toHaveAttribute(
      'href',
      expect.stringMatching(
        /^\/estudiantes\/est-9\?desde=\d{4}-\d{2}-\d{2}&hasta=\d{4}-\d{2}-\d{2}$/,
      ),
    )
  })

  test('en un aula salen todos sus estudiantes en orden alfabético, con o sin registros', async () => {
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
    renderizarAutenticado(<EstadisticasPage />, ADMIN, `/?alcance=AULA&aula=${AULA_1A.id}`)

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

  describe('estudiantes destacados', () => {
    const est = (id: string, apellidos: string, cambios: Partial<Conteo>) => ({
      ...C,
      tardanzas: 0,
      tardanzas_justificadas: 0,
      faltas: 0,
      justificadas: 0,
      pendientes: 0,
      porcentaje: 100,
      ...cambios,
      estudiante_id: id,
      codigo: id,
      apellidos,
      nombres: 'Ana',
    })
    const POR_AULA: Record<string, { grado: number; estudiantes: ReturnType<typeof est>[] }> = {
      a1: {
        grado: 1,
        estudiantes: [
          est('a', 'Alva', { puntuales: 10 }),
          est('b', 'Bravo', { puntuales: 7, tardanzas: 3, faltas: 2, porcentaje: 83.3 }),
          est('c', 'Cano', { puntuales: 12, tardanzas: 1 }),
        ],
      },
      b1: { grado: 1, estudiantes: [est('d', 'Díaz', { puntuales: 9, porcentaje: 95 })] },
      a2: {
        grado: 2,
        estudiantes: [
          est('e', 'Egas', { puntuales: 4, faltas: 1, porcentaje: 80 }),
          est('f', 'Flores', { puntuales: 4, faltas: 4, porcentaje: 50 }),
        ],
      },
    }
    const AULAS = [
      { ...C, aula_id: 'a1', aula: '1.º A' },
      { ...C, aula_id: 'b1', aula: '1.º B' },
      { ...C, aula_id: 'a2', aula: '2.º A' },
    ]

    beforeEach(() => {
      vi.spyOn(servicioReportes, 'estadisticas').mockImplementation(async (f) => {
        const aula = f.aula_id ? POR_AULA[f.aula_id] : undefined
        return {
          desde: f.desde,
          hasta: f.hasta,
          alcance: f.alcance,
          total: C,
          grados: aula
            ? [{ ...C, grado: aula.grado }]
            : [
                { ...C, grado: 1 },
                { ...C, grado: 2 },
              ],
          aulas:
            f.alcance === 'GRADO'
              ? AULAS.filter((a) => POR_AULA[a.aula_id]!.grado === f.grado)
              : f.alcance === 'SECUNDARIA'
                ? AULAS
                : [],
          estudiantes: aula ? aula.estudiantes : null,
        }
      })
    })

    const puestos = (cuadro: string, grupo: string) =>
      within(
        within(screen.getByRole('region', { name: cuadro })).getByRole('group', { name: grupo }),
      )
        .queryAllByRole('link')
        .map((l) => l.textContent)

    test('en un grado: 2 por sección en cada cuadro', async () => {
      renderizarAutenticado(<EstadisticasPage />, ADMIN, '/?alcance=GRADO&grado=1')

      await screen.findByRole('region', { name: 'Mejor asistencia' })
      // Empate al 100 %: primero el de más puntuales, aunque tenga una tardanza.
      expect(puestos('Mejor asistencia', '1.º A')).toEqual(['Cano, Ana', 'Alva, Ana'])
      expect(puestos('Mejor asistencia', '1.º B')).toEqual(['Díaz, Ana'])
      expect(puestos('Más tardanzas', '1.º A')).toEqual(['Bravo, Ana', 'Cano, Ana'])
      expect(puestos('Más faltas', '1.º A')).toEqual(['Bravo, Ana'])
      expect(
        within(
          within(screen.getByRole('region', { name: 'Más faltas' })).getByRole('group', {
            name: '1.º B',
          }),
        ).getByText('Nadie con faltas'),
      ).toBeInTheDocument()
      expect(screen.queryByRole('group', { name: '2.º A' })).toBeNull()
    })

    test('en toda la secundaria: 3 por grado, juntando sus secciones', async () => {
      renderizarAutenticado(<EstadisticasPage />)

      await screen.findByRole('region', { name: 'Mejor asistencia' })
      expect(puestos('Mejor asistencia', '1.º grado')).toEqual([
        'Cano, Ana',
        'Alva, Ana',
        'Díaz, Ana',
      ])
      expect(puestos('Más faltas', '2.º grado')).toEqual(['Flores, Ana', 'Egas, Ana'])
      expect(
        within(screen.getByRole('region', { name: 'Más faltas' })).getByRole('link', {
          name: 'Flores, Ana',
        }),
      ).toHaveAttribute('href', expect.stringMatching(/^\/estudiantes\/f\?desde=/))
    })
  })

  test('el docente solo elige un aula; el resto navega sin selector de alcance', async () => {
    const est = vi.spyOn(servicioReportes, 'estadisticas')
    renderizarAutenticado(<EstadisticasPage />, { ...ADMIN, roles: ['DOCENTE'] })
    expect(await screen.findByLabelText('Aula')).toBeInTheDocument()
    expect(screen.queryByLabelText('Alcance')).toBeNull()
    expect(screen.queryByRole('navigation', { name: 'Ruta' })).toBeNull()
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
        retornos: 3,
        correcciones: 2,
        cierres_diarios: 5,
        cierres_mensuales: 0,
      },
    ],
    automaticos: { cierres_diarios: 3, salidas: 7 },
  })
  renderizarAutenticado(<ActividadPage />)
  const fila = await screen.findByRole('row', { name: /Auxiliar Uno/ })
  expect(within(fila).getByText('120')).toBeInTheDocument()
  // Cada cifra automática va bajo su columna: Salidas (3.ª) y Cierres del día (6.ª).
  const celdas = within(screen.getByRole('row', { name: /Procesos automáticos/ })).getAllByRole(
    'cell',
  )
  expect(celdas.map((c) => c.textContent)).toEqual(['', '', '7', '', '', '3', ''])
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
