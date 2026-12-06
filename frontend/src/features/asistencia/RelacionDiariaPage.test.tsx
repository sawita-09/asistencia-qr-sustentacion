import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import * as archivos from '../../lib/archivos'
import { servicioAsistencia } from '../../services/asistencia'
import { servicioOrganizacion } from '../../services/organizacion'
import type { CuentaActual } from '../../types/acceso'
import type { RelacionDiaria } from '../../types/asistencia'
import {
  ADMIN,
  ANIO_2026,
  AULA_1A,
  asignacion,
  renderizarAutenticado,
} from '../organizacion/pruebas'
import { RelacionDiariaPage } from './RelacionDiariaPage'

const RELACION: RelacionDiaria = {
  fecha: '2026-10-20',
  generado_en: '2026-10-20T15:00:00Z',
  aulas: [],
  filas: [
    {
      estudiante_id: 'e-1',
      codigo: 'EST-000001',
      apellidos: 'Quispe',
      nombres: 'Ana',
      documento: null,
      aula_id: AULA_1A.id,
      aula: '1.º A',
      grado: 1,
      seccion: 'A',
      estado: 'FALTA',
      origen: 'CIERRE',
      ingreso: null,
      salida: null,
    },
  ],
}

beforeEach(() => {
  vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
  vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
  vi.spyOn(servicioAsistencia, 'relacion').mockResolvedValue(RELACION)
})
afterEach(() => vi.restoreAllMocks())

describe('RelacionDiariaPage: corregir desde la fila (N-178)', () => {
  test('el auxiliar abre «Corregir asistencia» con el estudiante y la fecha de la relación', async () => {
    renderizarAutenticado(<RelacionDiariaPage />, { ...ADMIN, roles: ['AUXILIAR'] })
    const fila = await screen.findByRole('row', { name: /Quispe, Ana/ })
    expect(within(fila).getByRole('link', { name: 'Corregir: Quispe, Ana' })).toHaveAttribute(
      'href',
      '/asistencia/correccion?estudiante=e-1&fecha=2026-10-20',
    )
  })

  test('el docente no corrige', async () => {
    const docente: CuentaActual = { ...ADMIN, roles: ['DOCENTE'] }
    renderizarAutenticado(<RelacionDiariaPage />, docente)
    await screen.findByRole('row', { name: /Quispe, Ana/ })
    expect(screen.queryByRole('link', { name: /Corregir/ })).toBeNull()
  })

  test('la docente ve cuál es su aula de tutoría y cuál solo de hoy (05-12-2026)', async () => {
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([
      AULA_1A,
      { ...AULA_1A, id: 'aula-2b', nombre: '2.º B', grado: 2, seccion: 'B' },
      { ...AULA_1A, id: 'aula-3a', nombre: '3.º A', grado: 3, seccion: 'A' },
    ])
    vi.spyOn(servicioOrganizacion, 'misAsignacionesDocentes').mockResolvedValue([
      {
        ...asignacion('1.º A', 'TUTORIA'),
        aula: { ...asignacion('1.º A', 'TUTORIA').aula, id: AULA_1A.id },
      },
      {
        ...asignacion('2.º B', 'CURSO'),
        aula: { ...asignacion('2.º B', 'CURSO').aula, id: 'aula-2b' },
      },
    ])
    renderizarAutenticado(<RelacionDiariaPage />, { ...ADMIN, roles: ['DOCENTE'] })
    // Botones en vez de una lista (05-12-2026): solo sus aulas, sin grados enteros.
    const aula = screen.getByRole('group', { name: 'Aula' })
    expect(await within(aula).findByRole('button', { name: '1.º A · tu tutoría' })).toBeVisible()
    expect(within(aula).getByRole('button', { name: '2.º B · solo hoy' })).toBeVisible()
    expect(within(aula).getByRole('button', { name: 'Todas mis aulas' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(within(aula).queryByRole('button', { name: /3\.º A/ })).toBeNull()
    expect(within(aula).queryByRole('button', { name: /^Todo / })).toBeNull()
    // Tocar un aula la elige y pide la relación de esa aula.
    await userEvent.click(within(aula).getByRole('button', { name: '2.º B · solo hoy' }))
    expect(within(aula).getByRole('button', { name: '2.º B · solo hoy' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(vi.mocked(servicioAsistencia.relacion).mock.lastCall![0]).toEqual(
      expect.objectContaining({ aula_id: 'aula-2b' }),
    )
  })
})

describe('RelacionDiariaPage: Excel por hojas (N-183)', () => {
  test('«Descargar Excel» pide el archivo al servidor con los mismos filtros y lo guarda', async () => {
    const excel = vi
      .spyOn(servicioAsistencia, 'relacionExcel')
      .mockResolvedValue({ blob: new Blob(['x']), nombre: 'relacion-diaria-2026-10-20.xlsx' })
    const guardar = vi.spyOn(archivos, 'guardarArchivo').mockImplementation(() => {})
    renderizarAutenticado(<RelacionDiariaPage />, { ...ADMIN, roles: ['AUXILIAR'] })
    await screen.findByRole('row', { name: /Quispe, Ana/ })
    expect(screen.queryByRole('button', { name: /CSV/ })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }))
    expect(excel).toHaveBeenCalledWith(expect.objectContaining({ fecha: expect.any(String) }))
    expect(guardar).toHaveBeenCalledWith(expect.any(Blob), 'relacion-diaria-2026-10-20.xlsx')
  })
})

describe('RelacionDiariaPage: filtro por estado en pantalla (W17)', () => {
  test('muestra cuántos hay de cada estado y filtra sin pedir otra vez al servidor', async () => {
    const fila = RELACION.filas[0]!
    vi.mocked(servicioAsistencia.relacion).mockResolvedValue({
      ...RELACION,
      filas: [
        fila,
        { ...fila, estudiante_id: 'e-2', apellidos: 'Rojas', nombres: 'Juan', estado: 'PUNTUAL' },
        { ...fila, estudiante_id: 'e-3', apellidos: 'Soto', nombres: 'Eva', estado: 'TARDANZA' },
      ],
    })
    const usuario = userEvent.setup()
    renderizarAutenticado(<RelacionDiariaPage />)
    const estados = await screen.findByRole('group', { name: 'Estado' })
    expect(within(estados).getByRole('button', { name: 'Todos 3' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(within(estados).getByRole('button', { name: 'Falta 1' })).toBeInTheDocument()
    expect(within(estados).queryByRole('button', { name: /Sin ingreso/ })).toBeNull()

    await usuario.click(within(estados).getByRole('button', { name: 'Tardanza 1' }))

    expect(screen.getByRole('row', { name: /Soto, Eva/ })).toBeInTheDocument()
    expect(screen.queryByRole('row', { name: /Quispe, Ana/ })).toBeNull()
    expect(screen.getByText(/1 de 3/)).toBeInTheDocument()
    expect(servicioAsistencia.relacion).toHaveBeenCalledTimes(1)
  })
})

describe('RelacionDiariaPage: buscador y tarjetas del celular (11-11-2026)', () => {
  test('busca por nombre o documento sin tildes y cada tarjeta lleva a la ficha', async () => {
    const fila = RELACION.filas[0]!
    vi.mocked(servicioAsistencia.relacion).mockResolvedValue({
      ...RELACION,
      filas: [
        fila,
        {
          ...fila,
          estudiante_id: 'e-2',
          apellidos: 'Peña',
          nombres: 'José',
          documento: { tipo: 'DNI', numero: '71234567' },
        },
      ],
    })
    const usuario = userEvent.setup()
    renderizarAutenticado(<RelacionDiariaPage />)
    const tarjetas = await screen.findByRole('list', { name: 'Estudiantes' })
    expect(within(tarjetas).getByRole('link', { name: 'Ver detalle: Peña, José' })).toHaveAttribute(
      'href',
      '/estudiantes/e-2',
    )

    await usuario.type(screen.getByLabelText('Buscar'), 'pena')
    expect(within(tarjetas).queryByText('Quispe, Ana')).toBeNull()
    expect(within(tarjetas).getByText('Peña, José')).toBeInTheDocument()

    await usuario.clear(screen.getByLabelText('Buscar'))
    await usuario.type(screen.getByLabelText('Buscar'), '71234')
    expect(within(tarjetas).getByText('Peña, José')).toBeInTheDocument()
    expect(screen.getByText(/1 de 2/)).toBeInTheDocument()
  })
})

describe('RelacionDiariaPage: abre lo que pide el asistente (F17)', () => {
  test('día, aula y estado vienen en la dirección', async () => {
    const relacion = vi.spyOn(servicioAsistencia, 'relacion').mockResolvedValue(RELACION)
    renderizarAutenticado(
      <RelacionDiariaPage />,
      { ...ADMIN, roles: ['AUXILIAR'] },
      `/asistencia/relacion?fecha=2026-10-20&aula=${AULA_1A.id}&estado=FALTA`,
    )
    await screen.findByRole('row', { name: /Quispe, Ana/ })
    expect(relacion).toHaveBeenCalledWith(
      { fecha: '2026-10-20', aula_id: AULA_1A.id, grado: undefined },
      expect.anything(),
    )
    expect(screen.getByLabelText('Fecha')).toHaveValue('2026-10-20')
  })

  test('una fecha futura o inválida no se usa', async () => {
    const relacion = vi.spyOn(servicioAsistencia, 'relacion').mockResolvedValue(RELACION)
    renderizarAutenticado(
      <RelacionDiariaPage />,
      { ...ADMIN, roles: ['AUXILIAR'] },
      '/asistencia/relacion?fecha=2999-01-01&grado=3',
    )
    await screen.findByRole('row', { name: /Quispe, Ana/ })
    const pedido = relacion.mock.calls[0]![0] as { fecha: string; grado?: number }
    expect(pedido.fecha).not.toBe('2999-01-01')
    expect(pedido.grado).toBe(3)
  })
})
