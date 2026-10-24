import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { servicioPersonal } from '../../services/personal'
import { servicioReportes } from '../../services/reportes'
import type { CuentaActual, Personal } from '../../types/acceso'
import type { FilaAuditoria } from '../../types/reportes'
import { ADMIN, renderizarAutenticado } from '../organizacion/pruebas'
import { AuditoriaPage } from './AuditoriaPage'

const AUXILIAR: CuentaActual = { ...ADMIN, id: 'aux-1', nombres: 'Luis', roles: ['AUXILIAR'] }

const REGULARIZACION: FilaAuditoria = {
  id: 1,
  ocurrido_en: '2026-10-20T15:00:00Z',
  tipo_actor: 'USUARIO',
  actor_id: 'aux-1',
  actor: 'Luis Benites',
  accion: 'asistencia.regularizar',
  entidad: 'regularizacion',
  entidad_id: 'r-1',
  objeto: 'Aguilar, Ana (1.º A)',
  motivo: 'Trajo constancia',
  antes: { id: 'r-1', clasificacion_final: 'FALTA' },
  despues: { id: 'r-1', clasificacion_final: 'JUSTIFICADA' },
  request_id: 'abc-123',
}
const CIERRE_AUTOMATICO: FilaAuditoria = {
  ...REGULARIZACION,
  id: 2,
  tipo_actor: 'SISTEMA',
  actor_id: null,
  actor: 'pg_cron:cierre_automatico',
  accion: 'cierre_diario.automatico',
  entidad: 'cierre_diario',
  objeto: null,
  motivo: null,
  antes: null,
  despues: null,
  request_id: null,
}
const DESCONOCIDA: FilaAuditoria = { ...CIERRE_AUTOMATICO, id: 3, accion: 'modulo.algo_nuevo' }

function persona(id: string, nombres: string, apellidos: string): Personal {
  return {
    id,
    nombres,
    apellidos,
    correo: null,
    roles: ['AUXILIAR'],
    estado: 'ACTIVA',
    activacion_pendiente: false,
    ultimo_ingreso: null,
    creada_en: '2026-03-01T00:00:00Z',
  }
}

let auditoria: ReturnType<typeof vi.spyOn<typeof servicioReportes, 'auditoria'>>
let listarPersonal: ReturnType<typeof vi.spyOn<typeof servicioPersonal, 'listar'>>

beforeEach(() => {
  auditoria = vi.spyOn(servicioReportes, 'auditoria').mockResolvedValue({
    total: 3,
    limite: 25,
    desplazamiento: 0,
    filas: [REGULARIZACION, CIERRE_AUTOMATICO, DESCONOCIDA],
  })
  listarPersonal = vi.spyOn(servicioPersonal, 'listar').mockResolvedValue({
    total: 2,
    limite: 100,
    desplazamiento: 0,
    por_rol: { ADMIN: 0, AUXILIAR: 2, DOCENTE: 0 },
    filas: [persona('aux-2', 'Rosa', 'Zapata'), persona('aux-1', 'Luis', 'Benites')],
  })
})
afterEach(() => vi.restoreAllMocks())

describe('AuditoriaPage (N-176)', () => {
  test('quién en negrita, qué hizo en una frase y sobre qué', async () => {
    renderizarAutenticado(<AuditoriaPage />)
    const fila = await screen.findByRole('listitem', { name: /Luis Benites regularizó/ })
    expect(within(fila).getByText('Luis Benites').tagName).toBe('STRONG')
    expect(fila).toHaveTextContent('Luis Benites regularizó la asistencia de Aguilar, Ana (1.º A)')
    expect(within(fila).getByText('Asistencia')).toBeInTheDocument()
    expect(within(fila).getByText('Motivo:')).toBeInTheDocument()
    expect(within(fila).getByText('Trajo constancia')).toBeInTheDocument()
  })

  test('«antes → después» como lista de cambios y los datos técnicos plegados', async () => {
    renderizarAutenticado(<AuditoriaPage />)
    const fila = await screen.findByRole('listitem', { name: /Luis Benites regularizó/ })
    const cambio = within(fila).getByRole('listitem', { name: 'Clasificación' })
    expect(cambio).toHaveTextContent('Clasificación: Falta → Falta justificada')
    // El código de seguimiento y el JSON solo aparecen al abrir «Datos técnicos».
    expect(within(fila).getByText('abc-123')).not.toBeVisible()
    await userEvent.click(within(fila).getByText('Datos técnicos'))
    expect(within(fila).getByText('abc-123')).toBeVisible()
    expect(within(fila).getByText('asistencia.regularizar')).toBeVisible()
  })

  test('un proceso automático y una acción sin traducir se entienden igual', async () => {
    renderizarAutenticado(<AuditoriaPage />)
    expect(
      await screen.findByRole('listitem', {
        name: /Proceso automático cerró el ingreso del día automáticamente/,
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('listitem', { name: /Proceso automático realizó una acción \(«modulo\.algo_nuevo»\)/ }),
    ).toBeInTheDocument()
  })

  test('el administrador filtra por tema, persona y procesos automáticos', async () => {
    renderizarAutenticado(<AuditoriaPage />)
    await screen.findByRole('listitem', { name: /Luis Benites regularizó/ })
    await userEvent.selectOptions(screen.getByLabelText('Tema'), 'Personal y sesiones')
    expect(auditoria.mock.lastCall![0]).toMatchObject({
      temas: ['personal', 'sesion', 'asignacion_docente'],
      desplazamiento: 0,
    })

    const selectorPersona = screen.getByLabelText('Persona')
    // Ordenadas por apellido, después de «Todas» y «Procesos automáticos».
    expect(within(selectorPersona).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Todas las personas',
      'Procesos automáticos',
      'Benites, Luis',
      'Zapata, Rosa',
    ])
    await userEvent.selectOptions(selectorPersona, 'Zapata, Rosa')
    expect(auditoria.mock.lastCall![0]).toMatchObject({ actor_id: 'aux-2', sistema: false })
    await userEvent.selectOptions(selectorPersona, 'Procesos automáticos')
    expect(auditoria.mock.lastCall![0]).toMatchObject({ actor_id: undefined, sistema: true })
  })

  test('el auxiliar ve solo su actividad: sin filtro por persona ni lista del personal', async () => {
    renderizarAutenticado(<AuditoriaPage />, AUXILIAR)
    await screen.findByRole('listitem', { name: /Luis Benites regularizó/ })
    expect(screen.queryByLabelText('Persona')).toBeNull()
    expect(screen.getByText(/Ves solo lo que tú registraste/)).toBeInTheDocument()
    expect(listarPersonal).not.toHaveBeenCalled()
  })
})
