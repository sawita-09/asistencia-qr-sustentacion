import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { servicioOrganizacion } from '../../services/organizacion'
import { servicioPersonal } from '../../services/personal'
import type { Personal } from '../../types/acceso'
import type { AsignacionDocente } from '../../types/organizacion'
import { DocentesPage } from './DocentesPage'
import { ANIO_2026, AULA_1A, renderizarAutenticado } from './pruebas'

const DOCENTE: Personal = {
  id: 'doc-1',
  nombres: 'Ana',
  apellidos: 'Ruiz',
  correo: 'ana@prueba.pe',
  roles: ['DOCENTE'],
  estado: 'ACTIVA',
  activacion_pendiente: false,
  ultimo_ingreso: null,
  creada_en: '2026-10-19T20:00:00Z',
}

const ASIGNACION: AsignacionDocente = {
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

afterEach(() => {
  vi.restoreAllMocks()
})

describe('DocentesPage', () => {
  test('lista las asignaciones y asigna varias aulas a la vez, solo a docentes (N-177)', async () => {
    const AULA_1B = { ...AULA_1A, id: 'aula-1b', seccion: 'B', nombre: '1.º B' }
    const AULA_2A = {
      ...AULA_1A,
      id: 'aula-2a',
      grado: 2,
      grado_nombre: 'SEGUNDO',
      nombre: '2.º A',
    }
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A, AULA_1B, AULA_2A])
    vi.spyOn(servicioOrganizacion, 'listarAsignacionesDocentes').mockResolvedValue([ASIGNACION])
    vi.spyOn(servicioPersonal, 'listar').mockResolvedValue({
      total: 2,
      limite: 100,
      desplazamiento: 0,
      por_rol: { ADMIN: 0, AUXILIAR: 0, DOCENTE: 0 },
      filas: [DOCENTE, { ...DOCENTE, id: 'aux-1', apellidos: 'Solís', roles: ['AUXILIAR'] }],
    })
    const aula = (a: typeof AULA_1A) => ({
      id: a.id,
      anio_id: a.anio_id,
      anio: 2026,
      nombre: a.nombre,
      estado: 'ACTIVA' as const,
    })
    const crear = vi.spyOn(servicioOrganizacion, 'crearAsignacionesDocentes').mockResolvedValue({
      asignaciones: [
        { ...ASIGNACION, id: 'asig-2', aula: aula(AULA_1B) },
        { ...ASIGNACION, id: 'asig-3', aula: aula(AULA_2A) },
      ],
    })
    renderizarAutenticado(<DocentesPage />)

    expect(await screen.findByText('Ruiz, Ana')).toBeInTheDocument()
    expect(screen.getByText('Tutoría')).toBeInTheDocument()
    expect(screen.getByText('Vigente')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Nueva asignación' }))
    const dialogo = screen.getByRole('dialog')
    const docentes = within(dialogo).getByLabelText('Docente')
    expect(within(docentes).queryByRole('option', { name: /Solís/ })).not.toBeInTheDocument()
    await userEvent.selectOptions(docentes, 'doc-1')
    await userEvent.selectOptions(within(dialogo).getByLabelText('Tipo'), 'TUTORIA')

    // Agrupadas por grado; la que ya tiene como tutoría aparece deshabilitada.
    const primero = within(dialogo).getByRole('group', { name: '1.º grado' })
    expect(within(dialogo).getByRole('group', { name: '2.º grado' })).toBeInTheDocument()
    expect(
      await within(primero).findByRole('checkbox', { name: '1.º A (ya asignada)' }),
    ).toBeDisabled()
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Asignar' }))
    expect(within(dialogo).getByText('Elige al menos un aula.')).toBeInTheDocument()

    await userEvent.click(within(primero).getByRole('checkbox', { name: '1.º B' }))
    await userEvent.click(within(dialogo).getByRole('checkbox', { name: '2.º A' }))
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Asignar' }))

    expect(await screen.findByText('Ana Ruiz asignado/a a 1.º B y 2.º A.')).toBeInTheDocument()
    expect(crear.mock.calls[0]![1]).toEqual({
      cuenta_id: 'doc-1',
      aula_ids: ['aula-1b', 'aula-2a'],
      tipo: 'TUTORIA',
      inicio: null,
      fin: null,
    })
  })

  test('con el tipo «Curso», el aula que solo tiene como tutoría sí se puede elegir', async () => {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
    vi.spyOn(servicioOrganizacion, 'listarAsignacionesDocentes').mockResolvedValue([ASIGNACION])
    vi.spyOn(servicioPersonal, 'listar').mockResolvedValue({
      total: 1,
      limite: 100,
      desplazamiento: 0,
      por_rol: { ADMIN: 0, AUXILIAR: 0, DOCENTE: 1 },
      filas: [DOCENTE],
    })
    renderizarAutenticado(<DocentesPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Nueva asignación' }))
    const dialogo = screen.getByRole('dialog')
    await userEvent.selectOptions(within(dialogo).getByLabelText('Docente'), 'doc-1')
    expect(await within(dialogo).findByRole('checkbox', { name: '1.º A' })).toBeEnabled()
  })

  test('terminar una asignación exige el último día y el motivo', async () => {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
    vi.spyOn(servicioOrganizacion, 'listarAsignacionesDocentes').mockResolvedValue([ASIGNACION])
    vi.spyOn(servicioPersonal, 'listar').mockResolvedValue({
      total: 0,
      limite: 100,
      desplazamiento: 0,
      por_rol: { ADMIN: 0, AUXILIAR: 0, DOCENTE: 0 },
      filas: [],
    })
    const terminar = vi
      .spyOn(servicioOrganizacion, 'terminarAsignacionDocente')
      .mockResolvedValue({ ...ASIGNACION, fin: '2026-04-30', vigente: false })
    renderizarAutenticado(<DocentesPage />)

    await userEvent.click(
      await screen.findByRole('button', { name: 'Terminar la asignación de Ana Ruiz en 1.º A' }),
    )
    const dialogo = screen.getByRole('dialog')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Terminar asignación' }))
    expect(within(dialogo).getByText('Indica el último día de la asignación.')).toBeInTheDocument()

    await userEvent.type(within(dialogo).getByLabelText('Último día'), '2026-04-30')
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Cambio de carga horaria')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Terminar asignación' }))

    expect(await screen.findByText('Asignación en 1.º A terminada.')).toBeInTheDocument()
    expect(terminar.mock.calls[0]!.slice(1)).toEqual([
      'asig-1',
      { fin: '2026-04-30', motivo: 'Cambio de carga horaria' },
    ])
  })

  test('«Anular» solo aparece si la asignación no empezó y exige motivo (hallazgo 9)', async () => {
    const futura: AsignacionDocente = {
      ...ASIGNACION,
      id: 'asig-futura',
      inicio: '2999-03-01',
      fin: '2999-12-18',
      vigente: false,
    }
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
    const listar = vi
      .spyOn(servicioOrganizacion, 'listarAsignacionesDocentes')
      .mockResolvedValue([ASIGNACION, futura])
    vi.spyOn(servicioPersonal, 'listar').mockResolvedValue({
      total: 0,
      limite: 100,
      desplazamiento: 0,
      por_rol: { ADMIN: 0, AUXILIAR: 0, DOCENTE: 0 },
      filas: [],
    })
    const anular = vi
      .spyOn(servicioOrganizacion, 'anularAsignacionDocente')
      .mockResolvedValue(futura)
    renderizarAutenticado(<DocentesPage />)

    const botones = await screen.findAllByRole('button', {
      name: 'Anular la asignación de Ana Ruiz en 1.º A',
    })
    // Solo la que todavía no empezó (la de marzo de 2026 ya empezó: se termina, no se anula).
    expect(botones).toHaveLength(1)
    await userEvent.click(botones[0]!)
    const dialogo = screen.getByRole('dialog')
    expect(dialogo).toHaveTextContent('queda anotada en la auditoría')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Anular asignación' }))
    expect(
      within(dialogo).getByText('Indica el motivo (al menos 3 caracteres).'),
    ).toBeInTheDocument()
    expect(anular).not.toHaveBeenCalled()

    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Era para otro docente')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Anular asignación' }))
    expect(await screen.findByText('Asignación de Ana Ruiz en 1.º A anulada.')).toBeInTheDocument()
    expect(anular.mock.calls[0]!.slice(1)).toEqual([
      'asig-futura',
      { motivo: 'Era para otro docente' },
    ])
    expect(listar.mock.calls.length).toBeGreaterThan(1)
  })
})
