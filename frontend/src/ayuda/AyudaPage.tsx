type Props = { base: '/ayuda' | '/familia/ayuda' }

/** Índice de la ayuda (`base`) y lectura de un capítulo (`base/:id`). */
export function AyudaPage({ base }: Props) {
  return <p>{base}</p>
}
