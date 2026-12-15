import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { servicioAlertas } from '../../services/alertas'
import { servicioOrganizacion } from '../../services/organizacion'
import {
  ADMIN,
  ANIO_2026,
  AULA_1A,
  asignacion,
  renderizarAutenticado,
} from '../organizacion/pruebas'
import { AlertasPage } from './AlertasPage'
import { ALERTA, ESTADO } from './pruebas'

const BANDEJA = { total: 1, abiertas: 7, limite: 20, desplazamiento: 0, filas: [ALERTA] }

describe('AlertasPage', () => {
  beforeEach(() => {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
    vi.spyOn(servicioAlertas, 'listar').mockResolvedValue(BANDEJA)
    vi.spyOn(servicioAlertas, 'estado').mockResolvedValue(ESTADO)
  })
  afterEach(() => vi.restoreAllMocks())

  test('el auxiliar ve las abiertas con su explicación y marca una revisada con nota opcional', async () => {
    const revisar = vi
      .spyOn(servicioAlertas, 'revisar')
      .mockResolvedValue({ ...ALERTA, estado: 'REVISADA', nota: 'Hablé con la familia' })
    renderizarAutenticado(<AlertasPage />, { ...ADMIN, roles: ['AUXILIAR'] })

    expect(await screen.findByText(/Faltó 4 de sus últimos 10 días evaluables/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Aguilar, Ana' })).toHaveAttribute(
      'href',
      '/estudiantes/e-1',
    )
    expect(screen.getByText('7 abiertas')).toBeInTheDocument()
    const fila = screen.getByText(/Faltó 4 de sus últimos 10 días/).closest('li')!
    expect(within(fila).getByText('Más faltas de lo habitual')).toBeInTheDocument()
    expect(within(fila).getByText('Alta')).toBeInTheDocument()
    expect(vi.mocked(servicioAlertas.listar).mock.calls[0]![0]).toEqual({
      estado: 'ABIERTA',
      tipo: undefined,
      nivel: undefined,
      aula_id: undefined,
      estudiante_id: undefined,
      limite: 20,
      desplazamiento: 0,
    })
    // Última evaluación, con sus cifras.
    const calculo = screen.getByRole('region', { name: 'Estado del cálculo' })
    expect(within(calculo).getByText('612')).toBeInTheDocument()
    expect(within(calculo).getByText('Estudiantes evaluados')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Marcar revisada' }))
    const dialogo = screen.getByRole('dialog', { name: 'Marcar la alerta como revisada' })
    await userEvent.type(within(dialogo).getByLabelText('Nota (opcional)'), 'Hablé con la familia')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Marcar revisada' }))
    expect(revisar).toHaveBeenCalledWith(expect.any(String), 'al-1', 'Hablé con la familia')
    expect(await screen.findByText('Alerta marcada como revisada.')).toBeInTheDocument()
    expect(servicioAlertas.listar).toHaveBeenCalledTimes(2)
  })

  test('descartar exige un motivo y lo reenvía', async () => {
    const descartar = vi
      .spyOn(servicioAlertas, 'descartar')
      .mockResolvedValue({ ...ALERTA, estado: 'DESCARTADA', motivo: 'Ya está justificado' })
    renderizarAutenticado(<AlertasPage />, { ...ADMIN, roles: ['AUXILIAR'] })

    await userEvent.click(await screen.findByRole('button', { name: 'Descartar' }))
    const dialogo = screen.getByRole('dialog', { name: 'Descartar la alerta' })
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Descartar' }))
    expect(within(dialogo).getByText(/Indica el motivo/)).toBeInTheDocument()
    expect(descartar).not.toHaveBeenCalled()
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Ya está justificado')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Descartar' }))
    expect(descartar).toHaveBeenCalledWith(expect.any(String), 'al-1', 'Ya está justificado')
    expect(await screen.findByText('Alerta descartada.')).toBeInTheDocument()
  })

  test('los filtros se reenvían y el tutor solo lee', async () => {
    renderizarAutenticado(<AlertasPage />, { ...ADMIN, roles: ['DOCENTE'] })
    await screen.findByText(/Faltó 4 de sus últimos 10 días/)
    expect(screen.queryByRole('button', { name: 'Marcar revisada' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Descartar' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Recalcular ahora' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Desactivar las alertas' })).toBeNull()

    const aviso30 = /hace más de 30 días ya no salen aquí/
    expect(screen.queryByText(aviso30)).toBeNull()
    await userEvent.selectOptions(screen.getByLabelText('Estado'), 'TODAS')
    // Revisión del 12-12-2026: la bandeja oculta las revisadas o descartadas viejas y lo dice.
    expect(screen.getByText(aviso30)).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Tipo'), 'RACHA_FALTAS')
    await userEvent.selectOptions(screen.getByLabelText('Nivel'), 'ALTA')
    await userEvent.click(
      await within(screen.getByRole('group', { name: 'Aula' })).findByRole('button', {
        name: '1.º A',
      }),
    )
    const ultima = vi.mocked(servicioAlertas.listar).mock.calls.at(-1)![0]
    expect(ultima).toEqual({
      estado: 'TODAS',
      tipo: 'RACHA_FALTAS',
      nivel: 'ALTA',
      aula_id: 'aula-1a',
      estudiante_id: undefined,
      limite: 20,
      desplazamiento: 0,
    })
  })

  test('«Recalcular ahora» ejecuta el cálculo y resume el resultado', async () => {
    const recalcular = vi.spyOn(servicioAlertas, 'recalcular').mockResolvedValue({
      ejecucion_id: 'ej-2',
      estado: 'HECHA',
      fecha: '2026-10-29',
      activa: true,
      estudiantes: 612,
      aulas: 20,
      nuevas: 2,
      actualizadas: 6,
      caducadas: 1,
      altas: 1,
      duracion_ms: 910,
      error: null,
    })
    renderizarAutenticado(<AlertasPage />, { ...ADMIN, roles: ['AUXILIAR'] })
    await userEvent.click(await screen.findByRole('button', { name: 'Recalcular ahora' }))
    expect(recalcular).toHaveBeenCalledWith(expect.any(String))
    expect(
      await screen.findByText('Cálculo hecho: 2 alertas nuevas, 6 actualizadas y 1 caducada.'),
    ).toBeInTheDocument()
    expect(servicioAlertas.listar).toHaveBeenCalledTimes(2)
  })

  test('un cálculo que falla se muestra como error, no como hecho', async () => {
    vi.spyOn(servicioAlertas, 'recalcular').mockResolvedValue({
      ejecucion_id: 'ej-3',
      estado: 'FALLO',
      fecha: '2026-10-29',
      estudiantes: 0,
      aulas: 0,
      nuevas: 0,
      actualizadas: 0,
      caducadas: 0,
      altas: 0,
      error: 'El cálculo se cortó porque superó el tiempo permitido.',
    })
    renderizarAutenticado(<AlertasPage />, { ...ADMIN, roles: ['AUXILIAR'] })
    await userEvent.click(await screen.findByRole('button', { name: 'Recalcular ahora' }))
    const aviso = await screen.findByText(
      'El cálculo no terminó y las alertas quedan como estaban: El cálculo se cortó porque superó el tiempo permitido.',
    )
    expect(aviso.closest('[role="alert"]')).not.toBeNull()
    expect(screen.queryByText(/Cálculo hecho/)).toBeNull()
    // La bandeja no se recarga (nada cambió); el estado del último cálculo sí.
    expect(servicioAlertas.listar).toHaveBeenCalledTimes(1)
    expect(servicioAlertas.estado).toHaveBeenCalledTimes(2)
  })

  test('solo el administrador apaga las alertas, con motivo', async () => {
    const configurar = vi.spyOn(servicioAlertas, 'configurar').mockResolvedValue({
      activa: false,
      actualizada_en: '2026-10-29T15:00:00Z',
      actualizada_por: 'María Gómez',
    })
    renderizarAutenticado(<AlertasPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Desactivar las alertas' }))
    const dialogo = screen.getByRole('dialog', { name: 'Desactivar las alertas' })
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Pedido de la dirección')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Desactivar' }))
    expect(configurar).toHaveBeenCalledWith(expect.any(String), false, 'Pedido de la dirección')
    expect(await screen.findByText('Las alertas quedaron desactivadas.')).toBeInTheDocument()
  })

  test('la lista filtrada por estudiante desde la ficha y el estado vacío', async () => {
    vi.mocked(servicioAlertas.listar).mockResolvedValue({ ...BANDEJA, total: 0, filas: [] })
    renderizarAutenticado(
      <AlertasPage />,
      { ...ADMIN, roles: ['AUXILIAR'] },
      '/asistencia/alertas?estudiante=e-1&estado=TODAS',
    )
    expect(await screen.findByText('No hay alertas con esos filtros.')).toBeInTheDocument()
    expect(vi.mocked(servicioAlertas.listar).mock.calls[0]![0]).toEqual(
      expect.objectContaining({ estudiante_id: 'e-1', estado: 'TODAS' }),
    )
  })

  test('el asistente abre la bandeja filtrada por tipo; un tipo desconocido no filtra', async () => {
    renderizarAutenticado(
      <AlertasPage />,
      { ...ADMIN, roles: ['AUXILIAR'] },
      '/asistencia/alertas?tipo=RACHA_FALTAS',
    )
    await screen.findByText(/Faltó 4 de sus últimos 10 días/)
    expect(vi.mocked(servicioAlertas.listar).mock.calls[0]![0]).toEqual(
      expect.objectContaining({ tipo: 'RACHA_FALTAS' }),
    )
    vi.mocked(servicioAlertas.listar).mockClear()
    renderizarAutenticado(
      <AlertasPage />,
      { ...ADMIN, roles: ['AUXILIAR'] },
      '/asistencia/alertas?tipo=INVENTADO',
    )
    await vi.waitFor(() => expect(servicioAlertas.listar).toHaveBeenCalled())
    expect(vi.mocked(servicioAlertas.listar).mock.calls[0]![0]).toEqual(
      expect.objectContaining({ tipo: undefined }),
    )
  })

  test('la tutora solo elige entre sus aulas de tutoría (05-12-2026)', async () => {
    vi.mocked(servicioOrganizacion.listarAulas).mockResolvedValue([
      AULA_1A,
      { ...AULA_1A, id: 'aula-2b', nombre: '2.º B', grado: 2, seccion: 'B' },
    ])
    const tutoria = asignacion('1.º A', 'TUTORIA')
    const curso = asignacion('2.º B', 'CURSO')
    vi.spyOn(servicioOrganizacion, 'misAsignacionesDocentes').mockResolvedValue([
      { ...tutoria, aula: { ...tutoria.aula, id: AULA_1A.id } },
      { ...curso, aula: { ...curso.aula, id: 'aula-2b' } },
    ])
    renderizarAutenticado(<AlertasPage />, { ...ADMIN, roles: ['DOCENTE'] })
    expect(
      await within(screen.getByRole('group', { name: 'Aula' })).findByRole('button', {
        name: '1.º A · tu tutoría',
      }),
    ).toBeInTheDocument()
    await vi.waitFor(() =>
      expect(
        within(screen.getByRole('group', { name: 'Aula' })).queryByRole('button', {
          name: /2\.º B/,
        }),
      ).toBeNull(),
    )
  })
})
