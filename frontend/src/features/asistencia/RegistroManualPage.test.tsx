import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ErrorApi } from '../../services/api'
import { servicioAsistencia } from '../../services/asistencia'
import { servicioOrganizacion } from '../../services/organizacion'
import type { FilaRelacion, RelacionDiaria, ResultadoAsistencia } from '../../types/asistencia'
import { ANIO_2026, AULA_1A, renderizarAutenticado, VERSION_1 } from '../organizacion/pruebas'
import { RegistroManualPage } from './RegistroManualPage'

function fila(cambios: Partial<FilaRelacion>): FilaRelacion {
  return {
    estudiante_id: 'e-1',
    codigo: 'EST-000001',
    apellidos: 'Quispe',
    nombres: 'Ana',
    documento: { tipo: 'DNI', numero: '70000001' },
    aula_id: AULA_1A.id,
    aula: '1.º A',
    grado: 1,
    seccion: 'A',
    estado: 'SIN_INGRESO',
    origen: null,
    ingreso: null,
    salida: null,
    ...cambios,
  }
}

const RELACION: RelacionDiaria = {
  fecha: '2026-10-20',
  generado_en: '2026-10-20T15:00:00Z',
  aulas: [],
  filas: [
    fila({ estudiante_id: 'e-1', apellidos: 'Quispe', nombres: 'Ana' }),
    fila({ estudiante_id: 'e-2', apellidos: 'Álvarez', nombres: 'Luis' }),
    fila({
      estudiante_id: 'e-3',
      apellidos: 'Rojas',
      nombres: 'Mía',
      estado: 'PUNTUAL',
      origen: 'QR',
      ingreso: { hora: '07:20:00', origen: 'QR', registrada_en: '2026-10-20T12:20:00Z' },
    }),
  ],
}

const RESULTADO = {
  resultado: 'CONFIRMADO',
  fecha: '2026-10-20',
  estudiante: { id: 'e-1', codigo: 'EST-000001', apellidos: 'Quispe', nombres: 'Ana' },
  hecho: { tipo: 'INGRESO', origen: 'MANUAL', clasificacion: 'TARDANZA', hora_observada: null },
  estado: null,
} as unknown as ResultadoAsistencia

function preparar() {
  vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
  vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
  vi.spyOn(servicioOrganizacion, 'listarVersionesHorario').mockResolvedValue([VERSION_1])
  vi.spyOn(servicioAsistencia, 'motivos').mockResolvedValue([
    { codigo: 'OLVIDO_CARNET', nombre: 'Olvidó el carnet' },
  ])
  return vi.spyOn(servicioAsistencia, 'relacion').mockResolvedValue(RELACION)
}

afterEach(() => vi.restoreAllMocks())

describe('RegistroManualPage', () => {
  test('lista a los que faltan, en orden alfabético, y registra con un solo botón', async () => {
    preparar()
    const ingreso = vi.spyOn(servicioAsistencia, 'ingresoManual').mockResolvedValue(RESULTADO)
    renderizarAutenticado(<RegistroManualPage />)

    const lista = await screen.findByRole('region', { name: '1.º A' })
    const nombres = within(lista)
      .getAllByText(/, /)
      .map((n) => n.textContent)
    expect(nombres).toEqual(['Álvarez, Luis', 'Quispe, Ana'])
    expect(within(lista).queryByText('Rojas, Mía')).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Tardanza: Quispe, Ana' }))
    expect(ingreso).toHaveBeenCalledOnce()
    expect(ingreso.mock.calls[0]![1]).toEqual({
      estudiante_id: 'e-1',
      fecha: expect.any(String),
      clasificacion: 'TARDANZA',
    })
    expect(await screen.findByText(/Quispe, Ana · .*Tardanza/)).toBeInTheDocument()
  })

  test('el filtro muestra también a los que ya tienen ingreso, sin botones', async () => {
    preparar()
    renderizarAutenticado(<RegistroManualPage />)
    await screen.findByRole('region', { name: '1.º A' })
    await userEvent.click(screen.getByRole('radio', { name: 'Con ingreso' }))
    expect(screen.getByText('Rojas, Mía')).toBeInTheDocument()
    expect(screen.queryByText('Quispe, Ana')).toBeNull()
    expect(screen.queryByRole('button', { name: /Puntual: Rojas/ })).toBeNull()
    await userEvent.click(screen.getByRole('radio', { name: 'Todos' }))
    expect(screen.getByText('Quispe, Ana')).toBeInTheDocument()
  })

  test('«Más…» exige elegir la clasificación (nada preseleccionado) y envía motivo y nota', async () => {
    preparar()
    const ingreso = vi.spyOn(servicioAsistencia, 'ingresoManual').mockResolvedValue(RESULTADO)
    renderizarAutenticado(<RegistroManualPage />)

    await userEvent.click(await screen.findByRole('button', { name: 'Más opciones: Quispe, Ana' }))
    const dialogo = screen.getByRole('dialog', { name: 'Registrar ingreso' })
    expect(within(dialogo).getByRole('radio', { name: 'Puntual' })).not.toBeChecked()
    expect(within(dialogo).getByRole('radio', { name: 'Tardanza' })).not.toBeChecked()
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }))
    expect(within(dialogo).getByRole('alert')).toHaveTextContent('Elige la clasificación')
    expect(ingreso).not.toHaveBeenCalled()

    await userEvent.click(within(dialogo).getByRole('radio', { name: 'Puntual' }))
    await userEvent.selectOptions(
      within(dialogo).getByLabelText('Motivo (opcional)'),
      'OLVIDO_CARNET',
    )
    await userEvent.type(within(dialogo).getByLabelText('Nota (opcional)'), 'Vino sin carnet')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }))
    expect(ingreso.mock.calls[0]![1]).toMatchObject({
      clasificacion: 'PUNTUAL',
      hora_observada: null,
      motivo_codigo: 'OLVIDO_CARNET',
      nota: 'Vino sin carnet',
    })
  })

  test('una salida fuera de horario pide el motivo y abre «Más…» con el aviso', async () => {
    preparar()
    vi.spyOn(servicioAsistencia, 'salidaManual').mockRejectedValue(
      new ErrorApi({
        tipo: 'http',
        estado: 422,
        codigo: 'motivo_requerido',
        mensaje: 'Indica el motivo del cambio (entre 3 y 500 caracteres).',
      }),
    )
    renderizarAutenticado(<RegistroManualPage />)
    await screen.findByRole('region', { name: '1.º A' })
    await userEvent.click(screen.getByRole('radio', { name: 'Salida' }))

    await userEvent.click(screen.getByRole('button', { name: 'Salida: Rojas, Mía' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Indica el motivo')
    await userEvent.click(screen.getByRole('button', { name: 'Más opciones: Rojas, Mía' }))
    const dialogo = screen.getByRole('dialog', { name: 'Registrar salida' })
    expect(dialogo).toHaveTextContent('Indica el motivo')
    expect(within(dialogo).getByLabelText('Motivo')).toBeInTheDocument()
  })
})

describe('Ingreso manual dentro del horario (N-202)', () => {
  test('en el ingreso de hoy muestra la franja del horario general', async () => {
    preparar()
    renderizarAutenticado(<RegistroManualPage />)
    const franja = await screen.findByRole('note', { name: 'Horario del ingreso manual' })
    expect(franja).toHaveTextContent('El ingreso manual de hoy se registra de 07:15 a 15:30')
    expect(franja).toHaveTextContent('un aula con horario especial usa el suyo')
  })

  test('en la salida no se muestra: la salida manual no tiene esa franja', async () => {
    preparar()
    renderizarAutenticado(<RegistroManualPage />)
    await screen.findByRole('note', { name: 'Horario del ingreso manual' })
    await userEvent.click(screen.getByRole('radio', { name: 'Salida' }))
    expect(screen.queryByRole('note', { name: 'Horario del ingreso manual' })).toBeNull()
  })

  test('en otra fecha (contingencia) tampoco: se carga a cualquier hora', async () => {
    preparar()
    renderizarAutenticado(<RegistroManualPage />)
    await screen.findByRole('note', { name: 'Horario del ingreso manual' })
    const fecha = screen.getByLabelText('Fecha')
    await userEvent.clear(fecha)
    await userEvent.type(fecha, '2026-10-01')
    expect(screen.queryByRole('note', { name: 'Horario del ingreso manual' })).toBeNull()
  })

  test('un ingreso fuera de horario muestra en la fila el aviso del servidor', async () => {
    preparar()
    vi.spyOn(servicioAsistencia, 'ingresoManual').mockRejectedValue(
      new ErrorApi({
        tipo: 'http',
        estado: 409,
        codigo: 'fuera_de_horario',
        mensaje:
          'El ingreso manual de hoy se registra entre las 07:15 y las 15:30 (horario del aula).',
      }),
    )
    renderizarAutenticado(<RegistroManualPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Puntual: Quispe, Ana' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('entre las 07:15 y las 15:30')
  })
})

describe('Justificación desde el registro manual (N-178)', () => {
  test('«Más…» ofrece registrar una justificación con el estudiante ya puesto', async () => {
    preparar()
    renderizarAutenticado(<RegistroManualPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Más opciones: Quispe, Ana' }))
    await userEvent.click(screen.getByRole('button', { name: 'Registrar una justificación…' }))
    const dialogo = screen.getByRole('dialog', { name: 'Registrar justificación' })
    expect(dialogo).toHaveTextContent('Quispe, Ana')
  })
})
