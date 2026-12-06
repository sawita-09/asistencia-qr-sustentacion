import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ContextoSesion, type ValorSesion } from '../../auth/contexto'
import { servicioEstudiantes } from '../../services/estudiantes'
import { servicioOrganizacion } from '../../services/organizacion'
import { servicioReportes } from '../../services/reportes'
import type { CuentaActual, RolPersonal } from '../../types/acceso'
import type { EstudianteDetalle, EstudianteResumen } from '../../types/estudiantes'
import type { AsignacionDocente } from '../../types/organizacion'
import { ADMIN, ANIO_2026, AULA_1A } from '../organizacion/pruebas'
import { EstudiantesPage } from './EstudiantesPage'
import { FichaEstudiantePage } from './FichaEstudiantePage'

// Datos ficticios.
const AULA_1B = { ...AULA_1A, id: 'aula-1b', seccion: 'B', nombre: '1.º B' }
const AULA_2A = { ...AULA_1A, id: 'aula-2a', grado: 2, grado_nombre: 'Segundo', nombre: '2.º A' }

const ANA: EstudianteResumen = {
  id: 'est-1',
  codigo: 'EST-000001',
  apellidos: 'Quispe Rojas',
  nombres: 'Ana',
  aula: { id: AULA_1A.id, nombre: '1.º A', anio: 2026, asignacion_id: 'asig-1' },
  proxima_aula: null,
  fecha_nacimiento: '2012-05-01',
  documento: { tipo: 'DNI', numero: '01234567' },
}

const FICHA: EstudianteDetalle = {
  ...ANA,
  creado_en: '2026-03-16T13:00:00Z',
  documentos: [
    {
      id: 'doc-1',
      tipo: 'DNI',
      numero: '01234567',
      estado: 'VIGENTE',
      registrado_en: '2026-03-16T13:00:00Z',
      anulado_en: null,
      motivo_anulacion: null,
      reemplaza_a: null,
    },
  ],
  asignaciones: [
    {
      id: 'asig-1',
      aula: {
        id: AULA_1A.id,
        nombre: '1.º A',
        grado: 1,
        seccion: 'A',
        anio_id: ANIO_2026.id,
        anio: 2026,
      },
      inicio: '2026-03-16',
      fin: '2026-12-18',
      origen: 'REGISTRO',
      causa_termino: null,
      causa_descripcion: null,
      motivo_termino: null,
      vigente: true,
    },
  ],
  casos_abiertos: 0,
}

function como(roles: RolPersonal[], elemento: React.ReactNode, ruta = '/estudiantes') {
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
      <MemoryRouter initialEntries={[ruta]}>
        <Routes>
          <Route path="/estudiantes" element={elemento} />
          <Route path="/estudiantes/:id" element={elemento} />
        </Routes>
      </MemoryRouter>
    </ContextoSesion.Provider>,
  )
}

function organizacion() {
  vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
  vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A, AULA_1B])
  // Un docente sin tutoría, salvo que la prueba diga otra cosa (N-218).
  vi.spyOn(servicioOrganizacion, 'misAsignacionesDocentes').mockResolvedValue([])
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('EstudiantesPage', () => {
  test('el auxiliar ve documento, nacimiento y el total real', async () => {
    organizacion()
    const buscar = vi.spyOn(servicioEstudiantes, 'buscar').mockResolvedValue({
      total: 41,
      limite: 20,
      desplazamiento: 0,
      fecha: '2026-10-19',
      filas: [ANA],
    })

    como(['AUXILIAR'], <EstudiantesPage />)

    const tabla = await screen.findByRole('table')
    // Solo el número (sin «DNI» delante), conservando el cero inicial (E-06).
    expect(within(tabla).getByText('01234567')).toBeInTheDocument()
    expect(within(tabla).queryByText(/DNI/)).toBeNull()
    expect(within(tabla).getByRole('columnheader', { name: 'Nacimiento' })).toBeInTheDocument()
    expect(screen.getByText('Mostrando 1–1 de 41')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Registrar estudiante/ })).toBeInTheDocument()
    expect(buscar.mock.calls[0]![0]).toMatchObject({ limite: 20, desplazamiento: 0 })
  })

  test('filtra por grado y luego por sección del grado', async () => {
    organizacion()
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([
      AULA_1A,
      AULA_1B,
      { ...AULA_1A, id: 'aula-2a', grado: 2, nombre: '2.º A' },
    ])
    const buscar = vi.spyOn(servicioEstudiantes, 'buscar').mockResolvedValue({
      total: 1,
      limite: 20,
      desplazamiento: 0,
      fecha: '2026-10-19',
      filas: [ANA],
    })
    como(['AUXILIAR'], <EstudiantesPage />)
    await screen.findByRole('table')

    // Botones de aula (05-12-2026): «Todo 1.º» filtra el grado; un aula, solo esa.
    await userEvent.click(
      await within(screen.getByRole('group', { name: 'Aula' })).findByRole('button', {
        name: 'Todo 1.º',
      }),
    )
    expect(buscar.mock.lastCall![0]).toMatchObject({ grado: 1, aula_id: undefined })
    await userEvent.click(
      await within(screen.getByRole('group', { name: 'Aula' })).findByRole('button', {
        name: '1.º B',
      }),
    )
    expect(buscar.mock.lastCall![0]).toMatchObject({ grado: undefined, aula_id: 'aula-1b' })
    expect(
      within(screen.getByRole('group', { name: 'Aula' })).getByRole('button', { name: '1.º B' }),
    ).toHaveAttribute('aria-pressed', 'true')
  })

  test('el atajo del asistente abre la lista ya filtrada por aula o por grado', async () => {
    organizacion()
    const buscar = vi.spyOn(servicioEstudiantes, 'buscar').mockResolvedValue({
      total: 1,
      limite: 20,
      desplazamiento: 0,
      fecha: '2026-10-19',
      filas: [ANA],
    })
    const { unmount } = como(['AUXILIAR'], <EstudiantesPage />, '/estudiantes?aula=aula-1b')
    await screen.findByRole('table')
    expect(buscar.mock.calls[0]![0]).toMatchObject({ aula_id: 'aula-1b', grado: undefined })
    expect(
      await within(screen.getByRole('group', { name: 'Aula' })).findByRole('button', {
        name: '1.º B',
      }),
    ).toHaveAttribute('aria-pressed', 'true')
    unmount()

    buscar.mockClear()
    const segundo = como(['AUXILIAR'], <EstudiantesPage />, '/estudiantes?grado=2')
    await screen.findByRole('table')
    expect(buscar.mock.calls[0]![0]).toMatchObject({ grado: 2, aula_id: undefined })
    segundo.unmount()

    // Un grado que no existe se ignora.
    buscar.mockClear()
    como(['AUXILIAR'], <EstudiantesPage />, '/estudiantes?grado=9')
    await screen.findByRole('table')
    expect(buscar.mock.calls[0]![0]).toMatchObject({ grado: undefined })
  })

  test('quien empieza en una fecha futura muestra su próxima aula, no «Sin aula»', async () => {
    organizacion()
    vi.spyOn(servicioEstudiantes, 'buscar').mockResolvedValue({
      total: 1,
      limite: 20,
      desplazamiento: 0,
      fecha: '2026-10-19',
      filas: [
        {
          ...ANA,
          aula: null,
          proxima_aula: {
            id: 'aula-5c',
            nombre: '5.º C',
            anio: 2026,
            asignacion_id: 'a',
            desde: '2026-10-20',
          },
        },
      ],
    })

    como(['AUXILIAR'], <EstudiantesPage />)

    const tabla = await screen.findByRole('table')
    expect(within(tabla).getByText(/5\.º C desde el/)).toBeInTheDocument()
    expect(within(tabla).queryByText('Sin aula')).toBeNull()
  })

  test('el docente no ve documentos ni puede registrar', async () => {
    organizacion()
    vi.spyOn(servicioEstudiantes, 'buscar').mockResolvedValue({
      total: 1,
      limite: 20,
      desplazamiento: 0,
      fecha: '2026-10-19',
      filas: [{ ...ANA, documento: null, fecha_nacimiento: null }],
    })

    como(['DOCENTE'], <EstudiantesPage />)

    const tabla = await screen.findByRole('table')
    expect(within(tabla).queryByRole('columnheader', { name: 'Documento' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Registrar estudiante/ })).toBeNull()
    expect(screen.getByText('Estudiantes de tus aulas asignadas.')).toBeInTheDocument()
  })
})

describe('Apoderados en la lista de Estudiantes (N-218)', () => {
  const LUIS: EstudianteResumen = {
    ...ANA,
    id: 'est-2',
    codigo: 'EST-000002',
    apellidos: 'Bravo Luna',
    nombres: 'Luis',
    apoderados: { aprobados: 0, pendientes: 1 },
  }
  const pagina = (filas: EstudianteResumen[], conResumen = true) => ({
    total: filas.length,
    limite: 20,
    desplazamiento: 0,
    fecha: '2026-11-14',
    filas,
    resumen_apoderados: conResumen ? { con: 20, sin: 8, pendientes: 3 } : null,
  })
  const grupo = () => screen.getByRole('group', { name: 'Apoderado' })

  test('el auxiliar ve quién tiene apoderado, el resumen del aula y filtra por los que faltan', async () => {
    organizacion()
    const buscar = vi
      .spyOn(servicioEstudiantes, 'buscar')
      .mockImplementation(async (filtros) =>
        pagina(
          [{ ...ANA, apoderados: { aprobados: 2, pendientes: 0 } }, LUIS],
          Boolean(filtros.aula_id),
        ),
      )
    como(['AUXILIAR'], <EstudiantesPage />)

    const tabla = await screen.findByRole('table')
    expect(within(tabla).getByRole('columnheader', { name: 'Apoderados' })).toBeInTheDocument()
    const filaAna = within(tabla).getByRole('row', { name: /Quispe Rojas, Ana/ })
    expect(within(filaAna).getByText('2 apoderados')).toBeInTheDocument()
    const filaLuis = within(tabla).getByRole('row', { name: /Bravo Luna, Luis/ })
    expect(within(filaLuis).getByText('Sin apoderado')).toBeInTheDocument()
    expect(within(filaLuis).getByText('1 solicitud pendiente')).toBeInTheDocument()

    // Sin aula elegida, el filtro está pero todavía sin números.
    expect(within(grupo()).getByRole('button', { name: 'Sin apoderado' })).toBeInTheDocument()
    expect(buscar.mock.lastCall![0].apoderado).toBeUndefined()

    await userEvent.click(
      await within(screen.getByRole('group', { name: 'Aula' })).findByRole('button', {
        name: '1.º A',
      }),
    )
    // Con el aula llegan los tres conteos, uno en cada opción.
    expect(
      await within(grupo()).findByRole('button', { name: 'Con apoderado 20' }),
    ).toBeInTheDocument()
    expect(
      within(grupo()).getByRole('button', { name: 'Con solicitud pendiente 3' }),
    ).toBeInTheDocument()

    await userEvent.click(within(grupo()).getByRole('button', { name: 'Sin apoderado 8' }))
    expect(buscar.mock.lastCall![0]).toMatchObject({
      aula_id: AULA_1A.id,
      apoderado: 'SIN',
      desplazamiento: 0,
    })
    expect(within(grupo()).getByRole('button', { name: 'Sin apoderado 8' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    await userEvent.click(within(grupo()).getByRole('button', { name: 'Todos' }))
    expect(buscar.mock.lastCall![0].apoderado).toBeUndefined()
  })

  test('la tutora lo ve; donde solo dicta curso, la fila queda con una raya', async () => {
    organizacion()
    vi.spyOn(servicioOrganizacion, 'misAsignacionesDocentes').mockResolvedValue([
      {
        id: 'asg-1',
        tipo: 'TUTORIA',
        vigente: true,
        aula: { id: AULA_1A.id, nombre: '1.º A' },
      } as unknown as AsignacionDocente,
    ])
    vi.spyOn(servicioEstudiantes, 'buscar').mockResolvedValue(
      pagina(
        [
          {
            ...ANA,
            documento: null,
            fecha_nacimiento: null,
            apoderados: { aprobados: 1, pendientes: 0 },
          },
          { ...LUIS, documento: null, fecha_nacimiento: null, apoderados: null },
        ],
        false,
      ),
    )
    como(['DOCENTE'], <EstudiantesPage />)

    const tabla = await screen.findByRole('table')
    expect(
      await within(tabla).findByRole('columnheader', { name: 'Apoderados' }),
    ).toBeInTheDocument()
    expect(grupo()).toBeInTheDocument()
    expect(
      within(within(tabla).getByRole('row', { name: /Quispe Rojas, Ana/ })).getByText(
        '1 apoderado',
      ),
    ).toBeInTheDocument()
    const filaLuis = within(tabla).getByRole('row', { name: /Bravo Luna, Luis/ })
    expect(within(filaLuis).getByText('—')).toBeInTheDocument()
    expect(within(filaLuis).queryByText('Sin apoderado')).toBeNull()
    // Sigue sin ver documentos: eso no cambia.
    expect(within(tabla).queryByRole('columnheader', { name: 'Documento' })).toBeNull()
  })

  test('el docente de curso no ve la columna ni el filtro, y no lo pide al servidor', async () => {
    organizacion()
    vi.spyOn(servicioOrganizacion, 'misAsignacionesDocentes').mockResolvedValue([
      {
        id: 'asg-2',
        tipo: 'CURSO',
        vigente: true,
        aula: { id: AULA_1A.id, nombre: '1.º A' },
      } as unknown as AsignacionDocente,
    ])
    const buscar = vi
      .spyOn(servicioEstudiantes, 'buscar')
      .mockResolvedValue(
        pagina([{ ...ANA, documento: null, fecha_nacimiento: null, apoderados: null }], false),
      )
    como(['DOCENTE'], <EstudiantesPage />)

    const tabla = await screen.findByRole('table')
    expect(within(tabla).queryByRole('columnheader', { name: 'Apoderados' })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Apoderado' })).toBeNull()
    for (const llamada of buscar.mock.calls) expect(llamada[0].apoderado).toBeUndefined()
  })
})

describe('Resumen de Estudiantes', () => {
  function pagina(total: number) {
    return { total, limite: 1, desplazamiento: 0, fecha: '2026-10-19', filas: [ANA] }
  }

  test('el auxiliar ve matriculados por grado y los pendientes de aula', async () => {
    organizacion()
    vi.spyOn(servicioEstudiantes, 'buscar').mockImplementation(async (f) =>
      pagina(f.grado && f.limite === 1 ? f.grado * 10 : 41),
    )
    const sinAsignacion = vi.spyOn(servicioEstudiantes, 'sinAsignacion').mockResolvedValue({
      total: 7,
      limite: 1,
      desplazamiento: 0,
      fecha: '2026-10-19',
      filas: [],
    } as never)

    como(['AUXILIAR'], <EstudiantesPage />)

    const resumen = within(await screen.findByRole('region', { name: 'Resumen del año' }))
    expect(await resumen.findByText('150')).toBeInTheDocument()
    expect(resumen.getByText('1.º 10 · 2.º 20 · 3.º 30 · 4.º 40 · 5.º 50')).toBeInTheDocument()
    expect(await resumen.findByRole('link', { name: /Sin aula asignada\s*7/ })).toHaveAttribute(
      'href',
      '/estudiantes/sin-aula',
    )
    expect(sinAsignacion).toHaveBeenCalledWith(
      { anio_id: ANIO_2026.id, limite: 1 },
      expect.anything(),
    )
    expect(resumen.getByText('Aulas del año 2026')).toBeInTheDocument()
    expect(
      await screen.findByRole('link', { name: 'Ver ficha de Quispe Rojas, Ana' }),
    ).toHaveAttribute('href', `/estudiantes/${ANA.id}`)
  })

  test('el docente no consulta los pendientes de aula', async () => {
    organizacion()
    vi.spyOn(servicioEstudiantes, 'buscar').mockResolvedValue(pagina(3))
    const sinAsignacion = vi.spyOn(servicioEstudiantes, 'sinAsignacion')

    como(['DOCENTE'], <EstudiantesPage />)

    const resumen = within(await screen.findByRole('region', { name: 'Resumen del año' }))
    expect(resumen.getByText('Estudiantes de tus aulas')).toBeInTheDocument()
    expect(resumen.queryByText('Sin aula asignada')).toBeNull()
    expect(sinAsignacion).not.toHaveBeenCalled()
  })
})

describe('Registrar estudiante', () => {
  test('envía el documento como texto y muestra el N.º de carnet y la advertencia de homónimos', async () => {
    organizacion()
    vi.spyOn(servicioEstudiantes, 'buscar').mockResolvedValue({
      total: 0,
      limite: 20,
      desplazamiento: 0,
      fecha: '2026-10-19',
      filas: [],
    })
    const registrar = vi.spyOn(servicioEstudiantes, 'registrar').mockResolvedValue({
      estudiante: FICHA,
      advertencias: [
        {
          codigo: 'homonimos',
          cantidad: 1,
          caso_id: null,
          mensaje: 'Ya hay estudiantes con los mismos apellidos y nombres.',
        },
      ],
    })
    const usuario = userEvent.setup()
    como(['AUXILIAR'], <EstudiantesPage />)

    await usuario.click(await screen.findByRole('button', { name: /Registrar estudiante/ }))
    const dialogo = await screen.findByRole('dialog', { name: /Registrar estudiante/ })
    await usuario.type(within(dialogo).getByLabelText('Apellidos'), 'Quispe Rojas')
    await usuario.type(within(dialogo).getByLabelText('Nombres'), 'Ana')
    await usuario.type(within(dialogo).getByLabelText('Número de documento'), '01234567')
    await usuario.type(within(dialogo).getByLabelText('Fecha de nacimiento'), '2012-05-01')
    await usuario.selectOptions(within(dialogo).getByLabelText('Aula'), AULA_1A.id)
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar' }))

    expect(registrar).toHaveBeenCalledTimes(1)
    expect(registrar.mock.calls[0]![1]).toMatchObject({
      tipo_documento: 'DNI',
      numero_documento: '01234567',
      aula_id: AULA_1A.id,
      fecha_nacimiento: '2012-05-01',
    })
    expect(await screen.findByText(/con el N\.º de carnet EST-000001/)).toBeInTheDocument()
    expect(
      screen.getByText('Ya hay estudiantes con los mismos apellidos y nombres.'),
    ).toBeInTheDocument()
  })

  test('un DNI con formato inválido no se envía', async () => {
    organizacion()
    vi.spyOn(servicioEstudiantes, 'buscar').mockResolvedValue({
      total: 0,
      limite: 20,
      desplazamiento: 0,
      fecha: '2026-10-19',
      filas: [],
    })
    const registrar = vi.spyOn(servicioEstudiantes, 'registrar')
    const usuario = userEvent.setup()
    como(['ADMIN'], <EstudiantesPage />)

    await usuario.click(await screen.findByRole('button', { name: /Registrar estudiante/ }))
    const dialogo = await screen.findByRole('dialog', { name: /Registrar estudiante/ })
    await usuario.type(within(dialogo).getByLabelText('Número de documento'), '1234567')
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar' }))

    expect(within(dialogo).getByText(/Formato: 8 dígitos/)).toBeInTheDocument()
    expect(registrar).not.toHaveBeenCalled()
  })
})

describe('FichaEstudiantePage', () => {
  test('muestra las asignaciones anuladas al compensar un lote (RF-IMP-09)', async () => {
    organizacion()
    vi.spyOn(servicioEstudiantes, 'obtener').mockResolvedValue({
      ...FICHA,
      aula: null,
      asignaciones: [],
      asignaciones_anuladas: [
        {
          id: 'asig-9',
          aula: '5.º A',
          anio: 2026,
          inicio: '2026-03-16',
          fin: '2026-12-18',
          anulada_en: '2026-03-21T15:00:00Z',
          anulada_por: 'María Gómez',
          motivo: 'Importada en el aula equivocada',
        },
      ],
    })
    como(['ADMIN'], <FichaEstudiantePage />, '/estudiantes/est-1')

    expect(
      await screen.findByRole('heading', { name: 'Asignaciones anuladas' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/por María Gómez: Importada en el aula equivocada/)).toBeInTheDocument()
    expect(screen.getByText('Sin aulas asignadas.')).toBeInTheDocument()
  })

  test('el auxiliar no puede elegir FALLECIMIENTO; el administrador sí', async () => {
    organizacion()
    vi.spyOn(servicioEstudiantes, 'obtener').mockResolvedValue(FICHA)
    const usuario = userEvent.setup()
    const { unmount } = como(['AUXILIAR'], <FichaEstudiantePage />, '/estudiantes/est-1')

    await usuario.click(await screen.findByRole('button', { name: /Traslado o retiro/ }))
    let causa = within(await screen.findByRole('dialog')).getByLabelText('Causa')
    expect(within(causa).queryByRole('option', { name: 'Fallecimiento' })).toBeNull()
    unmount()

    como(['ADMIN'], <FichaEstudiantePage />, '/estudiantes/est-1')
    await usuario.click(await screen.findByRole('button', { name: /Traslado o retiro/ }))
    causa = within(await screen.findByRole('dialog')).getByLabelText('Causa')
    expect(within(causa).getByRole('option', { name: 'Fallecimiento' })).toBeInTheDocument()
  })

  test('el cambio de aula envía la nueva aula, la fecha efectiva y el motivo', async () => {
    organizacion()
    vi.spyOn(servicioEstudiantes, 'obtener').mockResolvedValue(FICHA)
    const cambiar = vi
      .spyOn(servicioEstudiantes, 'cambiarAula')
      .mockResolvedValue({ estudiante: FICHA, advertencias: [] })
    const usuario = userEvent.setup()
    como(['AUXILIAR'], <FichaEstudiantePage />, '/estudiantes/est-1')

    await usuario.click(await screen.findByRole('button', { name: /Cambiar de aula/ }))
    const dialogo = await screen.findByRole('dialog', { name: 'Cambiar de aula' })
    const selector = within(dialogo).getByLabelText('Nueva aula')
    expect(within(selector).queryByRole('option', { name: '1.º A' })).toBeNull()
    await usuario.selectOptions(selector, AULA_1B.id)
    const fecha = within(dialogo).getByLabelText('Fecha efectiva')
    await usuario.clear(fecha)
    await usuario.type(fecha, '2026-05-04')
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Reubicación por pedido')
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar de aula' }))

    expect(cambiar).toHaveBeenCalledWith(expect.any(String), 'est-1', {
      aula_id: AULA_1B.id,
      fecha_efectiva: '2026-05-04',
      motivo: 'Reubicación por pedido',
      correccion_grado: false,
    })
    expect(await screen.findByText('Cambio de aula registrado.')).toBeInTheDocument()
  })

  test('el cambio de aula solo ofrece secciones del mismo grado (N-232)', async () => {
    organizacion()
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A, AULA_1B, AULA_2A])
    vi.spyOn(servicioEstudiantes, 'obtener').mockResolvedValue(FICHA)
    const usuario = userEvent.setup()
    como(['AUXILIAR'], <FichaEstudiantePage />, '/estudiantes/est-1')

    await usuario.click(await screen.findByRole('button', { name: /Cambiar de aula/ }))
    const dialogo = await screen.findByRole('dialog', { name: 'Cambiar de aula' })
    const selector = within(dialogo).getByLabelText('Nueva aula')
    expect(await within(selector).findByRole('option', { name: '1.º B' })).toBeInTheDocument()
    expect(within(selector).queryByRole('option', { name: '2.º A' })).toBeNull()
    expect(within(dialogo).queryByLabelText(/Corregir un grado/)).toBeNull()
  })

  test('el administrador corrige un grado registrado por error (N-232)', async () => {
    organizacion()
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A, AULA_1B, AULA_2A])
    vi.spyOn(servicioEstudiantes, 'obtener').mockResolvedValue(FICHA)
    const cambiar = vi
      .spyOn(servicioEstudiantes, 'cambiarAula')
      .mockResolvedValue({ estudiante: FICHA, advertencias: [] })
    const usuario = userEvent.setup()
    como(['ADMIN'], <FichaEstudiantePage />, '/estudiantes/est-1')

    await usuario.click(await screen.findByRole('button', { name: /Cambiar de aula/ }))
    let dialogo = await screen.findByRole('dialog', { name: 'Cambiar de aula' })
    await usuario.click(within(dialogo).getByLabelText(/Corregir un grado registrado por error/))
    dialogo = await screen.findByRole('dialog', { name: 'Corregir el grado' })
    expect(
      within(dialogo).getByText('Solo para corregir un error de registro.'),
    ).toBeInTheDocument()
    const selector = within(dialogo).getByLabelText('Nueva aula')
    expect(within(selector).queryByRole('option', { name: '1.º B' })).toBeNull()
    await usuario.selectOptions(selector, AULA_2A.id)
    const fecha = within(dialogo).getByLabelText('Fecha efectiva')
    await usuario.clear(fecha)
    await usuario.type(fecha, '2026-05-04')
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Se registró en 1.º por error')
    await usuario.click(within(dialogo).getByRole('button', { name: 'Corregir el grado' }))

    expect(cambiar).toHaveBeenCalledWith(expect.any(String), 'est-1', {
      aula_id: AULA_2A.id,
      fecha_efectiva: '2026-05-04',
      motivo: 'Se registró en 1.º por error',
      correccion_grado: true,
    })
  })

  test('el docente ve solo nombre, N.º de carnet y aula', async () => {
    organizacion()
    vi.spyOn(servicioEstudiantes, 'obtener').mockResolvedValue({
      ...FICHA,
      documento: null,
      fecha_nacimiento: null,
      documentos: null,
      asignaciones: null,
      creado_en: null,
      casos_abiertos: null,
    })

    como(['DOCENTE'], <FichaEstudiantePage />, '/estudiantes/est-1')

    expect(await screen.findByText('Quispe Rojas, Ana')).toBeInTheDocument()
    expect(screen.getByText('Aula: 1.º A')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Documentos' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Corregir datos/ })).toBeNull()
  })
})

describe('Asistencia en la ficha', () => {
  afterEach(() => vi.useRealTimers())

  test('muestra la del mes y la del año escolar en su aula vigente', async () => {
    vi.useFakeTimers({ now: new Date('2026-10-21T15:00:00Z'), toFake: ['Date'] })
    const usuario = userEvent.setup()
    organizacion()
    vi.spyOn(servicioEstudiantes, 'obtener').mockResolvedValue(FICHA)
    const conteo = {
      puntuales: 12,
      tardanzas: 2,
      tardanzas_justificadas: 0,
      faltas: 1,
      justificadas: 0,
      pendientes: 0,
      porcentaje: 93.3,
    }
    const estadisticas = vi.spyOn(servicioReportes, 'estadisticas').mockResolvedValue({
      desde: '2026-10-01',
      hasta: '2026-10-21',
      alcance: 'AULA',
      total: conteo,
      grados: [],
      aulas: [],
      estudiantes: [
        { ...conteo, estudiante_id: FICHA.id, codigo: FICHA.codigo, apellidos: 'X', nombres: 'Y' },
      ],
    })

    como(['AUXILIAR'], <FichaEstudiantePage />, `/estudiantes/${FICHA.id}`)

    const seccion = within(await screen.findByRole('region', { name: 'Asistencia' }))
    expect(await seccion.findByRole('img', { name: /Puntuales: 12/ })).toBeInTheDocument()
    expect(seccion.getByText('93,3 %')).toBeInTheDocument()
    expect(estadisticas).toHaveBeenLastCalledWith(
      { desde: '2026-10-01', hasta: '2026-10-21', alcance: 'AULA', aula_id: AULA_1A.id },
      expect.anything(),
    )

    await usuario.click(seccion.getByRole('button', { name: 'Año escolar' }))
    expect(estadisticas).toHaveBeenLastCalledWith(
      { desde: '2026-03-16', hasta: '2026-10-21', alcance: 'AULA', aula_id: AULA_1A.id },
      expect.anything(),
    )
  })

  test('desde Estadísticas abre con el mismo periodo', async () => {
    vi.useFakeTimers({ now: new Date('2026-10-21T15:00:00Z'), toFake: ['Date'] })
    organizacion()
    vi.spyOn(servicioEstudiantes, 'obtener').mockResolvedValue(FICHA)
    const estadisticas = vi.spyOn(servicioReportes, 'estadisticas').mockResolvedValue({
      desde: '2026-10-01',
      hasta: '2026-10-20',
      alcance: 'AULA',
      total: { ...ESTADISTICA_VACIA },
      grados: [],
      aulas: [],
      estudiantes: [],
    })

    como(
      ['AUXILIAR'],
      <FichaEstudiantePage />,
      `/estudiantes/${FICHA.id}?desde=2026-10-01&hasta=2026-10-20`,
    )

    const seccion = within(await screen.findByRole('region', { name: 'Asistencia' }))
    expect(seccion.getByRole('button', { name: 'Periodo elegido' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    // Hasta ayer: lo registrado hoy no entra. La consulta sale cuando ya se conoce el aula:
    // se espera a que ocurra en vez de mirarla en un instante fijo (prueba intermitente, P9).
    await waitFor(() =>
      expect(estadisticas).toHaveBeenLastCalledWith(
        { desde: '2026-10-01', hasta: '2026-10-20', alcance: 'AULA', aula_id: AULA_1A.id },
        expect.anything(),
      ),
    )
    expect(await seccion.findByText('Aún no tiene registros en este periodo.')).toBeInTheDocument()
  })
})

const ESTADISTICA_VACIA = {
  puntuales: 0,
  tardanzas: 0,
  tardanzas_justificadas: 0,
  faltas: 0,
  justificadas: 0,
  pendientes: 0,
  porcentaje: null,
}
