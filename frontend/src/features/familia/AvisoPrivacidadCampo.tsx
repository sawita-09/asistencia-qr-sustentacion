import { Aviso } from '../../components/Aviso'
import type { AvisoPrivacidad } from '../../types/familia'

/** Texto del aviso (N-115) y la casilla para aceptarlo. */
export function AvisoPrivacidadCampo({
  aviso,
  error,
  aceptado,
  cambiar,
}: {
  aviso: AvisoPrivacidad | null
  error: string | null
  aceptado: boolean
  cambiar: (aceptado: boolean) => void
}) {
  if (error) return <Aviso tipo="error">{error}</Aviso>
  if (!aviso) return <p className="text-sm text-texto-suave">Cargando el aviso de privacidad…</p>
  return (
    <div className="flex flex-col gap-2">
      <details className="rounded-lg border border-borde p-3 text-sm">
        <summary className="cursor-pointer font-medium text-primario">
          Leer el aviso de privacidad
        </summary>
        <p className="mt-2 max-h-64 overflow-y-auto whitespace-pre-line text-texto-suave">
          {aviso.texto}
        </p>
      </details>
      <label className="flex items-start gap-2 text-sm text-texto">
        <input
          type="checkbox"
          checked={aceptado}
          onChange={(e) => cambiar(e.target.checked)}
          className="mt-0.5 accent-primario"
        />
        Leí y acepto el aviso de privacidad (Ley N.º 29733).
      </label>
    </div>
  )
}
