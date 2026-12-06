import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, test } from 'vitest'

import { Campo } from './Campo'

function ConFecha() {
  const [fecha, setFecha] = useState('2026-12-05')
  return (
    <Campo etiqueta="Fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
  )
}

describe('Campo de fecha', () => {
  test('muestra debajo la fecha en palabras y la actualiza al cambiarla', () => {
    render(<ConFecha />)
    const campo = screen.getByLabelText('Fecha')
    expect(screen.getByText('Sábado, 5 de diciembre de 2026')).toBeVisible()
    // Quien usa un lector de pantalla la oye también.
    expect(campo).toHaveAccessibleDescription(/Sábado, 5 de diciembre de 2026/)
    fireEvent.change(campo, { target: { value: '2026-12-07' } })
    expect(screen.getByText('Lunes, 7 de diciembre de 2026')).toBeVisible()
  })

  test('un campo de texto no muestra nada de más', () => {
    render(<Campo etiqueta="Nombre" value="Ana" onChange={() => undefined} />)
    expect(screen.queryByText(/de 2026/)).toBeNull()
  })
})
