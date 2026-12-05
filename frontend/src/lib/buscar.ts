/** Minúsculas y sin tildes, para buscar «Garcia» y encontrar «García». */
export function sinTildes(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}

/** ¿Alguno de los textos contiene lo buscado (sin tildes ni mayúsculas)? Vacío: sí. */
export function coincideTexto(buscado: string, ...textos: (string | null | undefined)[]): boolean {
  const aguja = sinTildes(buscado)
  if (!aguja) return true
  return sinTildes(textos.filter(Boolean).join(' ')).includes(aguja)
}
