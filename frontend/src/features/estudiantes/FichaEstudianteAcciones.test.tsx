import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from 'vitest'

import { ContextoSesion, type ValorSesion } from '../../auth/contexto'
import { servicioCorrecciones } from '../../services/correcciones'
import { servicioEstudiantes } from '../../services/estudiantes'
import { servicioOrganizacion } from '../../services/organizacion'
import { servicioReportes } from '../../services/reportes'
import { servicioVinculos } from '../../services/vinculos'
import type { CuentaActual, RolPersonal } from '../../types/acceso'
import type { CasoRevision, Suspension } from '../../types/correcciones'
import type { EstudianteDetalle } from '../../types/estudiantes'
import type { AsignacionDocente } from '../../types/organizacion'
import type { ApoderadoDeEstudiante } from '../../types/vinculos'
import { hoyIso } from '../organizacion/formato'
import { ADMIN } from '../organizacion/pruebas'
import { FichaEstudiantePage } from './FichaEstudiantePage'

// Datos ficticios.
const FICHA: EstudianteDetalle = {
  id: 'est-1',
  codigo: 'EST-000001',
  apellidos: 'Quispe Rojas',
  nombres: 'Ana Lucía',
  aula: null,
  proxima_aula: null,
  fecha_nacimiento: '2012-05-01',
  documento: { tipo: 'DNI', numero: '01234567' },
  creado_en: '2026-03-16T13:00:00Z',
  documentos: [],
  asignaciones: [],
  casos_abiertos: 1,
}
const hoy = hoyIso()
const SUSPENSION: Suspension = {
  id: 'sus-1',
  estudiante_id: 'est-1',
  desde: hoy,
  hasta: hoy,
  hasta_efectivo: hoy,
  referencia: 'Acta 12',
  motivo: 'Falta grave',
  creada_en: '2026-10-20T13:00:00Z',
  creada_por: 'Luis Benites',
  levantada_desde: null,
  levantada_en: null,
  motivo_levantamiento: null,
  excepciones: [],
}
const CASO: CasoRevision = {
  id: 'caso-1',
  tipo: 'SUSPENSION_RETROACTIVA',
  estado: 'ABIERTO',
  estudiante: {
    id: 'est-1',
    codigo: 'EST-000001',
    apellidos: 'Quispe Rojas',
    nombres: 'Ana Lucía',
  },
  aula_id: null,
  aula: '1.º A',
  desde: hoy,
  hasta: hoy,
  referencias: {},
  creado_en: '2026-10-20T13:00:00Z',
  creado_por: 'Luis Benites',
  resuelto_en: null,
  resuelto_por: null,
  resolucion: null,
}
const APODERADO: ApoderadoDeEstudiante = {
  id: 'vin-1',
  estado: 'APROBADO',
  parentesco: 'MADRE',
  parentesco_otro: null,
  nombre: 'Rosa Rojas',
  telefono: '987654321',
  solicitado_en: '2026-10-20T13:00:00Z',
  aprobado_en: '2026-10-21T13:00:00Z',
  puede_revocar: true,
}

function como(roles: RolPersonal[]) {
  const cuenta: CuentaActual = { ...ADMIN, roles }
  const valor: ValorSesion = {
    sesion: { estado: 'autenticado', cuenta },
    ingresar: vi.fn(),
    completarIngreso: vi.fn(),
    cerrarSesion: vi.fn(),
    reintentar: vi.fn(),
  }
  return render(
    <ContextoSesion.Provider value={valor}>
      <MemoryRouter initialEntries={['/estudiantes/est-1']}>
        <Routes>
          <Route path="/estudiantes/:id" element={<FichaEstudiantePage />} />
        </Routes>
      </MemoryRouter>
    </ContextoSesion.Provider>,
  )
}

let casos: MockInstance<typeof servicioCorrecciones.casos>
let calendario: MockInstance<typeof servicioEstudiantes.mes>

beforeEach(() => {
  vi.spyOn(servicioEstudiantes, 'obtener').mockResolvedValue(FICHA)
  vi.spyOn(servicioReportes, 'estadisticas').mockRejectedValue(new Error('sin datos'))
  calendario = vi.spyOn(servicioEstudiantes, 'mes').mockRejectedValue(new Error('sin datos'))
  vi.spyOn(servicioVinculos, 'delEstudiante').mockResolvedValue([
    APODERADO,
    { ...APODERADO, id: 'vin-2', estado: 'PENDIENTE', nombre: 'Juan Quispe', puede_revocar: false },
  ])
  vi.spyOn(servicioCorrecciones, 'suspensiones').mockResolvedValue([SUSPENSION])
  vi.spyOn(servicioCorrecciones, 'justificaciones').mockResolvedValue([])
  casos = vi
    .spyOn(servicioCorrecciones, 'casos')
    .mockResolvedValue({ total: 1, abiertos: 5, limite: 20, desplazamiento: 0, filas: [CASO] })
})
afterEach(() => vi.restoreAllMocks())

describe('La ficha del estudiante como centro (N-178)', () => {
  test('arriba se ve que está suspendido, y hasta cuándo', async () => {
    como(['AUXILIAR'])
    expect(await screen.findByText(/Suspendido hasta el/)).toBeInTheDocument()
  })

  test('el auxiliar registra suspensiones y justificaciones desde la ficha, pero no levanta', async () => {
    como(['AUXILIAR'])
    const suspensiones = await screen.findByRole('region', { name: 'Suspensiones' })
    expect(
      within(suspensiones).getByRole('button', { name: 'Registrar suspensión' }),
    ).toBeInTheDocument()
    expect(await within(suspensiones).findByText(/Acta 12/)).toBeInTheDocument()
    expect(within(suspensiones).queryByRole('button', { name: 'Levantar' })).toBeNull()
    const justificaciones = screen.getByRole('region', { name: 'Justificaciones' })
    await userEvent.click(
      within(justificaciones).getByRole('button', { name: 'Registrar justificación' }),
    )
    expect(screen.getByRole('dialog', { name: 'Registrar justificación' })).toBeInTheDocument()
  })

  test('el administrador sí puede levantar la suspensión desde la ficha', async () => {
    como(['ADMIN'])
    const suspensiones = await screen.findByRole('region', { name: 'Suspensiones' })
    expect(
      await within(suspensiones).findByRole('button', { name: 'Levantar' }),
    ).toBeInTheDocument()
  })

  test('«Corregir asistencia» abre la corrección con el estudiante ya elegido', async () => {
    como(['AUXILIAR'])
    expect(await screen.findByRole('link', { name: 'Corregir asistencia' })).toHaveAttribute(
      'href',
      '/asistencia/correccion?estudiante=est-1',
    )
  })

  test('muestra sus casos en revisión abiertos y se cierran desde ahí', async () => {
    como(['AUXILIAR'])
    const seccion = await screen.findByRole('region', { name: 'Registros por revisar' })
    expect(
      await within(seccion).findByText('Suspensión sobre días con asistencia'),
    ).toBeInTheDocument()
    expect(casos.mock.calls[0]![0]).toMatchObject({ estado: 'ABIERTO', estudiante_id: 'est-1' })
    await userEvent.click(within(seccion).getByRole('button', { name: 'Cerrar caso' }))
    expect(screen.getByRole('dialog', { name: 'Cerrar el caso' })).toBeInTheDocument()
  })

  test('el docente no ve ninguna de estas acciones', async () => {
    como(['DOCENTE'])
    expect(
      await screen.findByRole('heading', { name: 'Quispe Rojas, Ana Lucía' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Suspensiones' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Registros por revisar' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Corregir asistencia' })).toBeNull()
    expect(screen.queryByText(/Suspendido/)).toBeNull()
  })

  test('la tutora ve a los apoderados antes del primer día, con el aula próxima (N-215)', async () => {
    vi.spyOn(servicioEstudiantes, 'obtener').mockResolvedValue({
      ...FICHA,
      proxima_aula: {
        id: 'aula-5a',
        nombre: '5.º A',
        anio: 2026,
        asignacion_id: 'asg-e',
        desde: '2026-11-13',
      },
    } as EstudianteDetalle)
    vi.spyOn(servicioOrganizacion, 'misAsignacionesDocentes').mockResolvedValue([
      {
        id: 'asg-1',
        tipo: 'TUTORIA',
        vigente: false,
        vigente_al_empezar: true,
        aula: { id: 'aula-5a', nombre: '5.º A' },
      } as unknown as AsignacionDocente,
    ])
    como(['DOCENTE'])

    const apoderados = await screen.findByRole('region', { name: 'Apoderados' })
    expect(await within(apoderados).findByText(/Rosa Rojas/)).toBeInTheDocument()
  })
})

describe('Calendario de asistencia (N-230)', () => {
  const EN_5A = {
    ...FICHA,
    aula: { id: 'aula-5a', nombre: '5.º A', anio: 2026, asignacion_id: 'asg-e' },
  } as EstudianteDetalle

  test('el auxiliar lo ve en la ficha', async () => {
    como(['AUXILIAR'])
    expect(
      await screen.findByRole('region', { name: 'Calendario de asistencia' }),
    ).toBeInTheDocument()
    expect(calendario).toHaveBeenCalled()
  })

  test('la tutora de su aula también lo ve', async () => {
    vi.spyOn(servicioEstudiantes, 'obtener').mockResolvedValue(EN_5A)
    vi.spyOn(servicioOrganizacion, 'misAsignacionesDocentes').mockResolvedValue([
      {
        id: 'asg-1',
        tipo: 'TUTORIA',
        vigente: true,
        vigente_al_empezar: true,
        aula: { id: 'aula-5a', nombre: '5.º A' },
      } as unknown as AsignacionDocente,
    ])
    como(['DOCENTE'])
    expect(
      await screen.findByRole('region', { name: 'Calendario de asistencia' }),
    ).toBeInTheDocument()
  })

  test('el docente de curso no lo ve ni lo pide', async () => {
    vi.spyOn(servicioEstudiantes, 'obtener').mockResolvedValue(EN_5A)
    vi.spyOn(servicioOrganizacion, 'misAsignacionesDocentes').mockResolvedValue([
      {
        id: 'asg-2',
        tipo: 'CURSO',
        vigente: true,
        vigente_al_empezar: true,
        aula: { id: 'aula-5a', nombre: '5.º A' },
      } as unknown as AsignacionDocente,
    ])
    como(['DOCENTE'])
    expect(
      await screen.findByRole('heading', { name: 'Quispe Rojas, Ana Lucía' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Calendario de asistencia' })).toBeNull()
    expect(calendario).not.toHaveBeenCalled()
  })
})

describe('WhatsApp al apoderado (N-179)', () => {
  test('solo junto a un vínculo aprobado, con el texto inicial editable', async () => {
    como(['AUXILIAR'])
    const apoderados = await screen.findByRole('region', { name: 'Apoderados' })
    const enlaces = await within(apoderados).findAllByRole('link', { name: /WhatsApp/ })
    expect(enlaces).toHaveLength(1)
    const url = new URL(enlaces[0]!.getAttribute('href')!)
    expect(url.origin + url.pathname).toBe('https://wa.me/51987654321')
    expect(url.searchParams.get('text')).toBe(
      'Buenos días, le escribimos de la I. E. N.º 88021 «Alfonso Ugarte» sobre Ana Lucía.',
    )
    expect(enlaces[0]).toHaveAttribute('target', '_blank')
    expect(enlaces[0]).toHaveAttribute('rel', expect.stringContaining('noopener'))
    expect(enlaces[0]).toHaveAccessibleName('WhatsApp a Rosa Rojas')
  })
})
