import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from 'vitest'

import { ErrorApi } from '../../services/api'
import { servicioOrganizacion } from '../../services/organizacion'
import { servicioPersonal } from '../../services/personal'
import { servicioReportes } from '../../services/reportes'
import type { CuentaActual, FichaPersonal } from '../../types/acceso'
import type { AsignacionDocente } from '../../types/organizacion'
import type { FilaAuditoria } from '../../types/reportes'
import { ADMIN, ANIO_2026, AULA_1A, renderizarAutenticado } from '../organizacion/pruebas'
import { FichaPersonalPage } from './FichaPersonalPage'

const AUXILIAR: CuentaActual = {
  ...ADMIN,
  id: 'aux-1',
  nombres: 'Luis',
  apellidos: 'Benites',
  roles: ['AUXILIAR'],
}

function ficha(cambios: Partial<FichaPersonal>): FichaPersonal {
  return {
    id: 'doc-1',
    nombres: 'Ana',
    apellidos: 'Ruiz',
    correo: 'ana@prueba.pe',
    roles: ['DOCENTE'],
    estado: 'ACTIVA',
    activacion_pendiente: false,
    ultimo_ingreso: '2026-10-20T13:00:00Z',
    creada_en: '2026-03-01T12:00:00Z',
    ultima_actividad: '2026-10-20T14:00:00Z',
    ...cambios,
  }
}
const TUTORIA: AsignacionDocente = {
  id: 'asig-1',
  cuenta: { id: 'doc-1', nombres: 'Ana', apellidos: 'Ruiz', correo: 'ana@prueba.pe' },
  aula: { id: AULA_1A.id, anio_id: ANIO_2026.id, anio: 2026, nombre: '1.º A', estado: 'ACTIVA' },
  tipo: 'TUTORIA',
  inicio: '2026-03-16',
  fin: '2026-12-18',
  vigente: true,
  motivo_termino: null,
  creada_en: '2026-10-19T20:00:00Z',
}
const INICIO_SESION: FilaAuditoria = {
  id: 9,
  ocurrido_en: '2026-10-20T13:00:00Z',
  tipo_actor: 'USUARIO',
  actor_id: 'aux-1',
  actor: 'Luis Benites',
  accion: 'sesion.inicio',
  entidad: 'sesion',
  entidad_id: 's-1',
  objeto: null,
  motivo: null,
  antes: null,
  despues: null,
  request_id: null,
}

let auditoria: MockInstance<typeof servicioReportes.auditoria>
let obtener: MockInstance<typeof servicioPersonal.obtener>

function abrir(id: string, cuenta: CuentaActual = ADMIN) {
  return renderizarAutenticado(
    <Routes>
      <Route path="/personal/:id" element={<FichaPersonalPage />} />
    </Routes>,
    cuenta,
    `/personal/${id}`,
  )
}

beforeEach(() => {
  obtener = vi.spyOn(servicioPersonal, 'obtener').mockResolvedValue(ficha({}))
  auditoria = vi
    .spyOn(servicioReportes, 'auditoria')
    .mockResolvedValue({ total: 1, limite: 25, desplazamiento: 0, filas: [INICIO_SESION] })
  vi.spyOn(servicioReportes, 'actividad').mockResolvedValue({
    desde: '2026-09-20',
    hasta: '2026-10-20',
    personas: [
      {
        cuenta_id: 'otra',
        nombre: 'Otra Persona',
        ingresos_qr: 99,
        ingresos_manuales: 0,
        salidas: 0,
        retornos: 0,
        correcciones: 0,
        cierres_diarios: 0,
        cierres_mensuales: 0,
      },
      {
        cuenta_id: 'aux-1',
        nombre: 'Luis Benites',
        ingresos_qr: 12,
        ingresos_manuales: 3,
        salidas: 10,
        retornos: 1,
        correcciones: 2,
        cierres_diarios: 4,
        cierres_mensuales: 0,
      },
    ],
    automaticos: null,
  })
  vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
  vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
  vi.spyOn(servicioOrganizacion, 'listarAsignacionesDocentes').mockResolvedValue([TUTORIA])
})
afterEach(() => vi.restoreAllMocks())

const pestanas = () => screen.getAllByRole('tab').map((t) => t.textContent)

describe('FichaPersonalPage (N-175)', () => {
  test('el administrador ve la ficha completa de un docente', async () => {
    abrir('doc-1')
    expect(await screen.findByRole('heading', { name: 'Ana Ruiz' })).toBeInTheDocument()
    expect(obtener.mock.calls[0]![0]).toBe('doc-1')
    expect(pestanas()).toEqual([
      'Datos y roles',
      'Aulas',
      'Actividad',
      'Cambios que hizo',
      'Cambios en su cuenta',
    ])
    for (const boton of ['Corregir nombres', 'Roles', 'Desactivar']) {
      expect(screen.getByRole('button', { name: boton })).toBeInTheDocument()
    }
  })

  test('en «Aulas», el administrador ve las asignaciones y asigna desde la ficha', async () => {
    abrir('doc-1')
    await userEvent.click(await screen.findByRole('tab', { name: 'Aulas' }))
    const tabla = await screen.findByRole('table', { name: 'Asignaciones de Ana Ruiz' })
    expect(within(tabla).getByText('1.º A')).toBeInTheDocument()
    expect(within(tabla).getByText('Tutoría')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Nueva asignación' }))
    const dialogo = screen.getByRole('dialog', { name: /Nueva asignación de Ana Ruiz/ })
    // El docente ya está elegido: no se pregunta.
    expect(within(dialogo).queryByLabelText('Docente')).toBeNull()
  })

  test('el administrador ve los cambios que se hicieron en la cuenta', async () => {
    abrir('doc-1')
    await userEvent.click(await screen.findByRole('tab', { name: 'Cambios en su cuenta' }))
    await screen.findByRole('listitem', { name: /inició sesión/ })
    expect(auditoria.mock.lastCall![0]).toMatchObject({ entidad: 'cuenta', entidad_id: 'doc-1' })
  })

  test('el auxiliar abre su propia ficha: corrige sus nombres, pero no sus roles ni su estado', async () => {
    obtener.mockResolvedValue(
      ficha({ id: 'aux-1', nombres: 'Luis', apellidos: 'Benites', roles: ['AUXILIAR'] }),
    )
    abrir('aux-1', AUXILIAR)
    expect(await screen.findByRole('heading', { name: 'Luis Benites' })).toBeInTheDocument()
    expect(pestanas()).toEqual(['Datos y roles', 'Actividad', 'Cambios que hizo'])
    expect(screen.getByRole('button', { name: 'Corregir nombres' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Roles' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Desactivar' })).toBeNull()
  })

  test('«Cambios que hizo» muestra la auditoría de esa persona, en palabras', async () => {
    obtener.mockResolvedValue(
      ficha({ id: 'aux-1', nombres: 'Luis', apellidos: 'Benites', roles: ['AUXILIAR'] }),
    )
    abrir('aux-1', AUXILIAR)
    await userEvent.click(await screen.findByRole('tab', { name: 'Cambios que hizo' }))
    expect(
      await screen.findByRole('listitem', { name: 'Luis Benites inició sesión' }),
    ).toBeInTheDocument()
    expect(auditoria.mock.lastCall![0]).toMatchObject({ actor_id: 'aux-1', desplazamiento: 0 })
  })

  test('«Actividad» muestra solo lo de esa persona y sus sesiones', async () => {
    obtener.mockResolvedValue(
      ficha({ id: 'aux-1', nombres: 'Luis', apellidos: 'Benites', roles: ['AUXILIAR'] }),
    )
    abrir('aux-1')
    await userEvent.click(await screen.findByRole('tab', { name: 'Actividad' }))
    const resumen = await screen.findByRole('region', { name: 'Resumen de actividad' })
    expect(within(resumen).getByText('Ingresos QR').nextSibling).toHaveTextContent('12')
    expect(within(resumen).queryByText('99')).toBeNull()
    expect(
      await screen.findByRole('listitem', { name: 'Luis Benites inició sesión' }),
    ).toBeInTheDocument()
    expect(auditoria.mock.lastCall![0]).toMatchObject({ actor_id: 'aux-1', temas: ['sesion'] })
  })

  test('si el servidor niega la ficha, lo dice', async () => {
    obtener.mockRejectedValue(
      new ErrorApi({
        tipo: 'http',
        estado: 403,
        codigo: 'permiso_denegado',
        mensaje: 'Solo puedes ver tu propia ficha.',
      }),
    )
    abrir('admin-1', AUXILIAR)
    expect(await screen.findByText('Solo puedes ver tu propia ficha.')).toBeInTheDocument()
  })
})
