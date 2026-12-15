import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { servicioAsistencia } from '../../services/asistencia'
import { servicioOrganizacion } from '../../services/organizacion'
import { ADMIN, renderizarAutenticado, VERSION_1 } from '../organizacion/pruebas'
import { EscanerPage, MENSAJE_HORA_EQUIPO } from './EscanerPage'
import * as camara from './useCamara'

// La cámara real (zxing) no existe en las pruebas: se observa qué se le pide.
vi.mock('./useCamara', async (importar) => {
  const real = await importar<typeof import('./useCamara')>()
  return { ...real, useCamara: vi.fn(), useCamarasDisponibles: vi.fn(() => []) }
})

const AUXILIAR = { ...ADMIN, roles: ['AUXILIAR' as const] }

beforeEach(() => {
  vi.spyOn(servicioOrganizacion, 'listarVersionesHorario').mockResolvedValue([VERSION_1])
  vi.mocked(camara.useCamarasDisponibles).mockReturnValue([])
  localStorage.clear()
})
afterEach(() => vi.restoreAllMocks())

describe('EscanerPage: horarios y cámara (N-184)', () => {
  test('la franja muestra el horario general del día', async () => {
    renderizarAutenticado(<EscanerPage />, AUXILIAR)
    const franja = await screen.findByRole('region', { name: 'Horario de hoy' })
    expect(franja).toHaveTextContent('Apertura 07:15')
    expect(franja).toHaveTextContent('Entrada 07:30')
    expect(franja).toHaveTextContent('Puntual hasta 07:40')
    expect(franja).toHaveTextContent('Límite del QR 07:45')
    expect(franja).toHaveTextContent('Salida 14:45')
  })

  test('con una sola cámara no hay «Cambiar cámara»; por defecto se pide la trasera', async () => {
    vi.mocked(camara.useCamarasDisponibles).mockReturnValue([{ deviceId: 'a', label: 'Cámara 1' }])
    renderizarAutenticado(<EscanerPage />, AUXILIAR)
    await screen.findByRole('region', { name: 'Horario de hoy' })
    expect(screen.queryByRole('button', { name: /Cambiar cámara/ })).toBeNull()
    expect(screen.queryByLabelText('Dispositivo')).toBeNull()
    expect(vi.mocked(camara.useCamara).mock.lastCall![0]).toMatchObject({
      facingMode: 'environment',
    })
  })

  test('con varias cámaras, «Cambiar cámara» alterna trasera y frontal y lo recuerda', async () => {
    vi.mocked(camara.useCamarasDisponibles).mockReturnValue([
      { deviceId: 'a', label: 'camera2 0, facing back' },
      { deviceId: 'b', label: 'camera2 1, facing front' },
    ])
    const { unmount } = renderizarAutenticado(<EscanerPage />, AUXILIAR)
    const seccion = await screen.findByRole('region', { name: 'Cámara' })
    expect(within(seccion).getByText(/Cámara trasera/)).toBeInTheDocument()
    await userEvent.click(within(seccion).getByRole('button', { name: 'Cambiar cámara' }))
    expect(within(seccion).getByText(/Cámara frontal/)).toBeInTheDocument()
    expect(vi.mocked(camara.useCamara).mock.lastCall![0]).toMatchObject({ facingMode: 'user' })
    unmount()

    renderizarAutenticado(<EscanerPage />, AUXILIAR)
    expect(await screen.findByText(/Cámara frontal/)).toBeInTheDocument()
  })
})

describe('EscanerPage sin conexión (N-195 a N-197)', () => {
  const HOY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date())
  const TOKEN = 'ABCDEFGHIJKLMNOPQRSTUVWXY'
  function enLinea(valor: boolean) {
    Object.defineProperty(navigator, 'onLine', { value: valor, configurable: true })
  }
  afterEach(() => enLinea(true))

  test('sin red avisa, muestra lo pendiente, lo vencido y lo de otra cuenta', async () => {
    enLinea(false)
    localStorage.setItem(
      'escaner.cola.admin-1',
      JSON.stringify([
        {
          id: 'op-v',
          token: 'V' + TOKEN.slice(1),
          modo: 'INGRESO',
          hora: '2026-03-02T12:00:00.000Z',
          fecha: '2026-03-02',
        },
        { id: 'op-h', token: TOKEN, modo: 'INGRESO', hora: new Date().toISOString(), fecha: HOY },
      ]),
    )
    localStorage.setItem(
      'escaner.cola.otra-cuenta',
      JSON.stringify([
        { id: 'op-o', token: TOKEN, modo: 'SALIDA', hora: new Date().toISOString(), fecha: HOY },
      ]),
    )
    renderizarAutenticado(<EscanerPage />, AUXILIAR)

    const estado = await screen.findByRole('region', { name: 'Lecturas sin conexión' })
    expect(estado).toHaveTextContent('Sin conexión')
    expect(estado).toHaveTextContent('1 lectura pendiente de enviar')
    expect(estado).toHaveTextContent(/1 lectura pendiente de otra cuenta/)
    expect(within(estado).getByRole('button', { name: 'Enviar ahora' })).toBeInTheDocument()
    // La pendiente se ve como tal, nunca como registrada, y sin mostrar el código del carnet.
    expect(screen.getByText('Pendiente de enviar')).toBeInTheDocument()
    // En azul y con su propio título: no se confunde con una tardanza ni con un rechazo.
    const pendiente = screen.getByText('Guardado sin conexión').closest('article')!
    expect(pendiente).toHaveAttribute('data-estado', 'pendiente')
    expect(pendiente.className).toContain('border-primario')
    expect(pendiente.className).not.toMatch(/border-(aviso|peligro|exito)/)
    expect(screen.queryByText(TOKEN)).toBeNull()

    const vencidas = screen.getByRole('region', { name: 'Lecturas vencidas' })
    expect(vencidas).toHaveTextContent(/Registro manual/)
    await userEvent.click(within(vencidas).getByRole('button', { name: 'Descartar' }))
    expect(screen.queryByRole('region', { name: 'Lecturas vencidas' })).toBeNull()
  })

  test('al abrir con red envía la cola; el resultado se marca «registrado sin conexión»', async () => {
    localStorage.setItem(
      'escaner.cola.admin-1',
      JSON.stringify([
        { id: 'op-h', token: TOKEN, modo: 'INGRESO', hora: new Date().toISOString(), fecha: HOY },
      ]),
    )
    const ingreso = vi.spyOn(servicioAsistencia, 'ingresoQr').mockResolvedValue({
      resultado: 'CONFIRMADO',
      fecha: HOY,
      estudiante: { id: 'e1', codigo: 'EST-000001', apellidos: 'Aguilar', nombres: 'Ana' },
      hecho: {
        id: 'h1',
        tipo: 'INGRESO',
        origen: 'QR',
        fecha: HOY,
        hora_observada: '07:20:00',
        registrada_en: new Date().toISOString(),
        clasificacion: 'PUNTUAL',
        motivo_codigo: null,
        nota: null,
        motivo: null,
        aula_id: 'aula-1',
        aula: '1.º A',
        diferido: true,
        hora_dispositivo: new Date().toISOString(),
      },
      estado: { resultado_base: 'PUNTUAL', origen: 'QR', clasificacion_final: 'PUNTUAL' },
    } as never)
    renderizarAutenticado(<EscanerPage />, AUXILIAR)

    expect(await screen.findByText(/Aguilar, Ana/)).toBeInTheDocument()
    expect(ingreso).toHaveBeenCalledWith('op-h', TOKEN, expect.any(String))
    expect(screen.getByText(/Registrado sin conexión/)).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Lecturas sin conexión' })).toBeNull()
  })

  test('una rechazada por la hora del equipo no ofrece «Reintentar»: lleva a Registro manual', async () => {
    const hora = new Date().toISOString()
    localStorage.setItem(
      'escaner.rechazadas.admin-1',
      JSON.stringify([
        {
          id: 'op-r',
          token: TOKEN,
          modo: 'INGRESO',
          hora,
          fecha: HOY,
          mensaje: 'La hora del equipo no es creíble para esta lectura.',
          codigo: 'hora_no_creible',
        },
        // Guardada antes de anotar el código: sigue con «Reintentar».
        { id: 'op-b', token: TOKEN, modo: 'SALIDA', hora, fecha: HOY, mensaje: 'Bloqueado.' },
      ]),
    )
    renderizarAutenticado(<EscanerPage />, AUXILIAR)

    const lista = await screen.findByRole('region', { name: 'Lecturas rechazadas' })
    expect(lista).toHaveTextContent('2 lecturas no se registraron')
    const [porHora, bloqueada] = within(lista).getAllByRole('listitem')
    expect(porHora).toHaveTextContent(MENSAJE_HORA_EQUIPO)
    expect(within(porHora!).queryByRole('button', { name: 'Reintentar' })).toBeNull()
    expect(within(porHora!).getByRole('button', { name: 'Descartar' })).toBeInTheDocument()
    expect(within(porHora!).getByRole('link', { name: 'Abrir Registro manual' })).toHaveAttribute(
      'href',
      '/asistencia/manual',
    )
    expect(within(bloqueada!).getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()

    await userEvent.click(within(porHora!).getByRole('button', { name: 'Descartar' }))
    expect(screen.getByRole('region', { name: 'Lecturas rechazadas' })).toHaveTextContent(
      '1 lectura no se registró',
    )
  })
})
