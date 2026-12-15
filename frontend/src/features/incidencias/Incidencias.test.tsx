import { fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ErrorApi } from '../../services/api'
import { servicioIncidencias } from '../../services/incidencias'
import type { RolPersonal } from '../../types/acceso'
import type {
  AccionesIncidencia,
  DetalleIncidencia,
  Incidencia,
  OpcionesIncidencia,
} from '../../types/incidencias'
import { hoyIso } from '../organizacion/formato'
import { ADMIN, renderizarAutenticado } from '../organizacion/pruebas'
import { DetalleIncidenciaPage } from './DetalleIncidenciaPage'
import { restarDias } from './reglas'
import { IncidenciasPage } from './IncidenciasPage'

const HOY = hoyIso()
const NINGUNA: AccionesIncidencia = {
  editar: false,
  cancelar: false,
  anadir_nota: false,
  asumir: false,
  resolver: false,
  reasignar: false,
}

const INCIDENCIA: Incidencia = {
  id: 'inc-1',
  aula: { id: 'a-1', nombre: '1.º A' },
  autor: { id: 'doc-1', nombre: 'Docente Uno' },
  curso: 'Matemática',
  fecha: HOY,
  hora: '09:15:00',
  observacion: 'Se retiró del aula sin permiso',
  para_todos: true,
  estado: 'PENDIENTE',
  responsable: null,
  resultado: null,
  resuelta_en: null,
  motivo_cancelacion: null,
  cancelada_en: null,
  creada_en: `${HOY}T15:00:00Z`,
  actualizada_en: `${HOY}T15:00:00Z`,
  estudiantes: [
    { estudiante_id: 'e-1', codigo: 'EST-000001', apellidos: 'Quispe', nombres: 'Ana' },
  ],
  destinatarios: [
    { id: 'aux-1', nombre: 'Auxiliar Uno', por_reasignacion: false },
    { id: 'aux-2', nombre: 'Auxiliar Dos', por_reasignacion: false },
  ],
  acciones: NINGUNA,
}

const OPCIONES: OpcionesIncidencia = {
  fecha: HOY,
  aulas: [
    {
      id: 'a-1',
      nombre: '1.º A',
      estudiantes: [
        { estudiante_id: 'e-1', codigo: 'EST-000001', apellidos: 'Quispe', nombres: 'Ana' },
        { estudiante_id: 'e-2', codigo: 'EST-000002', apellidos: 'Rojas', nombres: 'Luis' },
      ],
    },
  ],
  auxiliares: [
    { id: 'aux-1', nombre: 'Auxiliar Uno' },
    { id: 'aux-2', nombre: 'Auxiliar Dos' },
  ],
}

const como = (roles: RolPersonal[]) => ({ ...ADMIN, roles })

afterEach(() => vi.restoreAllMocks())

describe('IncidenciasPage', () => {
  test('el docente ve sus reportes y reporta una incidencia con aviso de duplicado', async () => {
    const listar = vi
      .spyOn(servicioIncidencias, 'listar')
      .mockResolvedValue({ vista: 'PROPIAS', incidencias: [INCIDENCIA] })
    vi.spyOn(servicioIncidencias, 'opciones').mockResolvedValue(OPCIONES)
    vi.spyOn(servicioIncidencias, 'duplicados').mockResolvedValue({
      advertencias: [
        {
          codigo: 'posible_duplicado',
          estudiante_id: 'e-2',
          estudiante_codigo: 'EST-000002',
          mensaje: 'Ya hay un caso abierto de Rojas, Luis en esta fecha.',
        },
      ],
    })
    const crear = vi
      .spyOn(servicioIncidencias, 'crear')
      .mockResolvedValue({ incidencia: INCIDENCIA, advertencias: [] })
    renderizarAutenticado(<IncidenciasPage />, como(['DOCENTE']))

    expect(await screen.findByText('1.º A · Matemática')).toBeInTheDocument()
    expect(listar).toHaveBeenCalledWith({ vista: 'PROPIAS', estado: undefined }, expect.anything())
    // Una sola vista: no se ofrece el selector «Ver».
    expect(screen.queryByLabelText('Ver')).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Reportar incidencia' }))
    const dialogo = screen.getByRole('dialog', { name: 'Reportar incidencia' })
    await userEvent.selectOptions(await within(dialogo).findByLabelText('Aula'), 'a-1')
    await userEvent.click(within(dialogo).getByLabelText(/Rojas, Luis/))
    expect(await within(dialogo).findByText(/Posible duplicado\./)).toBeInTheDocument()

    await userEvent.type(within(dialogo).getByLabelText('Curso'), 'Arte')
    await userEvent.clear(within(dialogo).getByLabelText('Hora'))
    await userEvent.type(within(dialogo).getByLabelText('Hora'), '08:30')
    await userEvent.type(within(dialogo).getByLabelText('Observación'), 'Llegó al aula sin útiles')
    await userEvent.click(within(dialogo).getByLabelText('Elegir auxiliares'))
    await userEvent.click(within(dialogo).getByLabelText('Auxiliar Dos'))
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Enviar reporte' }))

    expect(crear).toHaveBeenCalledWith(expect.any(String), 'a-1', {
      estudiantes: ['e-2'],
      curso: 'Arte',
      fecha: HOY,
      hora: '08:30',
      observacion: 'Llegó al aula sin útiles',
      para_todos: false,
      destinatarios: ['aux-2'],
    })
    expect(await screen.findByText('Incidencia enviada a los auxiliares.')).toBeInTheDocument()
  })

  test('sin estudiantes no se envía el reporte', async () => {
    vi.spyOn(servicioIncidencias, 'listar').mockResolvedValue({ vista: 'PROPIAS', incidencias: [] })
    vi.spyOn(servicioIncidencias, 'opciones').mockResolvedValue(OPCIONES)
    const crear = vi.spyOn(servicioIncidencias, 'crear')
    renderizarAutenticado(<IncidenciasPage />, como(['DOCENTE']))

    expect(await screen.findByText('No hay incidencias.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Reportar incidencia' }))
    const dialogo = screen.getByRole('dialog', { name: 'Reportar incidencia' })
    await userEvent.selectOptions(await within(dialogo).findByLabelText('Aula'), 'a-1')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Enviar reporte' }))

    expect(within(dialogo).getByRole('alert')).toHaveTextContent('Elige al menos un estudiante.')
    expect(crear).not.toHaveBeenCalled()
  })

  test('al cambiar la fecha no se envía a quien ya no figura en el aula ese día (12-12-2026)', async () => {
    const AYER = restarDias(HOY, 1)
    vi.spyOn(servicioIncidencias, 'listar').mockResolvedValue({ vista: 'PROPIAS', incidencias: [] })
    vi.spyOn(servicioIncidencias, 'opciones').mockImplementation(async (fecha) =>
      fecha === HOY
        ? OPCIONES
        : {
            ...OPCIONES,
            fecha,
            aulas: [{ ...OPCIONES.aulas[0]!, estudiantes: [OPCIONES.aulas[0]!.estudiantes[0]!] }],
          },
    )
    vi.spyOn(servicioIncidencias, 'duplicados').mockResolvedValue({ advertencias: [] })
    const crear = vi
      .spyOn(servicioIncidencias, 'crear')
      .mockResolvedValue({ incidencia: INCIDENCIA, advertencias: [] })
    renderizarAutenticado(<IncidenciasPage />, como(['DOCENTE']))

    await userEvent.click(await screen.findByRole('button', { name: 'Reportar incidencia' }))
    const dialogo = screen.getByRole('dialog', { name: 'Reportar incidencia' })
    await userEvent.selectOptions(await within(dialogo).findByLabelText('Aula'), 'a-1')
    await userEvent.click(within(dialogo).getByLabelText(/Rojas, Luis/))
    expect(within(dialogo).getByText('Estudiantes (1 elegido)')).toBeInTheDocument()

    fireEvent.change(within(dialogo).getByLabelText('Fecha de la situación'), {
      target: { value: AYER },
    })
    expect(await within(dialogo).findByLabelText(/Quispe, Ana/)).toBeInTheDocument()
    expect(within(dialogo).queryByLabelText(/Rojas, Luis/)).toBeNull()
    expect(within(dialogo).getByText('Estudiantes (0 elegidos)')).toBeInTheDocument()

    await userEvent.type(within(dialogo).getByLabelText('Curso'), 'Arte')
    await userEvent.type(within(dialogo).getByLabelText('Observación'), 'Llegó sin útiles')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Enviar reporte' }))
    expect(within(dialogo).getByRole('alert')).toHaveTextContent('Elige al menos un estudiante.')

    await userEvent.click(within(dialogo).getByLabelText(/Quispe, Ana/))
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Enviar reporte' }))
    expect(crear).toHaveBeenCalledWith(
      expect.any(String),
      'a-1',
      expect.objectContaining({ estudiantes: ['e-1'], fecha: AYER }),
    )
  })

  test('el auxiliar asume desde la bandeja de recibidas', async () => {
    vi.spyOn(servicioIncidencias, 'listar').mockResolvedValue({
      vista: 'RECIBIDAS',
      incidencias: [{ ...INCIDENCIA, acciones: { ...NINGUNA, asumir: true } }],
    })
    const asumir = vi
      .spyOn(servicioIncidencias, 'asumir')
      .mockResolvedValue({ ...INCIDENCIA, estado: 'EN_ATENCION' })
    renderizarAutenticado(<IncidenciasPage />, como(['AUXILIAR']))

    expect(await screen.findByRole('listitem')).toHaveTextContent('Reporta: Docente Uno')
    expect(screen.queryByRole('button', { name: 'Reportar incidencia' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Asumir' }))
    const dialogo = screen.getByRole('dialog', { name: 'Asumir la incidencia' })
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Asumir' }))

    expect(asumir).toHaveBeenCalledWith(expect.any(String), 'inc-1')
    expect(await screen.findByText('Asumiste la incidencia.')).toBeInTheDocument()
  })

  test('se filtran por aula y «Quitar filtros» las vuelve a mostrar (bloque B, 05-12-2026)', async () => {
    vi.spyOn(servicioIncidencias, 'listar').mockResolvedValue({
      vista: 'RECIBIDAS',
      incidencias: [
        INCIDENCIA,
        {
          ...INCIDENCIA,
          id: 'inc-2',
          aula: { id: 'a-2', nombre: '2.º B' },
          estudiantes: [
            { estudiante_id: 'e-2', codigo: 'EST-000002', apellidos: 'Rojas', nombres: 'Luis' },
          ],
        },
      ],
    })
    renderizarAutenticado(<IncidenciasPage />, como(['AUXILIAR']))
    expect(await screen.findAllByRole('listitem')).toHaveLength(2)
    await userEvent.click(
      within(screen.getByRole('group', { name: 'Aula' })).getByRole('button', { name: '2.º B' }),
    )
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getByRole('listitem')).toHaveTextContent('Rojas')
    expect(screen.getByText('Mostrando 1 de 2 incidencias.')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Quitar filtros' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
  })

  test('quien es administrador y docente elige entre todas y sus reportes', async () => {
    const listar = vi
      .spyOn(servicioIncidencias, 'listar')
      .mockResolvedValue({ vista: 'TODAS', incidencias: [] })
    renderizarAutenticado(<IncidenciasPage />, como(['ADMIN', 'DOCENTE']))

    const ver = await screen.findByLabelText('Ver')
    expect(
      within(ver)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Todas', 'Mis reportes'])
    await userEvent.selectOptions(ver, 'PROPIAS')
    expect(listar).toHaveBeenLastCalledWith(
      { vista: 'PROPIAS', estado: undefined },
      expect.anything(),
    )
  })
})

describe('DetalleIncidenciaPage', () => {
  const DETALLE: DetalleIncidencia = {
    ...INCIDENCIA,
    estado: 'EN_ATENCION',
    responsable: { id: 'aux-1', nombre: 'Auxiliar Uno' },
    acciones: { ...NINGUNA, resolver: true, reasignar: true },
    historial: [
      {
        tipo: 'CREADA',
        actor: 'Docente Uno',
        texto: null,
        datos: {},
        creado_en: `${HOY}T15:00:00Z`,
      },
      {
        tipo: 'ASUMIDA',
        actor: 'Auxiliar Uno',
        texto: null,
        datos: {},
        creado_en: `${HOY}T15:10:00Z`,
      },
    ],
    auxiliares: [
      { id: 'aux-1', nombre: 'Auxiliar Uno' },
      { id: 'aux-2', nombre: 'Auxiliar Dos' },
    ],
  }

  function renderizarDetalle(roles: RolPersonal[]) {
    renderizarAutenticado(
      <Routes>
        <Route path="/incidencias/:id" element={<DetalleIncidenciaPage />} />
      </Routes>,
      como(roles),
      '/incidencias/inc-1',
    )
  }

  test('el responsable ve el historial y resuelve con el resultado', async () => {
    vi.spyOn(servicioIncidencias, 'detalle').mockResolvedValue(DETALLE)
    const resolver = vi
      .spyOn(servicioIncidencias, 'resolver')
      .mockResolvedValue({ ...DETALLE, estado: 'RESUELTA' })
    renderizarDetalle(['AUXILIAR'])

    expect(await screen.findByText('Docente Uno reportó la incidencia.')).toBeInTheDocument()
    expect(screen.getByText('Auxiliar Uno asumió la atención.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Resolver' }))
    const dialogo = screen.getByRole('dialog', { name: 'Resolver la incidencia' })
    await userEvent.type(within(dialogo).getByLabelText('Resultado'), 'Se habló con el tutor')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Resolver' }))

    expect(resolver).toHaveBeenCalledWith(expect.any(String), 'inc-1', 'Se habló con el tutor')
    expect(await screen.findByText('Incidencia resuelta.')).toBeInTheDocument()
  })

  test('al reasignar no se ofrece al responsable actual', async () => {
    vi.spyOn(servicioIncidencias, 'detalle').mockResolvedValue(DETALLE)
    const reasignar = vi.spyOn(servicioIncidencias, 'reasignar').mockResolvedValue(DETALLE)
    renderizarDetalle(['AUXILIAR'])

    await userEvent.click(await screen.findByRole('button', { name: 'Reasignar' }))
    const dialogo = screen.getByRole('dialog', { name: 'Reasignar la incidencia' })
    const auxiliar = within(dialogo).getByLabelText('Auxiliar')
    expect(
      within(auxiliar)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Elige un auxiliar', 'Auxiliar Dos'])
    await userEvent.selectOptions(auxiliar, 'aux-2')
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Cambio de turno')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Reasignar' }))

    expect(reasignar).toHaveBeenCalledWith(expect.any(String), 'inc-1', 'aux-2', 'Cambio de turno')
  })

  test('un caso que no se puede ver muestra el error del servidor', async () => {
    vi.spyOn(servicioIncidencias, 'detalle').mockRejectedValue(
      new ErrorApi({
        tipo: 'http',
        estado: 404,
        codigo: 'incidencia_no_encontrada',
        mensaje: 'La incidencia no existe.',
      }),
    )
    renderizarDetalle(['DOCENTE'])

    expect(await screen.findByText('La incidencia no existe.')).toBeInTheDocument()
  })
})
