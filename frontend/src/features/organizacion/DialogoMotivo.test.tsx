import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'

import { DialogoMotivo } from './DialogoMotivo'

function montar(etiquetaMotivo?: string) {
  const ejecutar = vi.fn()
  render(
    <DialogoMotivo
      abierto
      titulo="Cerrar incidencia"
      textoBoton="Guardar"
      etiquetaMotivo={etiquetaMotivo}
      ejecutar={ejecutar}
      alCerrar={() => {}}
      alCompletar={() => {}}
    />,
  )
  return ejecutar
}

describe('Texto obligatorio del diálogo (12-12-2026)', () => {
  test('con «Resultado» no dice «la resultado»', async () => {
    const ejecutar = montar('Resultado')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(
      screen.getByText('Completa el campo «Resultado» (al menos 3 caracteres).'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/la resultado/i)).toBeNull()
    expect(ejecutar).not.toHaveBeenCalled()
  })

  test('el motivo conserva su texto de siempre', async () => {
    montar()
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(screen.getByText('Indica el motivo (al menos 3 caracteres).')).toBeInTheDocument()
  })
})
