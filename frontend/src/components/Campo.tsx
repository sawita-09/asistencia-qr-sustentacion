import { Eye, EyeOff, type LucideIcon } from 'lucide-react'
import { useId, useState, type InputHTMLAttributes } from 'react'

import { fechaEnPalabras } from '../lib/fechaEnPalabras'
import { useFechaTecleada } from './fechaTecleada'

type Props = InputHTMLAttributes<HTMLInputElement> & {
  etiqueta: string
  error?: string | null
  ayuda?: string
  /** Icono decorativo a la izquierda del campo. */
  icono?: LucideIcon
}

/**
 * Campo de texto con etiqueta, ayuda y error accesibles. Si es de tipo
 * contraseña, incluye un botón para mostrarla u ocultarla. Si es de tipo fecha,
 * solo entrega fechas completas y dentro de `min` y `max` (W20, `fechaTecleada.ts`).
 */
export function Campo({
  etiqueta,
  error: errorDelDueno,
  ayuda,
  icono: Icono,
  id,
  type = 'text',
  className = '',
  ...resto
}: Props) {
  const generado = useId()
  const idCampo = id ?? generado
  const fecha = useFechaTecleada(type === 'date', resto)
  const error = errorDelDueno || fecha.error
  const idAyuda = ayuda ? `${idCampo}-ayuda` : undefined
  const idError = error ? `${idCampo}-error` : undefined
  // Debajo de cada fecha, el día escrito en palabras («Sábado, 5 de diciembre de 2026»).
  const enPalabras = type === 'date' ? fechaEnPalabras(fecha.props.value ?? resto.value) : null
  const idPalabras = enPalabras ? `${idCampo}-palabras` : undefined
  const esContrasena = type === 'password'
  const [visible, setVisible] = useState(false)

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={idCampo} className="text-sm font-medium text-texto">
        {etiqueta}
      </label>
      <div className="relative">
        {Icono ? (
          <Icono
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-texto-suave"
            aria-hidden="true"
          />
        ) : null}
        <input
          id={idCampo}
          type={esContrasena && visible ? 'text' : type}
          {...resto}
          {...fecha.props}
          aria-invalid={error ? true : undefined}
          aria-describedby={[idPalabras, idAyuda, idError].filter(Boolean).join(' ') || undefined}
          className={`min-h-11 w-full rounded-lg border bg-campo text-sm text-texto placeholder:text-texto-suave/70 focus:bg-superficie ${
            Icono ? 'pl-10' : 'pl-3'
          } ${esContrasena ? 'pr-11' : 'pr-3'} ${error ? 'border-peligro' : 'border-borde'}`}
        />
        {esContrasena ? (
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
            aria-pressed={visible}
            className="absolute top-1/2 right-1 flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-texto-suave hover:text-texto"
          >
            {visible ? (
              <EyeOff className="size-4" aria-hidden="true" />
            ) : (
              <Eye className="size-4" aria-hidden="true" />
            )}
          </button>
        ) : null}
      </div>
      {enPalabras ? (
        <p id={idPalabras} className="text-sm font-medium text-primario">
          {enPalabras}
        </p>
      ) : null}
      {ayuda ? (
        <p id={idAyuda} className="text-xs text-texto-suave">
          {ayuda}
        </p>
      ) : null}
      {error ? (
        <p id={idError} className="text-xs text-peligro">
          {error}
        </p>
      ) : null}
    </div>
  )
}
