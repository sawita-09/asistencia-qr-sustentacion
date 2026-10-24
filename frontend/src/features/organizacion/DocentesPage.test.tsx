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
  test('lista las asignaciones y crea una nueva solo con docentes', async () => {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
    vi.spyOn(servicioOrganizacion, 'listarAsignacionesDocentes').mockResolvedValue([ASIGNACION])
    vi.spyOn(servicioPersonal, 'listar').mockResolvedValue({
      total: 2,
      limite: 100,
      desplazamiento: 0,
      por_rol: { ADMIN: 0, AUXILIAR: 0, DOCENTE: 0 },
      filas: [DOCENTE, { ...DOCENTE, id: 'aux-1', apellidos: 'Solís', roles: ['AUXILIAR'] }],
    })
    const crear = vi
      .spyOn(servicioOrganizacion, 'crearAsignacionDocente')
      .mockResolvedValue({ ...ASIGNACION, id: 'asig-2', tipo: 'CURSO' })
    renderizarAutenticado(<DocentesPage />)

    expect(await screen.findByText('Ruiz, Ana')).toBeInTheDocument()
    expect(screen.getByText('Tutoría')).toBeInTheDocument()
    expect(screen.getByText('Vigente')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Nueva asignación' }))
    const dialogo = screen.getByRole('dialog')
    const docentes = within(dialogo).getByLabelText('Docente')
    expect(within(docentes).queryByRole('option', { name: /Solís/ })).not.toBeInTheDocument()
    await userEvent.selectOptions(docentes, 'doc-1')
    await userEvent.selectOptions(within(dialogo).getByLabelText('Aula'), 'aula-1a')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Asignar' }))

    expect(await screen.findByText(/asignado\/a a 1\.º A/)).toBeInTheDocument()
    expect(crear.mock.calls[0]![1]).toEqual({
      cuenta_id: 'doc-1',
      aula_id: 'aula-1a',
      tipo: 'CURSO',
      inicio: null,
      fin: null,
    })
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
})
