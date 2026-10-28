type Props = { base: '/ayuda' | '/familia/ayuda' }

/** Botón «?» de la barra superior: abre el capítulo de la pantalla actual. */
export function BotonAyuda({ base }: Props) {
  return <span>{base}</span>
}
