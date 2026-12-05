import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

type Props = {
  titulo: string
  /** `null` mientras carga; un texto como «—» si no hay dato. */
  valor: ReactNode | null
  detalle?: ReactNode
  Icono: LucideIcon
  /** Si se indica, toda la tarjeta lleva a esa sección. */
  ruta?: string
  /** Fondo azul institucional (la cifra principal de la pantalla). */
  destacada?: boolean
}

/** Cifra real del sistema en una tarjeta (nunca datos de ejemplo). */
export function TarjetaDato({ titulo, valor, detalle, Icono, ruta, destacada = false }: Props) {
  const colores = destacada
    ? 'border-primario bg-primario text-sobre-primario'
    : 'border-borde bg-superficie text-texto'
  const suave = destacada ? 'text-sobre-primario/90' : 'text-texto-suave'
  const contenido = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className={`text-sm font-medium ${suave}`}>{titulo}</p>
        <span
          aria-hidden="true"
          className={`inline-flex size-9 shrink-0 items-center justify-center rounded-lg ${
            destacada ? 'bg-sobre-primario/15' : 'bg-primario-suave text-primario'
          }`}
        >
          <Icono className="size-5" />
        </span>
      </div>
      <p className="mt-1 text-3xl font-semibold tracking-tight" aria-busy={valor === null}>
        {valor === null ? (
          <span className={`inline-block h-8 w-16 animate-pulse rounded bg-current opacity-15`}>
            <span className="sr-only">Cargando…</span>
          </span>
        ) : (
          valor
        )}
      </p>
      {detalle ? <p className={`mt-1 text-sm ${suave}`}>{detalle}</p> : null}
    </>
  )
  const base = `flex flex-col rounded-xl border p-4 ${colores}`

  return ruta ? (
    <Link
      to={ruta}
      className={`${base} transition-shadow hover:shadow-md motion-reduce:transition-none`}
    >
      {contenido}
    </Link>
  ) : (
    <div className={base}>{contenido}</div>
  )
}
