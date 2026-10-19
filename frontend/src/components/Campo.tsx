import { useId, type InputHTMLAttributes } from 'react'

type Props = InputHTMLAttributes<HTMLInputElement> & {
  etiqueta: string
  error?: string | null
  ayuda?: string
}

/** Campo de texto con etiqueta, ayuda y error accesibles. */
export function Campo({ etiqueta, error, ayuda, id, className = '', ...resto }: Props) {
  const generado = useId()
  const idCampo = id ?? generado
  const idAyuda = ayuda ? `${idCampo}-ayuda` : undefined
  const idError = error ? `${idCampo}-error` : undefined

  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <label htmlFor={idCampo} className="text-sm font-medium text-texto">
        {etiqueta}
      </label>
      <input
        id={idCampo}
        {...resto}
        aria-invalid={error ? true : undefined}
        aria-describedby={[idAyuda, idError].filter(Boolean).join(' ') || undefined}
        className={`min-h-10 rounded-md border bg-superficie px-3 text-sm text-texto ${
          error ? 'border-peligro' : 'border-borde'
        }`}
      />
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
