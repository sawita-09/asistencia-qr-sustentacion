import type { Sombra } from '../../types/reportes'

/** Clases estáticas (Tailwind solo genera las que ve escritas). */
export const FONDO: Record<Sombra, string> = {
  NO_ACADEMICO: 'bg-sombra-no-academico',
  SIN_MATRICULA: 'bg-sombra-sin-matricula text-texto-suave',
  TRASLADADO: 'bg-sombra-trasladado text-texto',
  RETIRADO: 'bg-sombra-retirado text-texto',
  FALLECIDO: 'bg-sombra-fallecido text-white',
}
