/** Texto Markdown de cada capítulo (`capitulos/<id>.md`), incluido en la compilación. */
const ARCHIVOS = import.meta.glob('./capitulos/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

export function contenidoDeCapitulo(id: string): string {
  const texto = ARCHIVOS[`./capitulos/${id}.md`]
  if (texto === undefined) throw new Error(`No existe el capítulo de ayuda «${id}».`)
  return texto
}
