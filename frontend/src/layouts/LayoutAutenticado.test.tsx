import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ContextoSesion, type ValorSesion } from '../auth/contexto'
import { REFRESCO_AUTOMATICO_MS } from '../hooks/useConsulta'
import type { RolPersonal } from '../types/acceso'
import { ADMIN } from '../features/organizacion/pruebas'
import { servicioAlertas } from '../services/alertas'
import { servicioCorrecciones } from '../services/correcciones'
import { servicioIncidencias } from '../services/incidencias'
import { servicioMensual } from '../services/mensual'
import { servicioVinculos } from '../services/vinculos'
import { LayoutAutenticado } from './LayoutAutenticado'

function como(roles: RolPersonal[], estado: 'autenticado' | 'sin_conexion' = 'autenticado') {
  const valor: ValorSesion = {
    sesion: { estado, cuenta: { ...ADMIN, roles } },
    ingresar: vi.fn(),
    completarIngreso: vi.fn(),
    cerrarSesion: vi.fn(),
    reintentar: vi.fn(),
  }
  return render(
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
}

const enlaces = () =>
  within(screen.getByRole('navigation', { name: 'Principal' }))
    .getAllByRole('link')
    .map((enlace) => enlace.textContent)

describe('LayoutAutenticado', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  test('el administrador ve todos los grupos del menú', () => {
    como(['ADMIN'])

    expect(enlaces()).toEqual([
      'Inicio',
      'Incidencias',
      'Escáner',
      'Registro manual',
      'Movimientos',
      'Pendientes de salida',
      'Cierre del día',
      'Cierre mensual',
      'Corregir asistencia',
      'Justificaciones',
      'Suspensiones',
      'Casos en revisión',
      'Alertas de asistencia',
      'Relación diaria',
      'Reporte mensual',
      'Estadísticas',
      'Actividad',
      'Auditoría',
      'Estudiantes',
      'Carnets QR',
      'Solicitudes de apoderados',
      'Personal',
      'Asignación docente',
      'Configuración',
      'Mi familia',
      'Ayuda',
    ])
    // Organización escolar e institución van dentro de Configuración (submenú propio).
    expect(screen.queryByText('Organización escolar')).toBeNull()
  })

  test('el docente solo ve lo suyo y no aparecen grupos vacíos', () => {
    como(['DOCENTE'])

    // Estadísticas: el tutor ve las de sus tutorías (Base §5).
    expect(enlaces()).toEqual([
      'Inicio',
      'Incidencias',
      'Alertas de asistencia',
      'Relación diaria',
      'Estadísticas',
      'Estudiantes',
      'Carnets QR',
      'Mi familia',
      'Ayuda',
    ])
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
    como(['AUXILIAR'])

    const enlace = screen.getByRole('link', { name: /Casos en revisión/ })
    expect(await within(enlace).findByText('4')).toBeInTheDocument()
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
    como(['ADMIN'])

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

  test('la campana despliega los últimos avisos sin cambiar de pantalla', async () => {
    const usuario = userEvent.setup()
    vi.spyOn(servicioMensual, 'avisos').mockResolvedValue({
      no_leidos: 1,
      avisos: [
        {
          id: 'a1',
          tipo: 'MES_CERRADO',
          titulo: 'Se cerró setiembre de 1.º A',
          referencia: {},
          creado_en: '2026-10-01T15:00:00Z',
          leido_en: null,
        },
      ],
    })
    como(['AUXILIAR'])

    const barra = within(screen.getByRole('banner'))
    expect(barra.getByText('MG')).toBeInTheDocument()
    const campana = await barra.findByRole('button', { name: 'Avisos, 1 sin leer' })
    await usuario.click(campana)

    const panel = screen.getByRole('region', { name: 'Avisos' })
    expect(within(panel).getByText('Se cerró setiembre de 1.º A')).toBeInTheDocument()
    expect(within(panel).getByRole('link', { name: 'Ver todos los avisos' })).toHaveAttribute(
      'href',
      '/avisos',
    )
    expect(screen.getByText('Contenido')).toBeInTheDocument()
    await usuario.keyboard('{Escape}')
    expect(screen.queryByRole('region', { name: 'Avisos' })).toBeNull()
    expect(campana).toHaveAttribute('aria-expanded', 'false')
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

  test('la barra superior tiene el «?» de la pantalla actual (RF-AYU-01)', async () => {
    como(['AUXILIAR'])

    await userEvent.click(screen.getByRole('button', { name: 'Ayuda de esta pantalla' }))

    expect(
      within(screen.getByRole('dialog')).getByRole('heading', { name: 'Estudiantes' }),
    ).toBeInTheDocument()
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
