/**
 * Los avisos se marcan como leídos al mostrarse (N-222): al abrir la campana o al entrar a la
 * bandeja «Avisos». La bandeja avisa a la campana, que vive en la barra superior, para que su
 * número baje sin esperar al siguiente refresco.
 */
import type { Aviso } from '../../types/mensual'

const EVENTO_AVISOS_LEIDOS = 'avisos:leidos'

export function avisarAvisosLeidos(): void {
  window.dispatchEvent(new Event(EVENTO_AVISOS_LEIDOS))
}

/** Llama a `alLeer` cada vez que otra pantalla marca avisos; devuelve cómo dejar de escuchar. */
export function alMarcarAvisos(alLeer: () => void): () => void {
  window.addEventListener(EVENTO_AVISOS_LEIDOS, alLeer)
  return () => window.removeEventListener(EVENTO_AVISOS_LEIDOS, alLeer)
}

/** Los avisos de la lista que siguen sin leer y todavía no se intentó marcar. */
export function sinLeerDe(avisos: Aviso[], yaIntentados?: ReadonlySet<string>): string[] {
  return avisos.filter((a) => !a.leido_en && !yaIntentados?.has(a.id)).map((a) => a.id)
}
