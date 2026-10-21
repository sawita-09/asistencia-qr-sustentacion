import type { ReactNode } from 'react'

type Tono = 'neutro' | 'primario' | 'exito' | 'aviso' | 'peligro'

const TONOS: Record<Tono, string> = {
  neutro: 'bg-fondo text-texto-suave',
  primario: 'bg-primario-suave text-primario',
  exito: 'bg-exito-suave text-exito',
  aviso: 'bg-aviso-suave text-aviso',
  peligro: 'bg-peligro-suave text-peligro',
}

/** Etiqueta corta de estado o categoría. Siempre con texto (no depende solo del color). */
export function Insignia({ tono = 'neutro', children }: { tono?: Tono; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ${TONOS[tono]}`}
    >
      {children}
    </span>
  )
}
