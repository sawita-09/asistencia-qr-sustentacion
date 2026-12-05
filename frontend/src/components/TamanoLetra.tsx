import { useState } from 'react'

import { guardarNivel, leerNivel, NIVELES, type NivelLetra } from '../lib/tamanoLetra'

/** Tres «A» de menor a mayor en la barra de arriba: la elegida queda marcada. */
export function TamanoLetra() {
  const [nivel, setNivel] = useState<NivelLetra>(leerNivel)
  const tamanos: Record<NivelLetra, string> = {
    normal: 'text-sm',
    grande: 'text-base',
    'muy-grande': 'text-lg',
  }
  return (
    <div
      role="group"
      aria-label="Tamaño de letra"
      title="Tamaño de letra"
      className="hidden items-center rounded-lg border border-borde p-0.5 sm:flex"
    >
      {NIVELES.map(({ id, etiqueta }) => (
        <button
          key={id}
          type="button"
          aria-label={etiqueta}
          aria-pressed={nivel === id}
          title={etiqueta}
          onClick={() => {
            guardarNivel(id)
            setNivel(id)
          }}
          className={`inline-flex size-9 items-center justify-center rounded-md font-semibold leading-none ${tamanos[id]} ${
            nivel === id
              ? 'bg-primario text-sobre-primario'
              : 'text-texto-suave hover:bg-fondo hover:text-texto'
          }`}
        >
          A
        </button>
      ))}
    </div>
  )
}
