import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'

import { SinResultados } from './SinResultados'

describe('Lista vacía (06-12-2026)', () => {
  test('con filtros ofrece quitarlos ahí mismo', async () => {
    const alQuitar = vi.fn()
    render(<SinResultados alQuitar={alQuitar}>Nadie coincide.</SinResultados>)
    expect(screen.getByText('Nadie coincide.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Quitar filtros' }))
    expect(alQuitar).toHaveBeenCalledOnce()
  })

  test('sin filtros, solo el texto', () => {
    render(<SinResultados>No hay nada todavía.</SinResultados>)
    expect(screen.queryByRole('button')).toBeNull()
  })
})
