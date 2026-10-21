import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'

type Tipo = 'error' | 'exito' | 'info' | 'aviso'

const ESTILOS: Record<Tipo, { clase: string; Icono: typeof Info }> = {
  error: { clase: 'bg-peligro-suave text-peligro', Icono: CircleAlert },
  exito: { clase: 'bg-exito-suave text-exito', Icono: CircleCheck },
  info: { clase: 'bg-info-suave text-info', Icono: Info },
  aviso: { clase: 'bg-aviso-suave text-aviso', Icono: TriangleAlert },
}

/** Mensaje de estado. Los errores se anuncian a los lectores de pantalla. */
export function Aviso({ tipo, children }: { tipo: Tipo; children: ReactNode }) {
  const { clase, Icono } = ESTILOS[tipo]
  return (
    <div
      role={tipo === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-2 rounded-md px-3 py-2 text-sm ${clase}`}
    >
      <Icono className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div>{children}</div>
    </div>
  )
}
