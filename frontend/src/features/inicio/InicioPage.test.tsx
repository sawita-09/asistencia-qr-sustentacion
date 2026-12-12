import { act, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { servicioAlertas } from '../../services/alertas'
import { servicioCorrecciones } from '../../services/correcciones'
import { servicioEstudiantes } from '../../services/estudiantes'
import { servicioMensual } from '../../services/mensual'
import { servicioOrganizacion } from '../../services/organizacion'
import { servicioPersonal } from '../../services/personal'
import { servicioReportes } from '../../services/reportes'
import type { Personal } from '../../types/acceso'
import type { Estadisticas } from '../../types/reportes'
import { avisarAvisosLeidos } from '../avisos/leidos'
import {
  ADMIN,
  ANIO_2026,
  AULA_1A,
  asignacion,
  renderizarAutenticado,
} from '../organizacion/pruebas'
import { InicioPage } from './InicioPage'

const POR_GRADO = [10, 20, 30, 40, 50]

function persona(id: string, roles: Personal['roles']): Personal {
  return {
    id,
    nombres: 'Persona',
    apellidos: id,
    correo: null,
    roles,
    estado: 'ACTIVA',
    activacion_pendiente: false,
    ultimo_ingreso: null,
    creada_en: '2026-03-01T12:00:00Z',
  }
}

const ESTADISTICAS: Estadisticas = {
  desde: '2026-10-21',
  hasta: '2026-10-21',
  alcance: 'SECUNDARIA',
  total: {
    puntuales: 120,
    tardanzas: 8,
    tardanzas_justificadas: 0,
    faltas: 4,
    justificadas: 1,
    pendientes: 17,
    porcentaje: 94.5,
  },
  grados: [],
  aulas: [],
  estudiantes: null,
}

describe('InicioPage', () => {
  beforeEach(() => {
    // 10:00 en Lima.
    vi.useFakeTimers({ now: new Date('2026-10-21T15:00:00Z'), toFake: ['Date'] })
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    vi.spyOn(servicioOrganizacion, 'listarCalendario').mockResolvedValue([])
    vi.spyOn(servicioEstudiantes, 'buscar').mockImplementation(async (filtros) => ({
      total: POR_GRADO[(filtros.grado ?? 1) - 1] ?? 0,
      limite: 1,
      desplazamiento: 0,
      fecha: '2026-10-21',
      filas: [],
    }))
    vi.spyOn(servicioPersonal, 'listar').mockResolvedValue({
      total: 3,
      limite: 100,
      desplazamiento: 0,
      por_rol: { ADMIN: 0, AUXILIAR: 0, DOCENTE: 0 },
      filas: [persona('a', ['DOCENTE']), persona('b', ['DOCENTE']), persona('c', ['AUXILIAR'])],
    })
    vi.spyOn(servicioReportes, 'estadisticas').mockResolvedValue(ESTADISTICAS)
    vi.spyOn(servicioOrganizacion, 'misAsignacionesDocentes').mockResolvedValue([])
    vi.spyOn(servicioMensual, 'avisos').mockResolvedValue({ no_leidos: 0, avisos: [] })
    vi.spyOn(servicioCorrecciones, 'suspensionesVigentes').mockResolvedValue({
      fecha: '2026-10-21',
      total: 2,
      filas: [],
    })
    vi.spyOn(servicioCorrecciones, 'casos').mockResolvedValue({
      total: 0,
      abiertos: 3,
      limite: 1,
      desplazamiento: 0,
      filas: [],
    })
    vi.spyOn(servicioAlertas, 'listar').mockResolvedValue({
      total: 0,
      abiertas: 2,
      limite: 1,
      desplazamiento: 0,
      filas: [],
    })
    vi.spyOn(servicioCorrecciones, 'justificacionesRecientes').mockResolvedValue({
      total: 7,
      limite: 5,
      desplazamiento: 0,
      filas: [
        {
          id: 'j-1',
          estudiante_id: 'e-1',
          alcance: 'FALTA',
          referencia: 'Certificado 12',
          estado: 'ACTIVA',
          creada_en: '2026-10-21T14:00:00Z',
          creada_por: 'Luis Benites',
          anulada_en: null,
          motivo_anulacion: null,
          fechas: ['2026-10-20'],
          estudiante: {
            id: 'e-1',
            codigo: 'EST-000001',
            apellidos: 'Quispe',
            nombres: 'Ana',
            aula: '1.º A',
          },
        },
      ],
    })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  test('el administrador ve cifras reales y cada tarjeta lleva a su sección', async () => {
    renderizarAutenticado(<InicioPage />)

    expect(screen.getByRole('heading', { name: 'Buenos días, María' })).toBeInTheDocument()
    expect(screen.getByText('Miércoles, 21 de octubre de 2026')).toBeInTheDocument()

    // Matriculados = suma de los cinco grados del año activo.
    const matriculados = await screen.findByRole('link', { name: /Estudiantes matriculados\s*150/ })
    expect(matriculados).toHaveAttribute('href', '/estudiantes')
    expect(servicioEstudiantes.buscar).toHaveBeenCalledWith(
      { anio_id: ANIO_2026.id, grado: 3, limite: 1 },
      expect.anything(),
    )

    // N-174: cada caja abre la lista del personal ya filtrada por su rol.
    expect(await screen.findByRole('link', { name: /Docentes registrados\s*2/ })).toHaveAttribute(
      'href',
      '/personal?rol=DOCENTE&estado=ACTIVA',
    )
    expect(screen.getByRole('link', { name: /Auxiliares registrados\s*1/ })).toHaveAttribute(
      'href',
      '/personal?rol=AUXILIAR&estado=ACTIVA',
    )
    expect(servicioPersonal.listar).toHaveBeenCalledWith(
      { estado: 'ACTIVA', limite: 100, desplazamiento: 0 },
      expect.anything(),
    )

    expect(await screen.findByRole('link', { name: /Asistencia de hoy\s*94,5 %/ })).toHaveAttribute(
      'href',
      '/reportes/estadisticas',
    )
    expect(await screen.findByRole('link', { name: /Ver calendario/ })).toHaveAttribute(
      'href',
      '/organizacion/calendario',
    )
    expect(screen.getByRole('heading', { name: 'Octubre 2026' })).toBeInTheDocument()
    expect(await screen.findByText(/No tienes avisos/)).toBeInTheDocument()
  })

  const SIN_REGISTROS = {
    ...ESTADISTICAS,
    total: {
      ...ESTADISTICAS.total,
      puntuales: 0,
      tardanzas: 0,
      faltas: 0,
      justificadas: 0,
      pendientes: 0,
      porcentaje: null,
    },
  }

  test('antes del primer registro de un día lectivo no dice que no hay clases (W4)', async () => {
    // El 21-10-2026 es miércoles y no tiene excepción: día de clases con 150 matriculados.
    vi.spyOn(servicioReportes, 'estadisticas').mockResolvedValue(SIN_REGISTROS)
    renderizarAutenticado(<InicioPage />)

    // Los matriculados llegan en otra consulta: se espera al texto final.
    const tarjeta = await screen.findByRole('link', { name: /Asistencia de hoy/ })
    await within(tarjeta).findByText(/Aún sin registros · 150 sin registrar/)
    expect(tarjeta).not.toHaveTextContent('Hoy no hay clases')
  })

  test('en un día no lectivo dice que no hay clases que evaluar', async () => {
    vi.spyOn(servicioReportes, 'estadisticas').mockResolvedValue(SIN_REGISTROS)
    vi.spyOn(servicioOrganizacion, 'listarCalendario').mockResolvedValue([
      {
        id: 'x-1',
        anio_id: ANIO_2026.id,
        fecha: '2026-10-21',
        alcance: 'INSTITUCION',
        grado: null,
        aula_id: null,
        aula: null,
        tipo: 'NO_LECTIVO',
        categoria: 'FERIADO',
        hora_interrupcion: null,
        motivo: 'Feriado de prueba',
        creada_en: '2026-03-01T12:00:00Z',
      },
    ])
    renderizarAutenticado(<InicioPage />)

    const tarjeta = await screen.findByRole('link', { name: /Asistencia de hoy/ })
    await within(tarjeta).findByText('Hoy no hay clases que evaluar.')
  })

  test('con registros, «sin registrar» son los matriculados que aún no tienen estado hoy', async () => {
    // 120 + 8 + 0 + 4 + 1 + 17 = 150 registrados de 150 matriculados → 0 sin registrar.
    renderizarAutenticado(<InicioPage />)
    const tarjeta = await screen.findByRole('link', { name: /Asistencia de hoy/ })
    await within(tarjeta).findByText('120 puntuales · 8 tardanzas · 0 sin registrar')
  })

  test('con el día sin cerrar dice cuántos llegaron, no un porcentaje que aún no cuenta faltas', async () => {
    // Antes del cierre nadie tiene falta: (P+T)/(P+T+F) da 100 % con 42 sin registrar.
    vi.mocked(servicioReportes.estadisticas).mockResolvedValue({
      ...ESTADISTICAS,
      total: {
        ...ESTADISTICAS.total,
        puntuales: 100,
        tardanzas: 8,
        tardanzas_justificadas: 0,
        faltas: 0,
        justificadas: 0,
        pendientes: 0,
        porcentaje: 100,
      },
      dias_sin_cerrar: 1,
    })
    renderizarAutenticado(<InicioPage />)
    const tarjeta = await screen.findByRole('link', { name: /Asistencia de hoy\s*108 de 150/ })
    await within(tarjeta).findByText(
      'Llegaron hasta ahora · 100 puntuales · 8 tardanzas · 42 sin registrar. El porcentaje sale al cerrar el día.',
    )
    expect(within(tarjeta).queryByText(/%/)).toBeNull()
  })

  test('con el día ya cerrado vuelve el porcentaje', async () => {
    vi.mocked(servicioReportes.estadisticas).mockResolvedValue({
      ...ESTADISTICAS,
      dias_sin_cerrar: 0,
    })
    renderizarAutenticado(<InicioPage />)
    const tarjeta = await screen.findByRole('link', { name: /Asistencia de hoy\s*94,5 %/ })
    expect(within(tarjeta).queryByText(/Llegaron hasta ahora/)).toBeNull()
  })

  test('con un solo puntual y una sola tardanza, el detalle va en singular', async () => {
    vi.mocked(servicioReportes.estadisticas).mockResolvedValue({
      ...ESTADISTICAS,
      total: { ...ESTADISTICAS.total, puntuales: 1, tardanzas: 1 },
    })
    renderizarAutenticado(<InicioPage />)
    const tarjeta = await screen.findByRole('link', { name: /Asistencia de hoy/ })
    await within(tarjeta).findByText(/^1 puntual · 1 tardanza · /)
  })

  test('el docente no consulta personal ni estadísticas y ve solo sus estudiantes', async () => {
    renderizarAutenticado(<InicioPage />, { ...ADMIN, roles: ['DOCENTE'] })

    // Sin asignaciones: lo dice en vez de sumar estudiantes que no son suyos (05-12-2026).
    expect(await screen.findByText('Este año no tienes un aula de tutoría.')).toBeVisible()
    expect(await screen.findByRole('heading', { name: 'Octubre 2026' })).toBeInTheDocument()
    expect(screen.queryByText('Docentes registrados')).toBeNull()
    expect(screen.queryByText('Asistencia de hoy')).toBeNull()
    expect(screen.queryByRole('link', { name: /Ver calendario/ })).toBeNull()
    expect(servicioPersonal.listar).not.toHaveBeenCalled()
    expect(servicioReportes.estadisticas).not.toHaveBeenCalled()
  })

  test('cuando la campana marca los avisos, «Últimos avisos» deja de mostrarlos como nuevos (N-222)', async () => {
    const aviso = {
      id: 'a1',
      tipo: 'MES_CERRADO',
      titulo: 'Se cerró setiembre de 1.º A',
      referencia: {},
      creado_en: '2026-10-01T15:00:00Z',
    }
    let leido = false
    vi.spyOn(servicioMensual, 'avisos').mockImplementation(async () => ({
      no_leidos: leido ? 0 : 1,
      avisos: [{ ...aviso, leido_en: leido ? '2026-10-01T16:00:00Z' : null }],
    }))
    renderizarAutenticado(<InicioPage />)

    const ultimos = await screen.findByRole('region', { name: 'Últimos avisos' })
    expect(await within(ultimos).findByText('Nuevo')).toBeInTheDocument()
    // Inicio no marca nada por su cuenta: solo muestra.
    leido = true
    act(() => avisarAvisosLeidos())
    expect(await within(ultimos).findByText('Se cerró setiembre de 1.º A')).toBeInTheDocument()
    await vi.waitFor(() => expect(within(ultimos).queryByText('Nuevo')).toBeNull())
  })

  // Lo que hay que mirar hoy (N-180).
  test('el auxiliar ve suspendidos hoy, casos por revisar y las últimas justificaciones', async () => {
    renderizarAutenticado(<InicioPage />, { ...ADMIN, roles: ['AUXILIAR'] })
    expect(await screen.findByRole('link', { name: /Suspendidos hoy\s*2/ })).toHaveAttribute(
      'href',
      '/asistencia/suspensiones',
    )
    expect(await screen.findByRole('link', { name: /Casos por revisar\s*3/ })).toHaveAttribute(
      'href',
      '/asistencia/casos',
    )
    expect(servicioCorrecciones.casos).toHaveBeenCalledWith(
      expect.objectContaining({ estado: 'ABIERTO', limite: 1 }),
      expect.anything(),
    )
    // N-205: alertas de asistencia abiertas.
    expect(await screen.findByRole('link', { name: /Alertas de asistencia\s*2/ })).toHaveAttribute(
      'href',
      '/asistencia/alertas',
    )
    expect(servicioAlertas.listar).toHaveBeenCalledWith(
      { estado: 'ABIERTA', limite: 1, desplazamiento: 0 },
      expect.anything(),
    )
    const recientes = await screen.findByRole('region', { name: 'Últimas justificaciones' })
    expect(within(recientes).getByText(/Quispe, Ana/)).toBeInTheDocument()
    expect(within(recientes).getByRole('link', { name: /Quispe, Ana/ })).toHaveAttribute(
      'href',
      '/estudiantes/e-1',
    )
    expect(within(recientes).getByRole('link', { name: 'Ver todas' })).toHaveAttribute(
      'href',
      '/asistencia/justificaciones',
    )
    expect(servicioCorrecciones.justificacionesRecientes).toHaveBeenCalledWith(
      expect.objectContaining({ estado: 'ACTIVA', limite: 5 }),
      expect.anything(),
    )
  })

  test('sin casos ni alertas abiertos, las cajas no aparecen; el docente no ve ninguna', async () => {
    vi.mocked(servicioCorrecciones.casos).mockResolvedValue({
      total: 0,
      abiertos: 0,
      limite: 1,
      desplazamiento: 0,
      filas: [],
    })
    vi.mocked(servicioAlertas.listar).mockResolvedValue({
      total: 0,
      abiertas: 0,
      limite: 1,
      desplazamiento: 0,
      filas: [],
    })
    const { unmount } = renderizarAutenticado(<InicioPage />)
    await screen.findByRole('link', { name: /Suspendidos hoy/ })
    expect(screen.queryByRole('link', { name: /Casos por revisar/ })).toBeNull()
    expect(screen.queryByRole('link', { name: /Alertas de asistencia/ })).toBeNull()
    unmount()
    vi.mocked(servicioCorrecciones.suspensionesVigentes).mockClear()

    renderizarAutenticado(<InicioPage />, { ...ADMIN, roles: ['DOCENTE'] })
    await screen.findByRole('heading', { name: 'Octubre 2026' })
    expect(screen.queryByText(/Suspendidos hoy/)).toBeNull()
    expect(screen.queryByText(/Últimas justificaciones/)).toBeNull()
    expect(servicioCorrecciones.suspensionesVigentes).not.toHaveBeenCalled()
    expect(screen.queryByText(/Alertas de asistencia/)).toBeNull()
  })

  test('la docente ve su tutoría y las aulas donde solo dicta (05-12-2026)', async () => {
    vi.mocked(servicioOrganizacion.misAsignacionesDocentes).mockResolvedValue([
      asignacion('1.º A', 'TUTORIA'),
      asignacion('1.º A', 'CURSO'),
      asignacion('2.º B', 'CURSO'),
    ])
    vi.mocked(servicioEstudiantes.buscar).mockImplementation(async (filtros) => ({
      total: filtros.aula_id ? 28 : (POR_GRADO[(filtros.grado ?? 1) - 1] ?? 0),
      limite: 1,
      desplazamiento: 0,
      fecha: '2026-10-21',
      filas: [],
    }))
    renderizarAutenticado(<InicioPage />, { ...ADMIN, roles: ['DOCENTE'] })

    const tutoria = await screen.findByRole('link', {
      name: /Mi tutoría\s*1\.º A\s*28 estudiantes/,
    })
    expect(tutoria).toHaveAttribute('href', '/estudiantes?aula=a-1.º A')
    expect(screen.getByRole('link', { name: /Aulas donde dictas\s*2\.º B/ })).toHaveAttribute(
      'href',
      '/asistencia/relacion?aula=a-2.º B',
    )
    expect(screen.getByText('Solo ves la asistencia de hoy, en «Asistencia del día»')).toBeVisible()
    // El acceso rápido «Estudiantes» pasa a «Mi tutoría».
    const accesos = screen.getByRole('region', { name: 'Accesos rápidos' })
    expect(within(accesos).getByRole('link', { name: /Mi tutoría/ })).toHaveAttribute(
      'href',
      '/estudiantes?aula=a-1.º A',
    )
    expect(screen.queryByText('Estudiantes de tus aulas')).toBeNull()
  })

  test('sin tutoría lo dice, y el acceso sigue siendo «Estudiantes»', async () => {
    vi.mocked(servicioOrganizacion.misAsignacionesDocentes).mockResolvedValue([
      asignacion('2.º B', 'CURSO'),
    ])
    renderizarAutenticado(<InicioPage />, { ...ADMIN, roles: ['DOCENTE'] })
    expect(await screen.findByText('Este año no tienes un aula de tutoría.')).toBeVisible()
    const accesos = screen.getByRole('region', { name: 'Accesos rápidos' })
    expect(within(accesos).getByRole('link', { name: /Estudiantes/ })).toHaveAttribute(
      'href',
      '/estudiantes',
    )
  })

  test('el detalle de matriculados no muestra los grados sin estudiantes (05-12-2026)', async () => {
    vi.mocked(servicioEstudiantes.buscar).mockImplementation(async (filtros) => ({
      total: [55, 55, 27, 0, 0][(filtros.grado ?? 1) - 1] ?? 0,
      limite: 1,
      desplazamiento: 0,
      fecha: '2026-10-21',
      filas: [],
    }))
    renderizarAutenticado(<InicioPage />)
    expect(await screen.findByText('Año escolar 2026 · 1.º 55 · 2.º 55 · 3.º 27')).toBeVisible()
  })

  test('«Asistencia de hoy por aula»: un botón por aula que abre su relación del día', async () => {
    const AULA_2B = { ...AULA_1A, id: 'aula-2b', nombre: '2.º B', grado: 2, seccion: 'B' }
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A, AULA_2B])
    vi.mocked(servicioReportes.estadisticas).mockResolvedValue({
      ...ESTADISTICAS,
      aulas: [
        { ...ESTADISTICAS.total, puntuales: 20, tardanzas: 3, aula_id: AULA_1A.id, aula: '1.º A' },
      ],
    })
    renderizarAutenticado(<InicioPage />)
    const seccion = await screen.findByRole('region', { name: 'Asistencia de hoy por aula' })
    const primera = await within(seccion).findByRole('link', { name: /1\.º A\s*23 llegaron/ })
    expect(primera).toHaveAttribute('href', `/asistencia/relacion?aula=${AULA_1A.id}`)
    expect(within(seccion).getByText('2.º grado')).toBeVisible()
    expect(within(seccion).getByRole('link', { name: /2\.º B/ })).toHaveAttribute(
      'href',
      '/asistencia/relacion?aula=aula-2b',
    )
  })

  test('la docente ve solo sus aulas, con cuál es su tutoría', async () => {
    const AULA_2B = { ...AULA_1A, id: 'aula-2b', nombre: '2.º B', grado: 2, seccion: 'B' }
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([
      AULA_1A,
      AULA_2B,
      { ...AULA_1A, id: 'aula-3a', nombre: '3.º A', grado: 3, seccion: 'A' },
    ])
    const tutoria = asignacion('1.º A', 'TUTORIA')
    const curso = asignacion('2.º B', 'CURSO')
    vi.mocked(servicioOrganizacion.misAsignacionesDocentes).mockResolvedValue([
      { ...tutoria, aula: { ...tutoria.aula, id: AULA_1A.id } },
      { ...curso, aula: { ...curso.aula, id: 'aula-2b' } },
    ])
    renderizarAutenticado(<InicioPage />, { ...ADMIN, roles: ['DOCENTE'] })
    const seccion = await screen.findByRole('region', { name: 'Asistencia de hoy por aula' })
    expect(await within(seccion).findByRole('link', { name: /1\.º A\s*tu tutoría/ })).toBeVisible()
    expect(within(seccion).getByRole('link', { name: /2\.º B\s*solo hoy/ })).toBeVisible()
    await vi.waitFor(() => expect(within(seccion).queryByText(/3\.º A/)).toBeNull())
  })
})
