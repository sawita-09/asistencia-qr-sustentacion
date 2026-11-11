import { plural } from '../../lib/plural'

/** Texto del diálogo de reposición según cuántos tienen carnet y cuántos no (W19). */
export function descripcionReposicion(conCarnet: number, sinCarnet: number): string {
  const partes = [
    conCarnet > 0
      ? `${plural(conCarnet, 'estudiante tiene', 'estudiantes tienen')} carnet: el anterior deja de valer de inmediato.`
      : null,
    sinCarnet > 0
      ? `${plural(sinCarnet, 'estudiante no tiene', 'estudiantes no tienen')} carnet: se le${sinCarnet > 1 ? 's' : ''} emite el primero.`
      : null,
  ]
  return `${partes.filter(Boolean).join(' ')} Se descarga un PDF nuevo.`
}
