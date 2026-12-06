import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { servicioOrganizacion } from '../../services/organizacion'
import { servicioVinculos } from '../../services/vinculos'
import type { DetalleVinculo, FilaVinculo, Vinculo } from '../../types/vinculos'
import { ADMIN, ANIO_2026, AULA_1A, renderizarAutenticado } from '../organizacion/pruebas'
import { DetalleSolicitudPage } from './DetalleSolicitudPage'
import { SeccionApoderados } from './SeccionApoderados'
import { SolicitudesApoderadosPage } from './SolicitudesApoderadosPage'

const AUXILIAR = { ...ADMIN, roles: ['AUXILIAR' as const] }

const FILA: FilaVinculo = {
  id: 'v-1',
  estado: 'PENDIENTE',
  parentesco: 'MADRE',
  parentesco_otro: null,
  grado: 1,
  seccion: 'A',
  solicitado_en: '2026-10-13T15:00:00Z',
  resuelto_en: null,
  dias_habiles_espera: 8,
  solicitante: 'Rosa Prueba',
  estudiante: { codigo: 'EST-000001', apellidos: 'Quispe', nombres: 'Ana' },
  propia: false,
}

const CONTEOS = { pendientes: 2, aprobados: 10, rechazados: 1, revocados: 0, retirados: 3 }

function organizacion() {
  vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
  vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
}

const VINCULO: Vinculo = {
  id: 'v-1',
  estado: 'PENDIENTE',
  parentesco: 'MADRE',
  parentesco_otro: null,
  grado: 1,
  seccion: 'A',
  identificado_con: 'DNI',
  solicitado_en: '2026-10-13T15:00:00Z',
  resuelto_en: null,
  resuelto_por: null,
  motivo: null,
  aprobado_en: null,
  aprobado_por: null,
  verificacion: null,
  verificacion_otro: null,
  autorizacion_escrita: false,
  requiere_autorizacion: false,
  apoderado: { id: 'f-1', nombre: 'Rosa Prueba' },
  estudiante: { id: 'e-1', codigo: 'EST-000001', apellidos: 'Quispe', nombres: 'Ana' },
}

const DETALLE: DetalleVinculo = {
  ...VINCULO,
  propia: false,
  acciones: { aprobar: true, rechazar: true, revocar: false },
  solicitante: {
    nombres: 'Rosa',
    apellidos: 'Prueba',
    correo: 'rosa@familia.pe',
    correo_confirmado: true,
    tipo_documento: 'DNI',
    numero_documento: '41234567',
    telefono: '987654321',
    es_personal: false,
  },
  estudiante_detalle: {
    fecha_nacimiento: '2012-05-01',
    documento: { tipo: 'DNI', numero: '70000001' },
    aula_actual: '1.º B',
    cambio_de_aula: true,
  },
  otros_apoderados: [],
  otras_solicitudes: [],
  antecedentes: [
    { estado: 'RECHAZADO', resuelto_en: '2026-10-01T15:00:00Z', motivo: 'No coincide' },
  ],
}

function renderizarDetalle(cuenta = AUXILIAR) {
  renderizarAutenticado(
    <Routes>
      <Route path="/apoderados/solicitudes/:id" element={<DetalleSolicitudPage />} />
    </Routes>,
    cuenta,
    '/apoderados/solicitudes/v-1',
  )
}

afterEach(() => vi.restoreAllMocks())

describe('SolicitudesApoderadosPage', () => {
  test('lista las pendientes con los días de espera y marca las que pasan de 5 (N-124)', async () => {
    const listar = vi.spyOn(servicioVinculos, 'listar').mockResolvedValue({
      total: 2,
      pendientes: 2,
      conteos: CONTEOS,
      filas: [FILA, { ...FILA, id: 'v-2', dias_habiles_espera: 1, propia: true }],
    })
    organizacion()
    renderizarAutenticado(<SolicitudesApoderadosPage />, AUXILIAR)

    expect(await screen.findByText('2 pendientes')).toBeInTheDocument()
    const filas = screen.getAllByRole('listitem')
    expect(within(filas[0]!).getByText('Más de 5 días hábiles')).toBeInTheDocument()
    expect(within(filas[0]!).getByRole('link', { name: 'Revisar' })).toBeInTheDocument()
    expect(within(filas[1]!).getByText(/Tu solicitud: la aprueba otra persona/)).toBeInTheDocument()
    expect(within(filas[1]!).queryByText('Más de 5 días hábiles')).toBeNull()

    await userEvent.selectOptions(screen.getByLabelText('Estado'), 'APROBADO')
    expect(listar).toHaveBeenLastCalledWith(
      expect.objectContaining({
        estado: 'APROBADO',
        buscar: undefined,
        limite: 30,
        desplazamiento: 0,
      }),
      expect.anything(),
    )
  })

  test('las cajas cuentan toda la institución y al tocarlas filtran; el aula también filtra (N-182)', async () => {
    const listar = vi.spyOn(servicioVinculos, 'listar').mockResolvedValue({
      total: 1,
      pendientes: 2,
      conteos: CONTEOS,
      filas: [FILA],
    })
    organizacion()
    renderizarAutenticado(<SolicitudesApoderadosPage />, AUXILIAR)
    const cajas = await screen.findByRole('group', { name: 'Solicitudes por estado' })
    const textos = within(cajas)
      .getAllByRole('button')
      .map((b) => Array.from(b.querySelectorAll('span'), (e) => e.textContent).join(' '))
    expect(textos).toEqual([
      'Pendientes 2',
      'Aprobadas 10',
      'Rechazadas 1',
      'Revocadas 0',
      'Retiradas 3',
    ])
    expect(within(cajas).getByRole('button', { name: /Pendientes/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    await userEvent.type(screen.getByLabelText('Buscar'), 'quispe')
    await userEvent.click(within(cajas).getByRole('button', { name: /Aprobadas/ }))
    expect(screen.getByLabelText('Estado')).toHaveValue('APROBADO')
    // Tocar una caja limpia la búsqueda y vuelve a la primera página.
    expect(screen.getByLabelText('Buscar')).toHaveValue('')
    expect(listar).toHaveBeenLastCalledWith(
      expect.objectContaining({ estado: 'APROBADO', buscar: undefined, desplazamiento: 0 }),
      expect.anything(),
    )

    await userEvent.click(
      await within(screen.getByRole('group', { name: 'Aula' })).findByRole('button', {
        name: AULA_1A.nombre,
      }),
    )
    expect(listar).toHaveBeenLastCalledWith(
      expect.objectContaining({ aula_id: AULA_1A.id, desplazamiento: 0 }),
      expect.anything(),
    )
  })
})

describe('Aviso de otro familiar en la bandeja (N-223)', () => {
  test('una pendiente de tío lleva la advertencia; la de la madre y una ya resuelta, no', async () => {
    vi.spyOn(servicioVinculos, 'listar').mockResolvedValue({
      total: 3,
      pendientes: 2,
      conteos: CONTEOS,
      filas: [
        { ...FILA, parentesco: 'TIO' },
        { ...FILA, id: 'v-2', parentesco: 'MADRE' },
        { ...FILA, id: 'v-3', parentesco: 'TIO', estado: 'APROBADO', dias_habiles_espera: null },
      ],
    })
    organizacion()
    renderizarAutenticado(<SolicitudesApoderadosPage />, AUXILIAR)

    expect(await screen.findByText('2 pendientes')).toBeInTheDocument()
    const filas = screen.getAllByRole('listitem')
    const advertencia = /No es padre, madre ni tutor: pide la autorización escrita/
    expect(within(filas[0]!).getByText(advertencia)).toBeInTheDocument()
    expect(within(filas[1]!).queryByText(advertencia)).toBeNull()
    expect(within(filas[2]!).queryByText(advertencia)).toBeNull()
  })
})

describe('Posible duplicado (N-220)', () => {
  test('la bandeja marca la solicitud y las demás no', async () => {
    vi.spyOn(servicioVinculos, 'listar').mockResolvedValue({
      total: 2,
      pendientes: 2,
      conteos: CONTEOS,
      filas: [
        { ...FILA, posible_duplicado: true },
        { ...FILA, id: 'v-2', posible_duplicado: false },
      ],
    })
    organizacion()
    renderizarAutenticado(<SolicitudesApoderadosPage />, AUXILIAR)

    expect(await screen.findByText('2 pendientes')).toBeInTheDocument()
    const filas = screen.getAllByRole('listitem')
    expect(within(filas[0]!).getByText('Posible duplicado')).toBeInTheDocument()
    expect(within(filas[1]!).queryByText('Posible duplicado')).toBeNull()
  })

  test('el detalle explica qué hacer y enlaza la otra solicitud', async () => {
    vi.spyOn(servicioVinculos, 'detalle').mockResolvedValue({
      ...DETALLE,
      posible_duplicado: { id: 'v-9', estado: 'APROBADO', solicitado_en: '2026-11-10T15:00:00Z' },
    })
    renderizarDetalle()

    expect(await screen.findByText(/Otra cuenta con el mismo\s+documento/)).toBeInTheDocument()
    expect(screen.getByText(/ya aprobada/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver la otra solicitud' })).toHaveAttribute(
      'href',
      '/apoderados/solicitudes/v-9',
    )
  })

  test('sin duplicado no aparece el aviso', async () => {
    vi.spyOn(servicioVinculos, 'detalle').mockResolvedValue({ ...DETALLE, posible_duplicado: null })
    renderizarDetalle()

    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByText(/Posible duplicado/)).toBeNull()
  })
})

describe('DetalleSolicitudPage', () => {
  test('aprobar exige decir cómo se verificó y avisa del cambio de aula (N-120, N-127)', async () => {
    vi.spyOn(servicioVinculos, 'detalle').mockResolvedValue(DETALLE)
    const aprobar = vi
      .spyOn(servicioVinculos, 'aprobar')
      .mockResolvedValue({ ...VINCULO, estado: 'APROBADO' })
    renderizarDetalle()

    expect(await screen.findByText(/ahora está en/)).toHaveTextContent('1.º B')
    expect(screen.getByText('987654321')).toBeInTheDocument()
    expect(screen.getByText(/Con este estudiante: rechazado/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Aprobar' }))
    const dialogo = screen.getByRole('dialog', { name: 'Aprobar solicitud' })
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Aprobar' }))
    expect(within(dialogo).getByRole('alert')).toHaveTextContent('cómo confirmaste')
    expect(aprobar).not.toHaveBeenCalled()

    await userEvent.selectOptions(within(dialogo).getByLabelText(/Cómo confirmaste/i), 'LLAMADA')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Aprobar' }))
    expect(aprobar).toHaveBeenCalledWith(expect.any(String), 'v-1', 'LLAMADA', null, false)
    expect(await screen.findByText('Solicitud aprobada.')).toBeInTheDocument()
    expect(within(dialogo).queryByRole('checkbox')).toBeNull()
  })

  test('a quien no es madre, padre ni tutor no se le aprueba sin la autorización escrita (N-223)', async () => {
    vi.spyOn(servicioVinculos, 'detalle').mockResolvedValue({
      ...DETALLE,
      parentesco: 'TIO',
      requiere_autorizacion: true,
    })
    const aprobar = vi
      .spyOn(servicioVinculos, 'aprobar')
      .mockResolvedValue({ ...VINCULO, estado: 'APROBADO' })
    renderizarDetalle()

    expect(
      await screen.findByText(/no es la madre, el padre ni el tutor legal/),
    ).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Aprobar' }))
    const dialogo = screen.getByRole('dialog', { name: 'Aprobar solicitud' })
    await userEvent.selectOptions(within(dialogo).getByLabelText(/Cómo confirmaste/i), 'PRESENCIAL')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Aprobar' }))
    expect(within(dialogo).getByRole('alert')).toHaveTextContent('autorización escrita')
    expect(aprobar).not.toHaveBeenCalled()

    await userEvent.click(
      within(dialogo).getByRole('checkbox', { name: /Tengo la autorización escrita/ }),
    )
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Aprobar' }))
    expect(aprobar).toHaveBeenCalledWith(expect.any(String), 'v-1', 'PRESENCIAL', null, true)
  })

  test('una aprobada a otro familiar muestra si consta la autorización (N-223)', async () => {
    vi.spyOn(servicioVinculos, 'detalle').mockResolvedValue({
      ...DETALLE,
      estado: 'APROBADO',
      parentesco: 'ABUELO',
      requiere_autorizacion: true,
      autorizacion_escrita: true,
      aprobado_en: '2026-11-18T15:00:00Z',
      aprobado_por: 'Auxiliar Uno',
      verificacion: 'PRESENCIAL',
      acciones: { aprobar: false, rechazar: false, revocar: true },
    })
    renderizarDetalle()
    expect(await screen.findByText('Sí, recibida')).toBeInTheDocument()
  })

  test('rechazar pide un motivo interno (N-121)', async () => {
    vi.spyOn(servicioVinculos, 'detalle').mockResolvedValue(DETALLE)
    const rechazar = vi
      .spyOn(servicioVinculos, 'rechazar')
      .mockResolvedValue({ ...VINCULO, estado: 'RECHAZADO' })
    renderizarDetalle()

    await userEvent.click(await screen.findByRole('button', { name: 'Rechazar' }))
    const dialogo = screen.getByRole('dialog', { name: 'Rechazar solicitud' })
    expect(dialogo).toHaveTextContent('El motivo es interno')
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'No coincide con la ficha')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Rechazar' }))
    expect(rechazar).toHaveBeenCalledWith(expect.any(String), 'v-1', 'No coincide con la ficha')
  })

  test('en su propia solicitud no aparece «Aprobar» (N-131)', async () => {
    vi.spyOn(servicioVinculos, 'detalle').mockResolvedValue({
      ...DETALLE,
      propia: true,
      acciones: { aprobar: false, rechazar: false, revocar: false },
    })
    renderizarDetalle()

    expect(await screen.findByText(/debe aprobarla otra persona/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Aprobar' })).toBeNull()
  })
})

describe('Corregir datos del apoderado (N-213)', () => {
  test('corrige nombres, apellidos y documento con motivo', async () => {
    vi.spyOn(servicioVinculos, 'detalle').mockResolvedValue(DETALLE)
    const corregir = vi.spyOn(servicioVinculos, 'corregirApoderado').mockResolvedValue({
      nombres: 'Rosa María',
      apellidos: DETALLE.solicitante.apellidos,
      correo: null,
      correo_pendiente: null,
      correo_editable: true,
      tipo_documento: 'DNI',
      numero_documento: '41234568',
      telefono: DETALLE.solicitante.telefono,
      actualizado_en: '2026-11-11T21:00:00Z',
    })
    renderizarDetalle()

    await userEvent.click(
      await screen.findByRole('button', { name: 'Corregir datos del apoderado' }),
    )
    const dialogo = screen.getByRole('dialog', { name: 'Corregir datos del apoderado' })
    const numero = within(dialogo).getByLabelText('Número de documento')
    await userEvent.clear(numero)
    await userEvent.type(numero, '4123')
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'A pedido de la madre')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Guardar corrección' }))
    expect(within(dialogo).getByText('El DNI debe tener 8 dígitos.')).toBeInTheDocument()

    await userEvent.clear(numero)
    await userEvent.type(numero, '41234568')
    const nombres = within(dialogo).getByLabelText('Nombres')
    await userEvent.clear(nombres)
    await userEvent.type(nombres, 'Rosa María')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Guardar corrección' }))

    expect(await screen.findByText('Datos del apoderado corregidos.')).toBeInTheDocument()
    expect(corregir).toHaveBeenCalledWith(expect.any(String), 'v-1', {
      nombres: 'Rosa María',
      apellidos: DETALLE.solicitante.apellidos,
      tipo_documento: 'DNI',
      numero_documento: '41234568',
      motivo: 'A pedido de la madre',
    })
  })

  test('no aparece en su propia solicitud (N-118)', async () => {
    vi.spyOn(servicioVinculos, 'detalle').mockResolvedValue({ ...DETALLE, propia: true })
    renderizarDetalle()

    expect(await screen.findByText(/debe aprobarla otra persona/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Corregir datos del apoderado' })).toBeNull()
  })
})

describe('SeccionApoderados', () => {
  test('la ficha lista a los apoderados y revoca con motivo (N-129)', async () => {
    vi.spyOn(servicioVinculos, 'delEstudiante').mockResolvedValue([
      {
        id: 'v-1',
        estado: 'APROBADO',
        parentesco: 'MADRE',
        parentesco_otro: null,
        nombre: 'Rosa Prueba',
        telefono: '987654321',
        solicitado_en: '2026-10-13T15:00:00Z',
        aprobado_en: '2026-10-14T15:00:00Z',
        puede_revocar: true,
      },
    ])
    const revocar = vi
      .spyOn(servicioVinculos, 'revocar')
      .mockResolvedValue({ ...VINCULO, estado: 'REVOCADO' })
    renderizarAutenticado(
      <SeccionApoderados estudianteId="e-1" estudianteNombres="Ana" />,
      AUXILIAR,
    )

    expect(await screen.findByText('Rosa Prueba')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Quitar acceso' }))
    const dialogo = screen.getByRole('dialog', { name: 'Quitar acceso al apoderado' })
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Ya no es apoderada')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Quitar acceso' }))
    expect(revocar).toHaveBeenCalledWith(expect.any(String), 'v-1', 'Ya no es apoderada')
  })
})
