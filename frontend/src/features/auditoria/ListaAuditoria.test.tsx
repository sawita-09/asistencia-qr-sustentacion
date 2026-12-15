import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { FilaAuditoria } from '../../types/reportes'
import { ListaAuditoria } from './ListaAuditoria'

const FILA: FilaAuditoria = {
  id: 1,
  ocurrido_en: '2026-11-20T13:00:00Z',
  tipo_actor: 'USUARIO',
  actor_id: 'cuenta-1',
  actor: 'Auxiliar de prueba',
  accion: 'excepcion.modificar',
  entidad: 'excepcion',
  entidad_id: null,
  objeto: null,
  motivo: null,
  // «inicio» y «desde» se muestran los dos como «Desde».
  antes: { inicio: '2026-11-01', desde: '2026-11-02' },
  despues: { inicio: '2026-11-03', desde: '2026-11-04' },
  request_id: null,
}

describe('Lista de auditoría (12-12-2026)', () => {
  afterEach(() => vi.restoreAllMocks())

  test('dos campos con la misma etiqueta no repiten la clave de React', () => {
    const errores = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<ListaAuditoria filas={[FILA]} />)
    expect(screen.getAllByRole('listitem', { name: 'Desde' })).toHaveLength(2)
    const avisosDeClave = errores.mock.calls.filter((args) =>
      args.some((a) => typeof a === 'string' && a.includes('same key')),
    )
    expect(avisosDeClave).toEqual([])
  })
})
