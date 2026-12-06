import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'

import { BotonesAula } from './BotonesAula'

const AULAS = [
  { id: 'a1b', nombre: '1.º B', grado: 1 },
  { id: 'a1a', nombre: '1.º A', grado: 1 },
  { id: 'a2a', nombre: '2.º A', grado: 2 },
]

describe('Aula con botones (05-12-2026)', () => {
  test('una fila por grado, en orden, con «Todo» el grado; el elegido queda marcado', async () => {
    const alCambiar = vi.fn()
    render(<BotonesAula aulas={AULAS} valor="a:a1a" alCambiar={alCambiar} />)
    const botones = screen.getAllByRole('button').map((b) => b.textContent)
    expect(botones).toEqual([
      'Toda la secundaria',
      'Todo 1.º',
      '1.º A',
      '1.º B',
      'Todo 2.º',
      '2.º A',
    ])
    expect(screen.getByRole('button', { name: '1.º A' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: 'Todo 1.º' }))
    expect(alCambiar).toHaveBeenLastCalledWith('g:1')
    await userEvent.click(screen.getByRole('button', { name: '2.º A' }))
    expect(alCambiar).toHaveBeenLastCalledWith('a:a2a')
    await userEvent.click(screen.getByRole('button', { name: 'Toda la secundaria' }))
    expect(alCambiar).toHaveBeenLastCalledWith('')
  })
})

describe('Aula con botones, sin grados', () => {
  test('conGrados={false}: no hay «Todo N.º»', () => {
    render(<BotonesAula aulas={AULAS} valor="" alCambiar={() => {}} conGrados={false} />)
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Toda la secundaria',
      '1.º A',
      '1.º B',
      '2.º A',
    ])
  })
})
