import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { servicioAsistencia } from '../../services/asistencia'
import { servicioEstudiantes } from '../../services/estudiantes'
import { servicioMovimientos } from '../../services/movimientos'
import { servicioOrganizacion } from '../../services/organizacion'
import type { ResultadoAsistencia } from '../../types/asistencia'
import type { PendientesSalida, Permanencia, PermanenciaDelDia } from '../../types/movimientos'
import { hoyIso } from '../organizacion/formato'
import { ANIO_2026, AULA_1A, renderizarAutenticado } from '../organizacion/pruebas'
import { PanelPermanencias } from './PanelPermanencias'
import { PendientesSalidaPage } from './PendientesSalidaPage'

const HOY = hoyIso()

const PERMANENCIA: PermanenciaDelDia = {
  id: 'perm-1',
  tipo: 'PERMANENCIA',
  desde: HOY,
  hasta: HOY,
  hora_limite: '17:30:00',
  motivo: 'Ensayo del desfile',
  autoriza: 'Director',
  responsable: 'Prof. Rivas',
  responsable_cuenta: null,
  registrada_en: `${HOY}T14:00:00Z`,
  registrada_por: 'Auxiliar',
  anulada_en: null,
  motivo_anulacion: null,
  estudiantes: [
    {
      estudiante_id: 'e-1',
      codigo: 'EST-000001',
      apellidos: 'Quispe',
      nombres: 'Ana',
      quitado_en: null,
      motivo_quitado: null,
    },
    {
      estudiante_id: 'e-2',
      codigo: 'EST-000002',
      apellidos: 'Rojas',
      nombres: 'Luis',
      quitado_en: '2026-10-20T15:00:00Z',
      motivo_quitado: 'No participa',
    },
  ],
  situacion: [{ estudiante_id: 'e-1', estado: 'VENCIDA', aula: '1.º A' }],
}

function prepararAulas() {
  vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
  vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
}

afterEach(() => vi.restoreAllMocks())

describe('PanelPermanencias', () => {
  test('lista la permanencia con su responsable y la situación de quien sigue incluido', async () => {
    prepararAulas()
    vi.spyOn(servicioMovimientos, 'permanencias').mockResolvedValue({
      fecha: HOY,
      generado_en: `${HOY}T22:00:00Z`,
      permanencias: [PERMANENCIA],
    })
    const quitar = vi
      .spyOn(servicioMovimientos, 'quitarDePermanencia')
      .mockResolvedValue(PERMANENCIA as Permanencia)
    renderizarAutenticado(<PanelPermanencias version={0} alCompletar={vi.fn()} />)

    expect(await screen.findByText('Ensayo del desfile')).toBeInTheDocument()
    expect(screen.getByText('Hasta las 17:30')).toBeInTheDocument()
    expect(screen.getByText(/Responsable: Prof\. Rivas · autorizó Director/)).toBeInTheDocument()
    expect(screen.getByText('Vencida')).toBeInTheDocument()
    // Quien fue quitado no aparece.
    expect(screen.queryByText(/Rojas, Luis/)).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Quitar a Quispe, Ana' }))
    const dialogo = screen.getByRole('dialog', { name: 'Quitar de la permanencia' })
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Se retiró del ensayo')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Quitar' }))
    expect(quitar.mock.calls[0]!.slice(1)).toEqual([
      'perm-1',
      { estudiante_id: 'e-1', motivo: 'Se retiró del ensayo' },
    ])
  })

  test('nueva permanencia: exige estudiantes y responsable; «Todo el aula» y la cuenta opcional', async () => {
    prepararAulas()
    vi.spyOn(servicioMovimientos, 'permanencias').mockResolvedValue({
      fecha: HOY,
      generado_en: `${HOY}T22:00:00Z`,
      permanencias: [],
    })
    vi.spyOn(servicioMovimientos, 'responsables').mockResolvedValue([
      { id: 'cta-1', nombre: 'Ana Rivas', roles: ['DOCENTE'] },
    ])
    vi.spyOn(servicioEstudiantes, 'buscar').mockResolvedValue({
      total: 2,
      limite: 100,
      desplazamiento: 0,
      fecha: HOY,
      filas: [
        {
          id: 'e-1',
          codigo: 'EST-000001',
          apellidos: 'Quispe',
          nombres: 'Ana',
          aula: null,
          proxima_aula: null,
          fecha_nacimiento: null,
          documento: null,
        },
        {
          id: 'e-2',
          codigo: 'EST-000002',
          apellidos: 'Rojas',
          nombres: 'Luis',
          aula: null,
          proxima_aula: null,
          fecha_nacimiento: null,
          documento: null,
        },
      ],
    })
    const crear = vi
      .spyOn(servicioMovimientos, 'crearPermanencia')
      .mockResolvedValue({ ...PERMANENCIA, situacion: undefined } as unknown as Permanencia)
    const completar = vi.fn()
    renderizarAutenticado(<PanelPermanencias version={0} alCompletar={completar} />)

    expect(await screen.findByText('No hay permanencias autorizadas ese día.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Nueva permanencia' }))
    const dialogo = screen.getByRole('dialog', { name: 'Nueva permanencia autorizada' })
    const guardar = within(dialogo).getByRole('button', { name: 'Registrar permanencia' })

    await userEvent.click(guardar)
    expect(within(dialogo).getByText('Elige al menos un estudiante.')).toBeInTheDocument()

    await userEvent.selectOptions(await within(dialogo).findByLabelText('Aula'), '1.º A')
    await userEvent.click(await within(dialogo).findByRole('button', { name: 'Todo el aula' }))
    expect(within(dialogo).getByRole('list', { name: 'Estudiantes elegidos' })).toHaveTextContent(
      /Quispe, Ana.*Rojas, Luis/,
    )
    await userEvent.type(within(dialogo).getByLabelText('Hora límite'), '17:30')
    await userEvent.type(within(dialogo).getByLabelText('Quién autoriza'), 'Director')
    await userEvent.click(guardar)
    expect(
      within(dialogo).getByText('Indica el responsable (al menos 3 caracteres).'),
    ).toBeInTheDocument()

    // Elegir la cuenta completa el nombre si estaba vacío (N-68).
    await userEvent.selectOptions(
      within(dialogo).getByLabelText('Cuenta del responsable (opcional)'),
      'Ana Rivas',
    )
    expect(within(dialogo).getByLabelText('Responsable de la actividad')).toHaveValue('Ana Rivas')
    await userEvent.type(within(dialogo).getByLabelText('Actividad'), 'Ensayo del desfile')
    await userEvent.click(guardar)

    expect(crear.mock.calls[0]![1]).toEqual({
      estudiantes: ['e-1', 'e-2'],
      desde: HOY,
      hasta: null,
      hora_limite: '17:30',
      motivo: 'Ensayo del desfile',
      autoriza: 'Director',
      responsable: 'Ana Rivas',
      responsable_cuenta_id: 'cta-1',
    })
    expect(completar).toHaveBeenCalledWith(
      'Permanencia registrada para 2 estudiantes hasta las 17:30.',
    )
  })
})

const PENDIENTES: PendientesSalida = {
  fecha: HOY,
  generado_en: `${HOY}T22:00:00Z`,
  alcance: 'SECUNDARIA',
  conteos: {
    SIN_SALIDA: 1,
    TEMPORAL_SIN_RETORNO: 1,
    PERMANENCIA_VENCIDA: 1,
    AUTOMATICA_SIN_CONFIRMAR: 1,
  },
  filas: [
    {
      estudiante_id: 'e-4',
      codigo: 'EST-000004',
      apellidos: 'Torres',
      nombres: 'Iván',
      aula_id: 'aula-1a',
      aula: '1.º A',
      categoria: 'AUTOMATICA_SIN_CONFIRMAR',
      ingreso: { hora: '07:25:00', origen: 'QR' },
      ultimo: {
        id: 'h-auto',
        tipo: 'SALIDA_AUTOMATICA',
        origen: 'SISTEMA',
        fecha: HOY,
        hora_observada: null,
        hora_programada: '15:00:00',
        registrada_en: `${HOY}T20:00:00Z`,
        clasificacion: null,
        motivo_codigo: null,
        nota: null,
        motivo: null,
        aula_id: 'aula-1a',
        aula: '1.º A',
      },
      minutos_retraso: null,
      permanencia: null,
    },
    {
      estudiante_id: 'e-2',
      codigo: 'EST-000002',
      apellidos: 'Rojas',
      nombres: 'Luis',
      aula_id: 'aula-1a',
      aula: '1.º A',
      categoria: 'TEMPORAL_SIN_RETORNO',
      ingreso: { hora: '07:20:00', origen: 'QR' },
      ultimo: {
        id: 'h-temp',
        tipo: 'SALIDA_TEMPORAL',
        origen: 'MANUAL',
        fecha: HOY,
        hora_observada: '10:00:00',
        registrada_en: `${HOY}T15:00:00Z`,
        clasificacion: null,
        motivo_codigo: null,
        nota: null,
        motivo: 'Cita',
        aula_id: 'aula-1a',
        aula: '1.º A',
        autorizacion: {
          id: 'a',
          tipo: 'SALIDA_TEMPORAL',
          motivo: 'Cita',
          autoriza: 'Director',
          hora_prevista_retorno: '11:00:00',
        },
      },
      minutos_retraso: 40,
      permanencia: null,
    },
    {
      estudiante_id: 'e-1',
      codigo: 'EST-000001',
      apellidos: 'Quispe',
      nombres: 'Ana',
      aula_id: 'aula-1a',
      aula: '1.º A',
      categoria: 'PERMANENCIA_VENCIDA',
      ingreso: { hora: '07:15:00', origen: 'QR' },
      ultimo: null,
      minutos_retraso: null,
      permanencia: {
        id: 'perm-1',
        motivo: 'Ensayo',
        responsable: 'Prof. Rivas',
        hora_limite: '17:30:00',
      },
    },
    {
      estudiante_id: 'e-3',
      codigo: 'EST-000003',
      apellidos: 'Soto',
      nombres: 'Mía',
      aula_id: 'aula-1a',
      aula: '1.º A',
      categoria: 'SIN_SALIDA',
      ingreso: { hora: null, origen: 'MANUAL' },
      ultimo: null,
      minutos_retraso: null,
      permanencia: null,
    },
  ],
}

describe('PendientesSalidaPage', () => {
  test('agrupa por categoría con la acción que corresponde y registra la salida', async () => {
    prepararAulas()
    const consulta = vi.spyOn(servicioMovimientos, 'pendientes').mockResolvedValue(PENDIENTES)
    const salida = vi
      .spyOn(servicioAsistencia, 'salidaManual')
      .mockResolvedValue({ resultado: 'CONFIRMADO' } as ResultadoAsistencia)
    renderizarAutenticado(<PendientesSalidaPage />)

    const temporal = await screen.findByRole('region', { name: 'Salida temporal sin retorno (1)' })
    expect(temporal).toHaveTextContent('Retraso de 40 min')
    expect(within(temporal).getByRole('button', { name: 'Registrar retorno' })).toBeInTheDocument()
    expect(within(temporal).getByRole('button', { name: 'No volvió' })).toBeInTheDocument()
    const vencida = screen.getByRole('region', { name: 'Permanencia vencida (1)' })
    expect(vencida).toHaveTextContent('Ensayo (Prof. Rivas) hasta las 17:30')
    // F10d: la salida automática se confirma desde aquí (N-78).
    const automatica = screen.getByRole('region', { name: 'Salida automática sin confirmar (1)' })
    expect(automatica).toHaveTextContent('salida automática programada a las 15:00')
    expect(within(automatica).getByRole('button', { name: 'Confirmar salida' })).toBeInTheDocument()

    const sinSalida = screen.getByRole('region', { name: 'Sin salida (1)' })
    await userEvent.click(within(sinSalida).getByRole('button', { name: 'Registrar salida' }))
    const dialogo = screen.getByRole('dialog', { name: 'Registrar salida' })
    await userEvent.type(within(dialogo).getByLabelText('Hora real de la salida'), '15:10')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar salida' }))
    expect(salida.mock.calls[0]![1]).toEqual({
      estudiante_id: 'e-3',
      fecha: HOY,
      hora_observada: '15:10',
      motivo: null,
    })
    expect(await screen.findByText('Salida registrada: Soto, Mía.')).toBeInTheDocument()

    // Filtro por grado: se consulta solo ese grado.
    await userEvent.click(
      await within(screen.getByRole('group', { name: 'Aula' })).findByRole('button', {
        name: 'Todo 1.º',
      }),
    )
    expect(consulta).toHaveBeenLastCalledWith({ fecha: HOY, grado: 1 }, expect.anything())
  })
})
