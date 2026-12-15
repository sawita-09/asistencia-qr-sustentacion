import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import * as archivos from '../../lib/archivos'
import { ErrorApi } from '../../services/api'
import { servicioCarnets } from '../../services/carnets'
import { servicioOperaciones } from '../../services/operaciones'
import { servicioOrganizacion } from '../../services/organizacion'
import type { FilaCarnets } from '../../types/carnets'
import type { AsignacionDocente } from '../../types/organizacion'
import { ADMIN, ANIO_2026, AULA_1A, renderizarAutenticado } from '../organizacion/pruebas'
import { AVISO_PDF, AVISO_SIN_PDF, CarnetsPage } from './CarnetsPage'

const SIN: FilaCarnets = {
  estudiante_id: 'e-1',
  codigo: 'EST-000001',
  apellidos: 'Quispe',
  nombres: 'Ana',
  credencial: null,
  total_emitidas: 0,
}
const CON: FilaCarnets = {
  ...SIN,
  estudiante_id: 'e-2',
  codigo: 'EST-000002',
  apellidos: 'Rojas',
  nombres: 'Luis',
  credencial: {
    id: 'c-1',
    estudiante_id: 'e-2',
    estado: 'ACTIVA',
    lote_id: 'l-1',
    // 00:30 UTC del 20 es la noche del 19 en Lima (W3).
    emitida_en: '2026-10-20T00:30:00Z',
    revocada_en: null,
    motivo_revocacion: null,
    credencial_anterior_id: null,
  },
  total_emitidas: 2,
}

function preparar() {
  vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
  vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
  vi.spyOn(servicioCarnets, 'listar').mockResolvedValue({
    aula_id: AULA_1A.id,
    fecha: '2026-10-20',
    filas: [SIN, CON],
  })
  return vi.spyOn(archivos, 'guardarArchivo').mockImplementation(() => {})
}

beforeEach(() => {
  vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('CarnetsPage', () => {
  test('lista el aula, selecciona a los que no tienen carnet y descarga el PDF', async () => {
    const guardar = preparar()
    const emitir = vi.spyOn(servicioCarnets, 'emitir').mockResolvedValue({
      blob: new Blob(['%PDF'], { type: 'application/pdf' }),
      nombre: 'carnets-20261020.pdf',
      carnets: 1,
    })
    renderizarAutenticado(<CarnetsPage />)

    expect(await screen.findByText('Quispe, Ana')).toBeInTheDocument()
    expect(screen.getByText('Sin carnet')).toBeInTheDocument()
    expect(screen.getByText(/1 repuesto/)).toBeInTheDocument()
    expect(screen.getByText(/emitido el 19 oct\. 2026/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Emitir carnets (0)' })).toBeDisabled()
    // Son botones visibles: «Quitar selección» solo se activa cuando hay algo elegido.
    expect(screen.getByRole('button', { name: 'Quitar selección' })).toBeDisabled()

    await userEvent.click(
      screen.getByRole('button', { name: 'Seleccionar los que no tienen carnet' }),
    )
    expect(screen.getByRole('button', { name: 'Quitar selección' })).toBeEnabled()
    await userEvent.click(screen.getByRole('button', { name: 'Emitir carnets (1)' }))

    expect(await screen.findByText(new RegExp(AVISO_PDF.slice(0, 20)))).toBeInTheDocument()
    const [operationId, datos] = emitir.mock.calls[0]!
    expect(operationId).toMatch(/^[0-9a-f-]{36}$/)
    expect(datos).toEqual({ estudiantes: ['e-1'], reposicion: false })
    expect(guardar).toHaveBeenCalledWith(expect.any(Blob), 'carnets-20261020.pdf')
  })

  test('la tutora ve su aula antes del primer día, cuando su tutoría aún no está vigente (N-216)', async () => {
    preparar()
    vi.spyOn(servicioOrganizacion, 'misAsignacionesDocentes').mockResolvedValue([
      {
        id: 'asg-1',
        tipo: 'TUTORIA',
        vigente: false,
        vigente_al_empezar: true,
        aula: { id: AULA_1A.id, nombre: AULA_1A.nombre },
      } as unknown as AsignacionDocente,
    ])
    renderizarAutenticado(<CarnetsPage />, { ...ADMIN, roles: ['DOCENTE'] })

    expect(await screen.findByText('Quispe, Ana')).toBeInTheDocument()
    expect(servicioCarnets.listar).toHaveBeenCalledWith(AULA_1A.id, expect.anything())
  })

  test('con un estudiante que ya tiene carnet solo se puede reponer, con motivo', async () => {
    const guardar = preparar()
    const emitir = vi.spyOn(servicioCarnets, 'emitir').mockResolvedValue({
      blob: new Blob(['%PDF']),
      nombre: 'carnets.pdf',
      carnets: 1,
    })
    renderizarAutenticado(<CarnetsPage />)

    await userEvent.click(await screen.findByRole('checkbox', { name: 'Seleccionar a Luis Rojas' }))
    expect(screen.getByRole('button', { name: 'Emitir carnets (0)' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Reponer (1)' }))
    const dialogo = screen.getByRole('dialog')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Reponer y descargar' }))
    expect(within(dialogo).getByText(/Indica el motivo/)).toBeInTheDocument()
    expect(emitir).not.toHaveBeenCalled()

    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Carnet extraviado')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Reponer y descargar' }))

    expect(await screen.findByText(new RegExp(AVISO_PDF.slice(0, 20)))).toBeInTheDocument()
    expect(emitir.mock.calls[0]![1]).toEqual({
      estudiantes: ['e-2'],
      reposicion: true,
      motivo: 'Carnet extraviado',
    })
    expect(guardar).toHaveBeenCalled()
  })

  test('si la emisión quedó registrada pero el PDF no llegó, avisa que hay que reponer', async () => {
    const guardar = preparar()
    // Tras un fallo de red, useComando devuelve el resultado confirmado (el lote), no el archivo.
    vi.spyOn(servicioCarnets, 'emitir').mockResolvedValue({
      lote_id: 'l-9',
    } as unknown as Awaited<ReturnType<typeof servicioCarnets.emitir>>)
    renderizarAutenticado(<CarnetsPage />)

    await userEvent.click(await screen.findByRole('checkbox', { name: 'Seleccionar a Ana Quispe' }))
    await userEvent.click(screen.getByRole('button', { name: 'Emitir carnets (1)' }))

    expect(await screen.findByText(AVISO_SIN_PDF)).toBeInTheDocument()
    expect(guardar).not.toHaveBeenCalled()
  })

  test('se selecciona toda el aula y se repone en un paso aunque alguien no tenga carnet (W19)', async () => {
    preparar()
    const emitir = vi.spyOn(servicioCarnets, 'emitir').mockResolvedValue({
      blob: new Blob(['%PDF']),
      nombre: 'carnets.pdf',
      carnets: 2,
    })
    renderizarAutenticado(<CarnetsPage />)

    await userEvent.click(await screen.findByRole('button', { name: 'Seleccionar toda el aula' }))
    // Mezcla: la emisión sola no sirve; la reposición cubre a los dos.
    expect(screen.getByRole('button', { name: 'Emitir carnets (1)' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Reponer y emitir (2)' }))
    const dialogo = screen.getByRole('dialog')
    expect(dialogo).toHaveTextContent('1 estudiante tiene carnet: el anterior deja de valer')
    expect(dialogo).toHaveTextContent('1 estudiante no tiene carnet: se le emite el primero')
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Cambio de diseño del carnet')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Reponer y descargar' }))

    await screen.findByText(new RegExp(AVISO_PDF.slice(0, 20)))
    expect(emitir.mock.calls[0]![1]).toEqual({
      estudiantes: expect.arrayContaining(['e-1', 'e-2']),
      reposicion: true,
      motivo: 'Cambio de diseño del carnet',
    })
  })
  test('tras una emisión incierta se puede reintentar con la misma operación (12-12-2026)', async () => {
    preparar()
    const otra: FilaCarnets = { ...SIN, estudiante_id: 'e-3', apellidos: 'Salas', nombres: 'Rosa' }
    vi.spyOn(servicioCarnets, 'listar').mockResolvedValue({
      aula_id: AULA_1A.id,
      fecha: '2026-10-20',
      filas: [SIN, CON, otra],
    })
    vi.spyOn(servicioOperaciones, 'consultar').mockResolvedValue({
      confirmada: false,
      resultado: null,
    })
    const red = new ErrorApi({ tipo: 'red', codigo: 'sin_red', mensaje: 'Sin conexión.' })
    const pdf = { blob: new Blob(['%PDF']), nombre: 'carnets.pdf', carnets: 1 }
    const emitir = vi
      .spyOn(servicioCarnets, 'emitir')
      .mockRejectedValueOnce(red)
      .mockResolvedValueOnce(pdf)
      .mockRejectedValueOnce(red)
      .mockResolvedValueOnce(pdf)
    renderizarAutenticado(<CarnetsPage />)

    await userEvent.click(await screen.findByRole('checkbox', { name: 'Seleccionar a Ana Quispe' }))
    await userEvent.click(screen.getByRole('button', { name: 'Emitir carnets (1)' }))
    expect(await screen.findByText(/No se pudo confirmar si se guardó/)).toBeInTheDocument()

    // Mismo intento: la misma operación (el servidor no duplica).
    await userEvent.click(screen.getByRole('button', { name: 'Emitir carnets (1)' }))
    await screen.findByText(new RegExp(AVISO_PDF.slice(0, 20)))
    expect(emitir.mock.calls[1]![0]).toBe(emitir.mock.calls[0]![0])

    // Un intento nuevo que queda incierto y luego otra selección: operación nueva.
    await userEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar a Rosa Salas' }))
    await userEvent.click(screen.getByRole('button', { name: 'Emitir carnets (1)' }))
    expect(await screen.findByText(/No se pudo confirmar si se guardó/)).toBeInTheDocument()
    expect(emitir.mock.calls[2]![0]).not.toBe(emitir.mock.calls[0]![0])
    await userEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar a Ana Quispe' }))
    await userEvent.click(screen.getByRole('button', { name: 'Emitir carnets (2)' }))
    await vi.waitFor(() => expect(emitir).toHaveBeenCalledTimes(4))
    expect(emitir.mock.calls[3]![0]).not.toBe(emitir.mock.calls[2]![0])
    expect(emitir.mock.calls[3]![1]).toEqual({
      estudiantes: ['e-1', 'e-3'],
      reposicion: false,
    })
  })

  test('tras «ya se había registrado» el siguiente «Emitir» usa una operación nueva (12-12-2026)', async () => {
    preparar()
    const emitir = vi
      .spyOn(servicioCarnets, 'emitir')
      .mockRejectedValueOnce(
        new ErrorApi({
          tipo: 'http',
          estado: 409,
          codigo: 'emision_sin_pdf',
          mensaje: 'Esta emisión ya se había registrado.',
        }),
      )
      .mockResolvedValueOnce({ blob: new Blob(['%PDF']), nombre: 'carnets.pdf', carnets: 1 })
    renderizarAutenticado(<CarnetsPage />)

    await userEvent.click(await screen.findByRole('checkbox', { name: 'Seleccionar a Ana Quispe' }))
    await userEvent.click(screen.getByRole('button', { name: 'Emitir carnets (1)' }))
    expect(await screen.findByText('Esta emisión ya se había registrado.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Emitir carnets (1)' }))
    await screen.findByText(new RegExp(AVISO_PDF.slice(0, 20)))
    expect(emitir.mock.calls[1]![0]).not.toBe(emitir.mock.calls[0]![0])
  })
})
