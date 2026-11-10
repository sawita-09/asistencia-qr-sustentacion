import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, test, vi } from 'vitest'

import { Campo } from './Campo'
import { EntradaFecha } from './EntradaFecha'
import { fechaCompleta, fechaEnRango, mensajeFueraDeRango } from './fechaTecleada'

function Fecha(props: {
  inicial?: string
  alCambiar: (valor: string) => void
  min?: string
  max?: string
  required?: boolean
}) {
  const [valor, setValor] = useState(props.inicial ?? '2026-11-10')
  return (
    <>
      <Campo
        etiqueta="Fecha"
        type="date"
        value={valor}
        min={props.min}
        max={props.max}
        required={props.required}
        onChange={(e) => {
          setValor(e.target.value)
          props.alCambiar(e.target.value)
        }}
      />
      <button type="button" onClick={() => setValor('2026-03-02')}>
        Otra fecha
      </button>
    </>
  )
}

const campo = () => screen.getByLabelText('Fecha') as HTMLInputElement
const escribir = (valor: string) => fireEvent.change(campo(), { target: { value: valor } })

describe('fechas tecleadas (W20)', () => {
  test('una fecha está completa cuando el año tiene cuatro cifras razonables', () => {
    expect(fechaCompleta('2026-11-10')).toBe(true)
    expect(fechaCompleta('0002-11-10')).toBe(false)
    expect(fechaCompleta('0202-11-10')).toBe(false)
    expect(fechaCompleta('20261-11-10')).toBe(false)
    expect(fechaCompleta('')).toBe(false)
  })

  test('el rango usa min y max solo si son fechas', () => {
    expect(fechaEnRango('2026-11-10', undefined, '2026-11-10')).toBe(true)
    expect(fechaEnRango('2026-11-11', undefined, '2026-11-10')).toBe(false)
    expect(fechaEnRango('2026-02-28', '2026-03-01', undefined)).toBe(false)
    expect(fechaEnRango('2026-11-10', 5, 'x')).toBe(true)
    expect(mensajeFueraDeRango('2026-03-01', '2026-12-18')).toBe(
      'Elige una fecha entre el 01/03/2026 y el 18/12/2026.',
    )
    expect(mensajeFueraDeRango(undefined, '2026-11-10')).toBe(
      'Elige una fecha hasta el 10/11/2026.',
    )
  })

  test('los años a medio teclear no llegan a la pantalla; la fecha completa llega una vez', () => {
    const alCambiar = vi.fn()
    render(<Fecha alCambiar={alCambiar} />)

    for (const intermedio of ['0002-11-12', '0020-11-12', '0202-11-12']) {
      escribir(intermedio)
      expect(campo().value).toBe(intermedio)
    }
    expect(alCambiar).not.toHaveBeenCalled()

    escribir('2026-11-12')
    expect(alCambiar).toHaveBeenCalledTimes(1)
    expect(alCambiar).toHaveBeenCalledWith('2026-11-12')
  })

  test('al salir con el año a medias vuelve la última fecha buena', () => {
    const alCambiar = vi.fn()
    render(<Fecha alCambiar={alCambiar} />)

    escribir('0020-11-12')
    fireEvent.blur(campo())

    expect(campo().value).toBe('2026-11-10')
    expect(alCambiar).not.toHaveBeenCalled()
  })

  test('una fecha fuera del rango no se entrega y se explica', () => {
    const alCambiar = vi.fn()
    render(<Fecha alCambiar={alCambiar} max="2026-11-10" />)

    escribir('2026-11-30')

    expect(alCambiar).not.toHaveBeenCalled()
    expect(screen.getByText('Elige una fecha hasta el 10/11/2026.')).toBeInTheDocument()
    expect(campo()).toHaveAttribute('aria-invalid', 'true')

    escribir('2026-11-03')
    expect(alCambiar).toHaveBeenCalledWith('2026-11-03')
    expect(screen.queryByText('Elige una fecha hasta el 10/11/2026.')).not.toBeInTheDocument()
  })

  test('vaciar un filtro opcional se entrega; vaciar una fecha obligatoria, no', () => {
    const opcional = vi.fn()
    const { unmount } = render(<Fecha alCambiar={opcional} />)
    escribir('')
    expect(opcional).toHaveBeenCalledWith('')
    unmount()

    const obligatoria = vi.fn()
    render(<Fecha alCambiar={obligatoria} required />)
    escribir('')
    expect(obligatoria).not.toHaveBeenCalled()
    fireEvent.blur(campo())
    expect(campo().value).toBe('2026-11-10')
  })

  test('si la pantalla cambia la fecha por su cuenta, el borrador se descarta', () => {
    render(<Fecha alCambiar={vi.fn()} />)
    escribir('0020-11-12')

    fireEvent.click(screen.getByRole('button', { name: 'Otra fecha' }))

    expect(campo().value).toBe('2026-03-02')
  })

  test('los campos que no son de fecha no cambian', () => {
    const alCambiar = vi.fn()
    render(<Campo etiqueta="Nombre" value="" onChange={(e) => alCambiar(e.target.value)} />)
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: '0002-11-12' } })
    expect(alCambiar).toHaveBeenCalledWith('0002-11-12')
  })

  test('la entrada suelta de fecha aplica la misma regla', () => {
    const alCambiar = vi.fn()
    render(
      <EntradaFecha
        aria-label="Fecha"
        value="2026-11-10"
        onChange={(e) => alCambiar(e.target.value)}
      />,
    )
    escribir('0202-11-12')
    expect(alCambiar).not.toHaveBeenCalled()
    escribir('2026-11-12')
    expect(alCambiar).toHaveBeenCalledWith('2026-11-12')
  })
})
