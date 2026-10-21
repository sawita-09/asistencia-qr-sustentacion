import { useId, type TextareaHTMLAttributes } from 'react'

type Props = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  etiqueta: string
  error?: string | null
  ayuda?: string
}

export function AreaTexto({ etiqueta, error, ayuda, id, className = '', ...resto }: Props) {
  const generado = useId()
  const idCampo = id ?? generado
  const idAyuda = ayuda ? `${idCampo}-ayuda` : undefined
  const idError = error ? `${idCampo}-error` : undefined

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={idCampo} className="text-sm font-medium text-texto">
        {etiqueta}
      </label>
      <textarea
        id={idCampo}
        rows={3}
        {...resto}
        aria-invalid={error ? true : undefined}
        aria-describedby={[idAyuda, idError].filter(Boolean).join(' ') || undefined}
        className={`w-full rounded-lg border bg-campo px-3 py-2 text-sm text-texto focus:bg-superficie ${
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
