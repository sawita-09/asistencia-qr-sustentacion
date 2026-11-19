/**
 * Aviso de «API dormida» (N-221). En el plan gratuito la API se apaga cuando nadie la usa y
 * las llamadas que pasan por el sitio no la despiertan: el sitio responde `api_no_disponible`.
 * El cliente HTTP lo anuncia aquí y `AvisoArranque` ofrece el botón «Iniciar el sistema».
 */
type Oyente = () => void

const oyentes = new Set<Oyente>()

export function avisarApiDormida(): void {
  for (const oyente of oyentes) oyente()
}

export function alDormirseLaApi(oyente: Oyente): () => void {
  oyentes.add(oyente)
  return () => {
    oyentes.delete(oyente)
  }
}
