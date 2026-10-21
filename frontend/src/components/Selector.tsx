import { useId, type SelectHTMLAttributes } from 'react'

type Props = SelectHTMLAttributes<HTMLSelectElement> & {
  etiqueta: string
  error?: string | null
  ayuda?: string
}

/** Lista desplegable con etiqueta, ayuda y error accesibles. */
export function Selector({
  etiqueta,
  error,
  ayuda,
  id,
  className = '',
  children,
  ...resto
}: Props) {
  const generado = useId()
  const idCampo = id ?? generado
  const idAyuda = ayuda ? `${idCampo}-ayuda` : undefined
  const idError = error ? `${idCampo}-error` : undefined

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={idCampo} className="text-sm font-medium text-texto">
        {etiqueta}
      </label>
      <select
        id={idCampo}
        {...resto}
        aria-invalid={error ? true : undefined}
        aria-describedby={[idAyuda, idError].filter(Boolean).join(' ') || undefined}
        className={`min-h-11 w-full rounded-lg border bg-campo px-3 text-sm text-texto focus:bg-superficie ${
          error ? 'border-peligro' : 'border-borde'
        }`}
      >
        {children}
      </select>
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
