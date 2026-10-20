import { render, screen } from '@testing-library/react'
import App from './App'

test('muestra el nombre del sistema y de la institución', () => {
  render(<App />)

  expect(screen.getByRole('heading', { name: 'Asistencia QR' })).toBeInTheDocument()
  expect(screen.getByText(/Alfonso Ugarte/)).toBeInTheDocument()
})
