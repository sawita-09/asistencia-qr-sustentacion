import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { servicioCorrecciones } from '../../services/correcciones'
import { servicioEstudiantes } from '../../services/estudiantes'
import { servicioMovimientos } from '../../services/movimientos'
import type { ResultadoAsistencia } from '../../types/asistencia'
import type { DiaEstudiante, HechoDia } from '../../types/correcciones'
import type { FueraAhora } from '../../types/movimientos'
import { hoyIso } from '../organizacion/formato'
import { renderizarAutenticado } from '../organizacion/pruebas'
import { MovimientosPage } from './MovimientosPage'

const HOY = hoyIso()

const ESTUDIANTE = {
  id: 'e-1',
  codigo: 'EST-000001',
  apellidos: 'Quispe',
  nombres: 'Ana',
  aula: { id: 'a', nombre: '1.º A', anio: 2026, asignacion_id: 's' },
  proxima_aula: null,
  fecha_nacimiento: null,
  documento: null,
}

function hecho(id: string, tipo: string, hora: string, cambios: Partial<HechoDia> = {}): HechoDia {
  return {
    id,
    tipo,
    origen: 'MANUAL',
    fecha: HOY,
    hora_observada: hora,
    registrada_en: `${HOY}T${hora}Z`,
    clasificacion: tipo === 'INGRESO' ? 'PUNTUAL' : null,
    motivo_codigo: null,
    nota: null,
    motivo: null,
    aula_id: 'a',
    aula: '1.º A',
    anulado_en: null,
    motivo_anulacion: null,
    relacionado_id: null,
    ...cambios,
  }
}

const TEMPORAL = hecho('h-temporal', 'SALIDA_TEMPORAL', '10:00:00', {
  autorizacion: {
    id: 'aut',
    tipo: 'SALIDA_TEMPORAL',
    motivo: 'Cita médica',
    autoriza: 'Subdirectora',
    hora_prevista_retorno: '11:00:00',
  },
})

function dia(cambios: Partial<DiaEstudiante> = {}): DiaEstudiante {
  return {
    fecha: HOY,
    estudiante: ESTUDIANTE,
    lectivo: true,
    con_asignacion: true,
    cerrado: false,
    estado: null,
    permanencia: 'DENTRO',
    hechos: [hecho('h-ingreso', 'INGRESO', '07:20:00')],
    regularizaciones: [],
    justificaciones: [],
    ...cambios,
  }
}

const FUERA: FueraAhora = {
  fecha: HOY,
  generado_en: `${HOY}T16:30:00Z`,
  filas: [
    {
      estudiante_id: 'e-2',
      codigo: 'EST-000002',
      apellidos: 'Rojas',
      nombres: 'Luis',
      aula_id: 'a',
      aula: '1.º A',
      salida: TEMPORAL,
      hora_prevista_retorno: '11:00:00',
      minutos_retraso: 25,
    },
  ],
}

const CONFIRMADO = { resultado: 'CONFIRMADO' } as ResultadoAsistencia

async function elegirEstudiante() {
  vi.spyOn(servicioEstudiantes, 'buscar').mockResolvedValue({
    total: 1,
    limite: 8,
    desplazamiento: 0,
    fecha: HOY,
    filas: [ESTUDIANTE],
  })
  await userEvent.type(screen.getByLabelText('Estudiante'), 'qui')
  await userEvent.click(await screen.findByRole('button', { name: /Quispe, Ana/ }))
}

afterEach(() => vi.restoreAllMocks())

describe('MovimientosPage', () => {
  test('«Fuera ahora» muestra el retraso y registra el retorno sin pedir motivo', async () => {
    vi.spyOn(servicioMovimientos, 'fuera').mockResolvedValue(FUERA)
    const retorno = vi.spyOn(servicioMovimientos, 'retorno').mockResolvedValue({
      ...CONFIRMADO,
      hecho: hecho('h-retorno', 'RETORNO', '11:25:00', { minutos_retraso: 25 }),
    })
    renderizarAutenticado(<MovimientosPage />)

    const fuera = await screen.findByRole('region', { name: 'Fuera ahora' })
    expect(within(fuera).getByText('Retraso de 25 min')).toBeInTheDocument()
    expect(within(fuera).getByText(/autorizó Subdirectora/)).toBeInTheDocument()

    await userEvent.click(within(fuera).getByRole('button', { name: 'Registrar retorno' }))
    const dialogo = screen.getByRole('dialog', { name: 'Registrar retorno' })
    expect(dialogo).toHaveTextContent('Debía volver a las 11:00.')
    expect(within(dialogo).queryByLabelText('Motivo')).toBeNull()
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar retorno' }))

    expect(retorno.mock.calls[0]![1]).toEqual({
      estudiante_id: 'e-2',
      fecha: HOY,
      hora_observada: null,
      nota: null,
    })
    expect(await screen.findByText('Retorno registrado con 25 min de retraso.')).toBeInTheDocument()
  })

  test('dentro: la salida temporal exige quién autoriza, la hora prevista y el motivo', async () => {
    vi.spyOn(servicioMovimientos, 'fuera').mockResolvedValue({ ...FUERA, filas: [] })
    vi.spyOn(servicioCorrecciones, 'dia').mockResolvedValue(dia())
    const temporal = vi.spyOn(servicioMovimientos, 'salidaTemporal').mockResolvedValue(CONFIRMADO)
    renderizarAutenticado(<MovimientosPage />)
    expect(await screen.findByText('Nadie está fuera con una salida temporal.')).toBeInTheDocument()
    await elegirEstudiante()

    expect(await screen.findByText('Dentro')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Registrar retorno' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Anular el último movimiento' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Salida temporal' }))
    const dialogo = screen.getByRole('dialog', { name: 'Salida temporal' })
    const guardar = within(dialogo).getByRole('button', { name: 'Registrar salida temporal' })

    await userEvent.click(guardar)
    expect(
      within(dialogo).getByText('Indica quién autoriza (al menos 3 caracteres).'),
    ).toBeInTheDocument()
    await userEvent.type(within(dialogo).getByLabelText('Quién autoriza'), 'Subdirectora')
    await userEvent.click(guardar)
    expect(within(dialogo).getByText('Indica la hora prevista de retorno.')).toBeInTheDocument()
    await userEvent.type(within(dialogo).getByLabelText('Hora prevista de retorno'), '11:00')
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Cita médica')
    await userEvent.click(guardar)

    expect(temporal.mock.calls[0]![1]).toEqual({
      estudiante_id: 'e-1',
      fecha: HOY,
      motivo: 'Cita médica',
      autoriza: 'Subdirectora',
      hora_observada: null,
      hora_prevista_retorno: '11:00',
    })
    expect(await screen.findByText('Salida temporal registrada.')).toBeInTheDocument()
  })

  test('fuera: ofrece retorno, conversión y anular la salida temporal (último movimiento)', async () => {
    vi.spyOn(servicioMovimientos, 'fuera').mockResolvedValue({ ...FUERA, filas: [] })
    vi.spyOn(servicioCorrecciones, 'dia').mockResolvedValue(
      dia({
        permanencia: 'FUERA_TEMPORAL',
        hechos: [hecho('h-ingreso', 'INGRESO', '07:20:00'), TEMPORAL],
      }),
    )
    const anular = vi.spyOn(servicioMovimientos, 'anular').mockResolvedValue(dia())
    renderizarAutenticado(<MovimientosPage />)
    await elegirEstudiante()

    expect(await screen.findByText('Fuera (salida temporal)')).toBeInTheDocument()
    expect(
      screen.getByText(/Autorizó Subdirectora · Cita médica · debía volver 11:00/),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Convertir en definitiva' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Salida anticipada' })).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Anular el último movimiento' }))
    const dialogo = screen.getByRole('dialog', { name: 'Anular el último movimiento' })
    expect(dialogo).toHaveTextContent('Se anulará este registro: Salida temporal de las 10:00.')
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Registrada por error')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Anular' }))

    expect(anular.mock.calls[0]![1]).toEqual({
      hecho_id: 'h-temporal',
      motivo: 'Registrada por error',
    })
    expect(await screen.findByText('Movimiento anulado.')).toBeInTheDocument()
  })
})

describe('MovimientosPage reorganizada (N-186)', () => {
  test('el buscador va arriba con foco; «Fuera ahora» y «Permanencias» son pestañas', async () => {
    vi.spyOn(servicioMovimientos, 'fuera').mockResolvedValue(FUERA)
    vi.spyOn(servicioMovimientos, 'permanencias').mockResolvedValue({
      fecha: HOY,
      generado_en: '2026-10-27T15:00:00Z',
      permanencias: [],
    })
    renderizarAutenticado(<MovimientosPage />)

    expect(screen.getByLabelText('Estudiante')).toHaveFocus()
    expect(await screen.findByRole('tab', { name: 'Fuera ahora (1)' })).toBeInTheDocument()
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'Fuera ahora (1)',
      'Permanencias',
    ])
    expect(await screen.findByRole('region', { name: 'Fuera ahora' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Permanencias autorizadas' })).toBeNull()
    await userEvent.click(screen.getByRole('tab', { name: 'Permanencias' }))
    expect(
      await screen.findByRole('region', { name: 'Permanencias autorizadas' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Fuera ahora' })).toBeNull()
  })

  test('al elegir, la tarjeta muestra el estado, la línea de tiempo y solo lo que aplica', async () => {
    vi.spyOn(servicioMovimientos, 'fuera').mockResolvedValue({ ...FUERA, filas: [] })
    vi.spyOn(servicioCorrecciones, 'dia').mockResolvedValue(
      dia({ permanencia: 'DENTRO', hechos: [hecho('h-ingreso', 'INGRESO', '07:42:00')] }),
    )
    renderizarAutenticado(<MovimientosPage />)
    await elegirEstudiante()
    const tarjeta = await screen.findByRole('region', { name: 'Estado de hoy' })
    expect(tarjeta).toHaveTextContent('Dentro desde las 07:42')
    expect(within(tarjeta).getByRole('button', { name: 'Salida temporal' })).toBeInTheDocument()
    expect(within(tarjeta).queryByRole('button', { name: 'Registrar retorno' })).toBeNull()
    expect(within(tarjeta).getByRole('list', { name: 'Línea de tiempo' })).toHaveTextContent(
      'Ingreso · 07:42',
    )
  })
})
