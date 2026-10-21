import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ContextoSesion, type ValorSesion } from '../../auth/contexto'
import { servicioEstudiantes } from '../../services/estudiantes'
import { servicioOrganizacion } from '../../services/organizacion'
import type {
  EstudianteDetalle,
  EstudianteSinAsignacion,
  PaginaSinAsignacion,
} from '../../types/estudiantes'
import { ADMIN, ANIO_2026, ANIO_2027, AULA_1A } from '../organizacion/pruebas'
import { SinAsignacionPage } from './SinAsignacionPage'

// Datos ficticios.
const AULA_2A_2027 = {
  ...AULA_1A,
  id: 'aula-2a-2027',
  anio_id: ANIO_2027.id,
  anio: 2027,
  grado: 2,
  nombre: '2.º A',
}

const PREVIO: EstudianteSinAsignacion = {
  id: 'est-1',
  codigo: 'EST-000001',
  apellidos: 'Quispe Rojas',
  nombres: 'Ana',
  documento: { tipo: 'DNI', numero: '01234567' },
  situacion: 'AUN_NO_ASIGNADO',
  causa: null,
  causa_descripcion: null,
  ultima_aula: { id: AULA_1A.id, nombre: '1.º A', anio: 2026, hasta: '2026-12-18' },
}
const RETIRADO: EstudianteSinAsignacion = {
  ...PREVIO,
  id: 'est-2',
  codigo: 'EST-000002',
  apellidos: 'Rojas',
  nombres: 'Luis',
  situacion: 'ASIGNACION_TERMINADA',
  causa: 'RETIRO',
  causa_descripcion: 'Retiro',
}
const SIN_AULA: EstudianteSinAsignacion = {
  ...PREVIO,
  id: 'est-3',
  codigo: 'EST-000003',
  apellidos: 'Salas',
  nombres: 'Mía',
  documento: null,
  ultima_aula: null,
}

function pagina(filas: EstudianteSinAsignacion[], anioId = ANIO_2026.id): PaginaSinAsignacion {
  return {
    anio_id: anioId,
    fecha: '2026-10-19',
    total: filas.length,
    limite: 20,
    desplazamiento: 0,
    filas,
  }
}

function montar() {
  const valor: ValorSesion = {
    sesion: { estado: 'autenticado', cuenta: { ...ADMIN, roles: ['AUXILIAR'] } },
    ingresar: vi.fn(),
    completarIngreso: vi.fn(),
    cerrarSesion: vi.fn(),
    reintentar: vi.fn(),
  }
  return render(
    <ContextoSesion.Provider value={valor}>
      <MemoryRouter initialEntries={['/estudiantes/sin-aula']}>
        <Routes>
          <Route path="/estudiantes/sin-aula" element={<SinAsignacionPage />} />
        </Routes>
      </MemoryRouter>
    </ContextoSesion.Provider>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('SinAsignacionPage (RF-EST-10, N-36)', () => {
  test('muestra la situación con su causa y la última aula, o «Sin aula anterior registrada»', async () => {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026, ANIO_2027])
    const consultar = vi
      .spyOn(servicioEstudiantes, 'sinAsignacion')
      .mockResolvedValue(pagina([PREVIO, RETIRADO, SIN_AULA]))

    montar()

    const tabla = await screen.findByRole('table')
    const filaRetiro = within(tabla).getByRole('row', { name: /Rojas, Luis/ })
    expect(filaRetiro).toHaveTextContent('Asignación terminada: Retiro')
    const filaPrevia = within(tabla).getByRole('row', { name: /Quispe Rojas, Ana/ })
    expect(filaPrevia).toHaveTextContent('Aún no asignado')
    expect(filaPrevia).toHaveTextContent('1.º A · 2026 (hasta el 18 dic. 2026)')
    expect(within(tabla).getByRole('row', { name: /Salas, Mía/ })).toHaveTextContent(
      'Sin aula anterior registrada',
    )
    // Por defecto, el año activo y sin fecha (el servidor usa hoy dentro del año).
    expect(consultar.mock.calls[0]![0]).toEqual({
      anio_id: ANIO_2026.id,
      fecha: undefined,
      buscar: undefined,
      situacion: undefined,
      grado: undefined,
      limite: 20,
      desplazamiento: 0,
    })
  })

  test('filtra por situación y por grado de la última aula', async () => {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    const consultar = vi
      .spyOn(servicioEstudiantes, 'sinAsignacion')
      .mockResolvedValue(pagina([RETIRADO]))
    montar()
    await screen.findByRole('table')

    await userEvent.selectOptions(screen.getByLabelText('Situación'), 'ASIGNACION_TERMINADA')
    await userEvent.selectOptions(screen.getByLabelText('Grado de su última aula'), '1')

    expect(consultar.mock.lastCall![0]).toMatchObject({
      situacion: 'ASIGNACION_TERMINADA',
      grado: 1,
      desplazamiento: 0,
    })
  })

  test('prepara el año nuevo: incorpora al estudiante en un aula de ese año y recarga la lista', async () => {
    const usuario = userEvent.setup()
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026, ANIO_2027])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_2A_2027])
    const consultar = vi
      .spyOn(servicioEstudiantes, 'sinAsignacion')
      .mockResolvedValue(pagina([PREVIO], ANIO_2027.id))
    const incorporar = vi.spyOn(servicioEstudiantes, 'incorporar').mockResolvedValue({
      estudiante: { ...PREVIO, aula: null } as unknown as EstudianteDetalle,
      advertencias: [],
    })
    montar()
    await screen.findByRole('table')
    await usuario.selectOptions(screen.getByLabelText('Año escolar'), ANIO_2027.id)
    expect(consultar.mock.lastCall![0]).toMatchObject({ anio_id: ANIO_2027.id })

    await usuario.click(
      within(screen.getByRole('table')).getByRole('button', {
        name: 'Incorporar a Quispe Rojas, Ana',
      }),
    )
    const dialogo = await screen.findByRole('dialog')
    // El diálogo abre con el año de la lista, no con el activo.
    expect(within(dialogo).getByLabelText('Año escolar')).toHaveValue(ANIO_2027.id)
    await usuario.selectOptions(await within(dialogo).findByLabelText('Aula'), AULA_2A_2027.id)
    const fecha = within(dialogo).getByLabelText('Fecha efectiva')
    await usuario.clear(fecha)
    await usuario.type(fecha, ANIO_2027.inicio)
    const llamadasAntes = consultar.mock.calls.length
    await usuario.click(within(dialogo).getByRole('button', { name: 'Incorporar' }))

    expect(await screen.findByText('Se incorporó a Ana Quispe Rojas.')).toBeInTheDocument()
    expect(incorporar.mock.calls[0]!.slice(1)).toEqual([
      PREVIO.id,
      { aula_id: AULA_2A_2027.id, fecha_efectiva: ANIO_2027.inicio },
    ])
    expect(consultar.mock.calls.length).toBeGreaterThan(llamadasAntes)
  })
})
