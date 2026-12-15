import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ContextoSesion, type ValorSesion } from '../auth/contexto'
import { REFRESCO_AUTOMATICO_MS } from '../hooks/useConsulta'
import type { RolPersonal } from '../types/acceso'
import type { AsignacionDocente } from '../types/organizacion'
import { encolar, fechaEscolar } from '../features/asistencia/colaEscaner'
import { ADMIN } from '../features/organizacion/pruebas'
import { servicioAlertas } from '../services/alertas'
import { servicioCorrecciones } from '../services/correcciones'
import { servicioIncidencias } from '../services/incidencias'
import { servicioMensual } from '../services/mensual'
import { servicioOrganizacion } from '../services/organizacion'
import { servicioVinculos } from '../services/vinculos'
import { LayoutAutenticado } from './LayoutAutenticado'

function como(
  roles: RolPersonal[],
  estado: 'autenticado' | 'sin_conexion' = 'autenticado',
  ruta = '/estudiantes',
) {
  const valor: ValorSesion = {
    sesion: { estado, cuenta: { ...ADMIN, roles } },
    ingresar: vi.fn(),
    completarIngreso: vi.fn(),
    cerrarSesion: vi.fn(),
    reintentar: vi.fn(),
  }
  return render(
    <ContextoSesion.Provider value={valor}>
      <MemoryRouter initialEntries={[ruta]}>
        <Routes>
          <Route element={<LayoutAutenticado />}>
            <Route path="*" element={<p>Contenido</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </ContextoSesion.Provider>,
  )
}

const menu = () => within(screen.getByRole('navigation', { name: 'Principal' }))
/** Todos los enlaces del menú, también los de submenús plegados (siguen en el documento). */
const enlaces = () =>
  menu()
    .getAllByRole('link', { hidden: true })
    .map((enlace) => enlace.textContent)
const submenus = () =>
  menu()
    .getAllByRole('button')
    .map((boton) => boton.textContent)

describe('LayoutAutenticado', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  test('si una pantalla falla al dibujarse, el menú sigue y se ofrece volver a intentar (12-12-2026)', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    function Rota(): never {
      throw new Error('fallo de prueba')
    }
    render(
      <ContextoSesion.Provider
        value={{
          sesion: { estado: 'autenticado', cuenta: { ...ADMIN, roles: ['ADMIN'] } },
          ingresar: vi.fn(),
          completarIngreso: vi.fn(),
          cerrarSesion: vi.fn(),
          reintentar: vi.fn(),
        }}
      >
        <MemoryRouter initialEntries={['/estudiantes']}>
          <Routes>
            <Route element={<LayoutAutenticado />}>
              <Route path="*" element={<Rota />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </ContextoSesion.Provider>,
    )
    expect(screen.getByText('Algo salió mal al mostrar esta pantalla.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Volver a intentar' })).toBeInTheDocument()
    expect(menu().getByRole('link', { name: 'Inicio' })).toBeInTheDocument()
  })

  test('el administrador ve todos los grupos del menú, agrupados en submenús (W15)', () => {
    como(['ADMIN'])

    expect(submenus()).toEqual([
      'Registrar asistencia',
      'Seguimiento',
      'Cierres y correcciones',
      'Reportes',
      'Estudiantes y personal',
    ])
    expect(enlaces()).toEqual([
      'Inicio',
      'Incidencias',
      'Escáner',
      'Registro manual',
      'Salidas y regresos',
      'Sin salida registrada',
      'Asistencia del día',
      'Justificaciones',
      'Suspensiones',
      'Registros por revisar',
      'Alertas de asistencia',
      'Riesgo estimado',
      'Cerrar el día',
      'Corregir asistencia',
      'Cerrar el mes',
      'Reporte mensual',
      'Estadísticas',
      'Actividad del personal',
      'Asistente IA',
      'Estudiantes',
      'Carnets QR',
      'Solicitudes de apoderados',
      'Personal',
      'Docentes y sus aulas',
      'Configuración',
      'Mi familia',
      'Ayuda',
    ])
    // W18: «Auditoría» se abre desde «Actividad», no desde el menú.
    expect(menu().queryByRole('link', { name: 'Auditoría', hidden: true })).toBeNull()
    expect(screen.getByText('Asistencia')).toBeInTheDocument()
    expect(screen.getByText('Gestión')).toBeInTheDocument()
    // Organización escolar e institución van dentro de Configuración (submenú propio).
    expect(screen.queryByText('Organización escolar')).toBeNull()
  })

  test('el submenú de la pantalla actual viene desplegado; los demás se despliegan al tocarlos', async () => {
    const usuario = userEvent.setup()
    como(['AUXILIAR'])

    // La pantalla de prueba es /estudiantes: su grupo está desplegado.
    expect(menu().getByRole('button', { name: 'Estudiantes y personal' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    expect(menu().getByRole('link', { name: 'Estudiantes' })).toBeVisible()
    const control = menu().getByRole('button', { name: 'Registrar asistencia' })
    expect(control).toHaveAttribute('aria-expanded', 'false')
    expect(menu().queryByRole('link', { name: 'Escáner' })).toBeNull()

    await usuario.click(control)
    expect(control).toHaveAttribute('aria-expanded', 'true')
    expect(menu().getByRole('link', { name: 'Escáner' })).toBeVisible()

    await usuario.click(control)
    expect(menu().queryByRole('link', { name: 'Escáner' })).toBeNull()
  })

  test('el recorrido guiado despliega solo el submenú de la entrada que señala', async () => {
    localStorage.clear()
    como(['AUXILIAR'], 'autenticado', '/')

    const recorrido = await screen.findByRole('dialog', { name: 'Recorrido guiado' })
    const usuario = userEvent.setup()
    // Paso 1: Inicio (suelta). Paso 2: Escáner, dentro de «Registrar asistencia».
    await usuario.click(within(recorrido).getByRole('button', { name: 'Siguiente' }))
    expect(menu().getByRole('button', { name: 'Registrar asistencia' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    expect(menu().getByRole('link', { name: 'Escáner' })).toHaveAttribute('data-ayuda-actual', '')
    expect(menu().getByRole('button', { name: 'Estudiantes y personal' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
  })

  test('la tutora ve «Solicitudes de apoderados» con su contador (N-210)', async () => {
    vi.spyOn(servicioOrganizacion, 'misAsignacionesDocentes').mockResolvedValue([
      {
        id: 'asg-1',
        tipo: 'TUTORIA',
        vigente: true,
        aula: { id: 'aula-1a', nombre: '1.º A' },
      } as unknown as AsignacionDocente,
    ])
    const contador = vi.spyOn(servicioVinculos, 'contador').mockResolvedValue({ pendientes: 2 })
    como(['DOCENTE'])

    const enlace = await menu().findByRole('link', {
      name: /Solicitudes de apoderados/,
      hidden: true,
    })
    // El contador llega después que la tutoría: se espera a que aparezca.
    await waitFor(() => expect(enlace).toHaveTextContent('2 pendientes'))
    expect(contador).toHaveBeenCalled()
  })

  test('la tutora la ve antes del primer día, cuando su tutoría aún no está vigente (N-215)', async () => {
    vi.spyOn(servicioOrganizacion, 'misAsignacionesDocentes').mockResolvedValue([
      {
        id: 'asg-1',
        tipo: 'TUTORIA',
        vigente: false,
        vigente_al_empezar: true,
        aula: { id: 'aula-5a', nombre: '5.º A' },
      } as unknown as AsignacionDocente,
    ])
    vi.spyOn(servicioVinculos, 'contador').mockResolvedValue({ pendientes: 1 })
    como(['DOCENTE'])

    const enlace = await menu().findByRole('link', {
      name: /Solicitudes de apoderados/,
      hidden: true,
    })
    await waitFor(() => expect(enlace).toHaveTextContent('1 pendiente'))
  })

  test('una tutoría que empieza después del primer día todavía no la muestra', async () => {
    vi.spyOn(servicioOrganizacion, 'misAsignacionesDocentes').mockResolvedValue([
      {
        id: 'asg-1',
        tipo: 'TUTORIA',
        vigente: false,
        vigente_al_empezar: false,
        aula: { id: 'aula-5c', nombre: '5.º C' },
      } as unknown as AsignacionDocente,
    ])
    const contador = vi.spyOn(servicioVinculos, 'contador')
    como(['DOCENTE'])

    await waitFor(() => expect(servicioOrganizacion.misAsignacionesDocentes).toHaveBeenCalled())
    expect(
      menu().queryByRole('link', { name: /Solicitudes de apoderados/, hidden: true }),
    ).toBeNull()
    expect(contador).not.toHaveBeenCalled()
  })

  test('un docente sin tutoría no ve «Solicitudes de apoderados»', async () => {
    vi.spyOn(servicioOrganizacion, 'misAsignacionesDocentes').mockResolvedValue([])
    const contador = vi.spyOn(servicioVinculos, 'contador')
    como(['DOCENTE'])

    await waitFor(() => expect(servicioOrganizacion.misAsignacionesDocentes).toHaveBeenCalled())
    expect(
      menu().queryByRole('link', { name: /Solicitudes de apoderados/, hidden: true }),
    ).toBeNull()
    expect(contador).not.toHaveBeenCalled()
  })

  test('el docente solo ve lo suyo, todo suelto: sin grupos que abrir (05-12-2026)', () => {
    como(['DOCENTE'])

    // Estadísticas: el tutor ve las de sus tutorías (Base §5).
    expect(enlaces()).toEqual([
      'Inicio',
      'Incidencias',
      'Asistencia del día',
      'Alertas de asistencia',
      'Estadísticas',
      'Estudiantes',
      'Carnets QR',
      'Mi familia',
      'Ayuda',
    ])
    expect(menu().queryAllByRole('button', { expanded: false })).toEqual([])
    expect(menu().queryAllByRole('button', { expanded: true })).toEqual([])
    expect(menu().getByRole('link', { name: 'Asistencia del día' })).toBeVisible()
    expect(menu().getByRole('link', { name: 'Carnets QR' })).toBeVisible()
    expect(screen.queryByText('Organización escolar')).toBeNull()
    expect(screen.queryByText('Configuración')).toBeNull()
  })

  test('el auxiliar ve en el menú cuántas incidencias puede asumir (N-93)', async () => {
    vi.spyOn(servicioIncidencias, 'contador').mockResolvedValue({ por_asumir: 2 })
    como(['AUXILIAR'])

    const enlace = screen.getByRole('link', { name: /Incidencias/ })
    expect(await within(enlace).findByText('2')).toBeInTheDocument()
    expect(enlace).toHaveTextContent('Incidencias2 por asumir')
  })

  test('el contador de incidencias se actualiza solo, sin recargar (W21)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      vi.spyOn(servicioIncidencias, 'contador')
        .mockResolvedValueOnce({ por_asumir: 0 })
        .mockResolvedValue({ por_asumir: 1 })
      como(['AUXILIAR'])
      const enlace = screen.getByRole('link', { name: /Incidencias/ })
      await waitFor(() => expect(servicioIncidencias.contador).toHaveBeenCalledTimes(1))
      expect(within(enlace).queryByText('1')).not.toBeInTheDocument()

      await act(async () => void (await vi.advanceTimersByTimeAsync(REFRESCO_AUTOMATICO_MS)))

      expect(await within(enlace).findByText('1')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  test('el administrador ve las solicitudes de apoderados pendientes (N-125)', async () => {
    vi.spyOn(servicioVinculos, 'contador').mockResolvedValue({ pendientes: 3 })
    como(['ADMIN'])

    const enlace = screen.getByRole('link', { name: /Solicitudes de apoderados/ })
    expect(await within(enlace).findByText('3')).toBeInTheDocument()
    expect(enlace).toHaveTextContent('3 pendientes')
  })

  test('el administrador y el auxiliar ven los casos abiertos en el menú (N-180)', async () => {
    vi.spyOn(servicioCorrecciones, 'casos').mockResolvedValue({
      total: 0,
      abiertos: 4,
      limite: 1,
      desplazamiento: 0,
      filas: [],
    })
    const usuario = userEvent.setup()
    como(['AUXILIAR'])

    // Plegado, el submenú «Seguimiento» muestra la suma de lo que hay por atender.
    const grupo = menu().getByRole('button', { name: /Seguimiento/ })
    expect(await within(grupo).findByText('4')).toBeInTheDocument()
    expect(grupo).toHaveTextContent('4 por atender')
    await usuario.click(grupo)
    const enlace = screen.getByRole('link', { name: /Registros por revisar/ })
    expect(within(enlace).getByText('4')).toBeInTheDocument()
    expect(enlace).toHaveTextContent('4 abiertos')
  })

  test('el administrador y el auxiliar ven las alertas de asistencia abiertas en el menú (N-205)', async () => {
    vi.spyOn(servicioAlertas, 'listar').mockResolvedValue({
      total: 0,
      abiertas: 5,
      limite: 1,
      desplazamiento: 0,
      filas: [],
    })
    como(['ADMIN'], undefined, '/asistencia/alertas')

    const enlace = screen.getByRole('link', { name: /Alertas de asistencia/ })
    expect(await within(enlace).findByText('5')).toBeInTheDocument()
    expect(enlace).toHaveTextContent('5 abiertas')
    expect(servicioAlertas.listar).toHaveBeenCalledWith(
      { estado: 'ABIERTA', limite: 1, desplazamiento: 0 },
      expect.anything(),
    )
  })

  test('sin conexión avisa que solo funciona el escáner y no consulta al servidor (N-199)', () => {
    const consultas = [
      vi.spyOn(servicioIncidencias, 'contador'),
      vi.spyOn(servicioVinculos, 'contador'),
      vi.spyOn(servicioCorrecciones, 'casos'),
      vi.spyOn(servicioAlertas, 'listar'),
      vi.spyOn(servicioMensual, 'avisos'),
    ]
    como(['AUXILIAR'], 'sin_conexion')

    expect(screen.getByText(/Sin conexión: solo funciona el escáner/)).toBeInTheDocument()
    for (const consulta of consultas) expect(consulta).not.toHaveBeenCalled()
    // El menú y el cambio de operador siguen ahí.
    expect(screen.getByRole('button', { name: /Cerrar sesión/ })).toBeInTheDocument()
  })

  test('al docente no se le consulta el contador', () => {
    const contador = vi.spyOn(servicioIncidencias, 'contador')
    como(['DOCENTE'])

    expect(screen.getByRole('link', { name: 'Incidencias' })).toBeInTheDocument()
    expect(contador).not.toHaveBeenCalled()
  })

  test('marca la sección actual y muestra al operador con su rol', () => {
    como(['AUXILIAR'])

    expect(screen.getByRole('link', { name: 'Estudiantes' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(screen.getByText('MG')).toBeInTheDocument()
    expect(screen.getByText('Auxiliar')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /Cerrar sesión \/ cambiar operador/ }),
    ).toBeInTheDocument()
  })

  test('el auxiliar abre «Mi ficha» desde el menú (N-175)', () => {
    como(['AUXILIAR'])
    expect(screen.getByRole('link', { name: 'Mi ficha' })).toHaveAttribute(
      'href',
      '/personal/admin-1',
    )
  })

  test('el docente no ve «Mi ficha»', () => {
    como(['DOCENTE'])
    expect(screen.queryByRole('link', { name: 'Mi ficha' })).toBeNull()
  })

  test('la campana despliega los avisos sin cambiar de pantalla y, al abrirla, quedan leídos (N-222)', async () => {
    const usuario = userEvent.setup()
    const aviso = {
      id: 'a1',
      tipo: 'MES_CERRADO',
      titulo: 'Se cerró setiembre de 1.º A',
      referencia: {},
      creado_en: '2026-10-01T15:00:00Z',
      leido_en: null as string | null,
    }
    // El servidor devuelve el aviso sin leer hasta que se marca.
    let leido = false
    vi.spyOn(servicioMensual, 'avisos').mockImplementation(async () => ({
      no_leidos: leido ? 0 : 1,
      avisos: [{ ...aviso, leido_en: leido ? '2026-10-01T16:00:00Z' : null }],
    }))
    const marcar = vi.spyOn(servicioMensual, 'marcarLeidos').mockImplementation(async () => {
      leido = true
      return { marcados: 1, no_leidos: 0 }
    })
    como(['AUXILIAR'])

    const barra = within(screen.getByRole('banner'))
    expect(barra.getByText('MG')).toBeInTheDocument()
    // Mientras nadie abre la campana, nada se marca.
    const campana = await barra.findByRole('button', { name: 'Avisos, 1 sin leer' })
    expect(marcar).not.toHaveBeenCalled()
    await usuario.click(campana)

    const panel = screen.getByRole('region', { name: 'Avisos' })
    expect(within(panel).getByText('Se cerró setiembre de 1.º A')).toBeInTheDocument()
    expect(within(panel).getByRole('link', { name: 'Ver todos los avisos' })).toHaveAttribute(
      'href',
      '/avisos',
    )
    expect(screen.getByText('Contenido')).toBeInTheDocument()
    // Lo mostrado queda leído de una vez y el número baja…
    await waitFor(() => expect(marcar).toHaveBeenCalledWith(['a1']))
    await waitFor(() => expect(campana).toHaveAccessibleName('Avisos'))
    // …pero en esta vista sigue distinguido como nuevo, y ya no se marca uno por uno.
    expect(within(panel).getByText('Nuevo')).toBeInTheDocument()
    expect(within(panel).getByText('1 nuevo')).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'Marcar como leído' })).toBeNull()

    await usuario.keyboard('{Escape}')
    expect(screen.queryByRole('region', { name: 'Avisos' })).toBeNull()
    expect(campana).toHaveAttribute('aria-expanded', 'false')

    // Al volver a abrirla ya es un aviso leído más, y no se vuelve a marcar.
    await usuario.click(campana)
    const otraVez = screen.getByRole('region', { name: 'Avisos' })
    expect(await within(otraVez).findByText('Todo leído')).toBeInTheDocument()
    expect(within(otraVez).queryByText('Nuevo')).toBeNull()
    expect(marcar).toHaveBeenCalledTimes(1)
  })

  test('un aviso que ya estaba leído al marcarlo no se señala como nuevo (N-222)', async () => {
    const usuario = userEvent.setup()
    const aviso = {
      id: 'a1',
      tipo: 'MES_CERRADO',
      titulo: 'Se cerró setiembre de 1.º A',
      referencia: {},
      creado_en: '2026-10-01T15:00:00Z',
    }
    // La lista llegó sin leer, pero al marcar el servidor dice que ya lo estaba (otra pestaña,
    // o la apertura anterior de la campana que todavía no había respondido).
    let leido = false
    vi.spyOn(servicioMensual, 'avisos').mockImplementation(async () => ({
      no_leidos: leido ? 0 : 1,
      avisos: [{ ...aviso, leido_en: leido ? '2026-10-01T16:00:00Z' : null }],
    }))
    vi.spyOn(servicioMensual, 'marcarLeidos').mockImplementation(async () => {
      leido = true
      return { marcados: 0, no_leidos: 0 }
    })
    como(['AUXILIAR'])

    await usuario.click(await screen.findByRole('button', { name: 'Avisos, 1 sin leer' }))
    const panel = screen.getByRole('region', { name: 'Avisos' })
    expect(await within(panel).findByText('Todo leído')).toBeInTheDocument()
    expect(within(panel).getByText('Se cerró setiembre de 1.º A')).toBeInTheDocument()
    expect(within(panel).queryByText('Nuevo')).toBeNull()
  })

  test('la campana muestra todo lo que está sin leer, no solo los cinco últimos (N-222)', async () => {
    const usuario = userEvent.setup()
    const avisos = Array.from({ length: 8 }, (_, i) => ({
      id: `a${i}`,
      tipo: 'MES_CERRADO',
      titulo: `Aviso número ${i}`,
      referencia: {},
      creado_en: `2026-10-0${8 - i}T15:00:00Z`,
      // Los seis más recientes ya están leídos; los dos más antiguos, no.
      leido_en: i < 6 ? '2026-10-09T10:00:00Z' : null,
    }))
    vi.spyOn(servicioMensual, 'avisos').mockResolvedValue({ no_leidos: 2, avisos })
    const marcar = vi
      .spyOn(servicioMensual, 'marcarLeidos')
      .mockResolvedValue({ marcados: 2, no_leidos: 0 })
    como(['AUXILIAR'])

    await usuario.click(await screen.findByRole('button', { name: 'Avisos, 2 sin leer' }))
    const panel = screen.getByRole('region', { name: 'Avisos' })
    // Cinco últimos + los dos sin leer; el sexto, leído y antiguo, queda para «Ver todos».
    expect(within(panel).getAllByRole('listitem')).toHaveLength(7)
    expect(within(panel).queryByText('Aviso número 5')).toBeNull()
    expect(within(panel).getByText('Aviso número 7')).toBeInTheDocument()
    await waitFor(() => expect(marcar).toHaveBeenCalledWith(['a6', 'a7']))
  })

  test('un aviso de solicitud nueva abre la solicitud (N-181)', async () => {
    const usuario = userEvent.setup()
    vi.spyOn(servicioMensual, 'avisos').mockResolvedValue({
      no_leidos: 1,
      avisos: [
        {
          id: 'a2',
          tipo: 'SOLICITUD_APODERADO',
          titulo: 'Nueva solicitud de apoderado: Quispe, Ana (1.º A)',
          referencia: { vinculo_id: 'v-9', estudiante_id: 'e-1' },
          creado_en: '2026-10-27T15:00:00Z',
          leido_en: null,
        },
      ],
    })
    vi.spyOn(servicioMensual, 'marcarLeidos').mockResolvedValue({ marcados: 1, no_leidos: 0 })
    como(['AUXILIAR'])
    await usuario.click(await screen.findByRole('button', { name: 'Avisos, 1 sin leer' }))
    const panel = screen.getByRole('region', { name: 'Avisos' })
    expect(
      within(panel).getByRole('link', {
        name: 'Nueva solicitud de apoderado: Quispe, Ana (1.º A)',
      }),
    ).toHaveAttribute('href', '/apoderados/solicitudes/v-9')
  })

  test('en la computadora el menú se contrae a iconos y lo recuerda', async () => {
    const usuario = userEvent.setup()
    como(['ADMIN'])

    await usuario.click(screen.getByRole('button', { name: 'Contraer menú' }))
    const expandir = screen.getByRole('button', { name: 'Expandir menú' })
    expect(expandir).toHaveAttribute('aria-expanded', 'false')
    expect(localStorage.getItem('menu-contraido')).toBe('1')
    // Los enlaces conservan su nombre (lectores de pantalla y tooltip).
    expect(screen.getByRole('link', { name: 'Estudiantes' })).toHaveAttribute(
      'title',
      'Estudiantes',
    )

    await usuario.click(expandir)
    expect(localStorage.getItem('menu-contraido')).toBe('0')
  })

  test('el aviso de la sesión va en el pie común, no en el menú', () => {
    como(['ADMIN'])

    expect(
      within(screen.getByRole('contentinfo')).getByText(/una hora sin actividad/),
    ).toBeVisible()
    expect(within(screen.getByRole('complementary')).queryByText(/sin actividad/)).toBeNull()
  })

  test('el pie dice el plazo que informa el servidor: ocho horas para el personal (N-227)', () => {
    const valor: ValorSesion = {
      sesion: { estado: 'autenticado', cuenta: { ...ADMIN, inactividad_segundos: 28_800 } },
      ingresar: vi.fn(),
      completarIngreso: vi.fn(),
      cerrarSesion: vi.fn(),
      reintentar: vi.fn(),
    }
    render(
      <ContextoSesion.Provider value={valor}>
        <MemoryRouter initialEntries={['/estudiantes']}>
          <LayoutAutenticado />
        </MemoryRouter>
      </ContextoSesion.Provider>,
    )

    expect(
      within(screen.getByRole('contentinfo')).getByText(/8 horas\s+sin\s+actividad/),
    ).toBeVisible()
  })

  test('la barra superior tiene el «?» de la pantalla actual (RF-AYU-01)', async () => {
    como(['AUXILIAR'])

    await userEvent.click(screen.getByRole('button', { name: 'Ayuda de esta pantalla' }))

    expect(
      within(screen.getByRole('dialog')).getByRole('heading', { name: 'Estudiantes' }),
    ).toBeInTheDocument()
  })

  test('con lecturas del escáner sin enviar lo avisa en cualquier pantalla y pregunta antes de cerrar sesión', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    const hora = new Date().toISOString()
    encolar(ADMIN.id, {
      id: 'op-1',
      token: 'A'.repeat(25),
      modo: 'INGRESO',
      hora,
      fecha: fechaEscolar(new Date(hora)),
    })
    const cerrarSesion = vi.fn().mockResolvedValue(undefined)
    const valor: ValorSesion = {
      sesion: { estado: 'autenticado', cuenta: { ...ADMIN, roles: ['AUXILIAR'] } },
      ingresar: vi.fn(),
      completarIngreso: vi.fn(),
      cerrarSesion,
      reintentar: vi.fn(),
    }
    try {
      render(
        <ContextoSesion.Provider value={valor}>
          <MemoryRouter initialEntries={['/estudiantes']}>
            <Routes>
              <Route element={<LayoutAutenticado />}>
                <Route path="*" element={<p>Contenido</p>} />
              </Route>
            </Routes>
          </MemoryRouter>
        </ContextoSesion.Provider>,
      )

      expect(
        screen.getByText(/1 lectura del escáner sigue en este equipo sin enviar/),
      ).toBeVisible()
      expect(screen.getByRole('link', { name: 'Abrir el escáner' })).toHaveAttribute(
        'href',
        '/asistencia/escaner',
      )

      await userEvent.click(
        screen.getByRole('button', { name: /Cerrar sesión \/ cambiar operador/ }),
      )
      expect(await screen.findByText('Hay lecturas sin enviar')).toBeInTheDocument()
      expect(cerrarSesion).not.toHaveBeenCalled()

      await userEvent.click(screen.getByRole('button', { name: 'Cerrar sesión de todos modos' }))
      await waitFor(() => expect(cerrarSesion).toHaveBeenCalledTimes(1))
    } finally {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    }
  })

  test('el escudo lleva al inicio', () => {
    como(['ADMIN'])

    for (const enlace of screen.getAllByRole('link', { name: /Ir al inicio/ })) {
      expect(enlace).toHaveAttribute('href', '/')
    }
  })

  test('en el celular el menú se abre y se cierra con Esc', async () => {
    const usuario = userEvent.setup()
    como(['ADMIN'])
    const abrir = screen.getByRole('button', { name: 'Abrir menú' })

    await usuario.click(abrir)
    expect(abrir).toHaveAttribute('aria-expanded', 'true')
    await usuario.keyboard('{Escape}')
    expect(abrir).toHaveAttribute('aria-expanded', 'false')
  })
})
