import type { InputHTMLAttributes } from 'react'

import { useFechaTecleada } from './fechaTecleada'

/**
 * `<input type="date">` suelto (sin la etiqueta de `Campo`) que solo entrega fechas completas
 * cuando se escriben con el teclado (W20). El aviso de fuera de rango va en `title`.
 */
export function EntradaFecha(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const fecha = useFechaTecleada(true, props)
  return (
    <input
      {...props}
      type="date"
      {...fecha.props}
      aria-invalid={fecha.error ? true : props['aria-invalid']}
      title={fecha.error ?? props.title}
    />
  )
}
