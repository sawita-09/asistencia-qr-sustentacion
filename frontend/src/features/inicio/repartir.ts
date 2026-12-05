import type { ReactNode } from 'react'

export type Tarjeta = { clave: string; nodo: ReactNode }

/** Ancho de cada tarjeta en la grilla de 12 columnas (clases escritas enteras para Tailwind). */
export const COLUMNAS: Record<number, string> = {
  3: 'lg:col-span-3',
  4: 'lg:col-span-4',
  6: 'lg:col-span-6',
  12: 'lg:col-span-12',
}

/**
 * Reparte las tarjetas en filas completas y del mismo ancho dentro de cada fila: 6 → 3 + 3,
 * 5 → 3 + 2, 7 → 4 + 3. Hasta 4 van en una sola fila. Con 3 por fila, los bordes coinciden con
 * los accesos rápidos y con el calendario de abajo.
 */
export function repartir(tarjetas: readonly Tarjeta[]): (Tarjeta & { columnas: number })[] {
  const n = tarjetas.length
  const primera = n <= 4 ? n : Math.ceil(n / 2)
  return tarjetas.map((t, i) => {
    const enFila = i < primera ? primera : n - primera
    // Una sola tarjeta (el docente) ocupa un tercio, como las demás pantallas.
    return { ...t, columnas: n === 1 ? 4 : 12 / enFila }
  })
}
