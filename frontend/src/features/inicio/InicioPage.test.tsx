import { screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { servicioEstudiantes } from '../../services/estudiantes'
import { servicioMensual } from '../../services/mensual'
import { servicioOrganizacion } from '../../services/organizacion'
import { servicioPersonal } from '../../services/personal'
import { servicioReportes } from '../../services/reportes'
import type { Personal } from '../../types/acceso'
import type { Estadisticas } from '../../types/reportes'
import { ADMIN, ANIO_2026, renderizarAutenticado } from '../organizacion/pruebas'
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
    vi.spyOn(servicioMensual, 'avisos').mockResolvedValue({ no_leidos: 0, avisos: [] })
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

  test('el docente no consulta personal ni estadísticas y ve solo sus estudiantes', async () => {
    renderizarAutenticado(<InicioPage />, { ...ADMIN, roles: ['DOCENTE'] })

    expect(
      await screen.findByRole('link', { name: /Estudiantes de tus aulas\s*150/ }),
    ).toBeVisible()
    expect(await screen.findByRole('heading', { name: 'Octubre 2026' })).toBeInTheDocument()
    expect(screen.queryByText('Docentes registrados')).toBeNull()
    expect(screen.queryByText('Asistencia de hoy')).toBeNull()
    expect(screen.queryByRole('link', { name: /Ver calendario/ })).toBeNull()
    expect(servicioPersonal.listar).not.toHaveBeenCalled()
    expect(servicioReportes.estadisticas).not.toHaveBeenCalled()
  })
})
