type Props = { texto: string }

/** Muestra un capítulo de la ayuda escrito en Markdown. */
export function Markdown({ texto }: Props) {
  return <p>{texto}</p>
}
