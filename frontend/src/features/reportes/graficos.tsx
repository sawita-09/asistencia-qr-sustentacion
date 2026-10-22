/**
 * Gráficos de asistencia con SVG y CSS (sin librerías). Cada gráfico lleva su
 * leyenda con cifras: el color nunca es la única forma de leerlo.
 */
import { Link } from 'react-router'

import type { Conteo } from '../../types/reportes'
import { porcentajeLegible } from './formato'

type Clave = 'puntuales' | 'tardanzas' | 'tardanzas_justificadas' | 'faltas' | 'justificadas'

const SEGMENTOS: { clave: Clave; texto: string; color: string }[] = [
  { clave: 'puntuales', texto: 'Puntuales', color: 'var(--color-grafico-puntual)' },
  { clave: 'tardanzas', texto: 'Tardanzas (T)', color: 'var(--color-grafico-tardanza)' },
  {
    clave: 'tardanzas_justificadas',
    texto: 'Tardanzas justificadas (U)',
    color: 'var(--color-grafico-tardanza-justificada)',
  },
  { clave: 'faltas', texto: 'Faltas (F)', color: 'var(--color-grafico-falta)' },
  {
    clave: 'justificadas',
    texto: 'Faltas justificadas (J)',
    color: 'var(--color-grafico-justificada)',
  },
]

const RADIO = 15.9155 // circunferencia ≈ 100: cada valor es directamente un porcentaje

/** Anillo con la distribución de registros del periodo y el % de asistencia al centro. */
export function DonaAsistencia({
  conteo,
  tamano = 'normal',
}: {
  conteo: Conteo
  tamano?: 'normal' | 'chico'
}) {
  const total = SEGMENTOS.reduce((suma, s) => suma + conteo[s.clave], 0)
  const valores = SEGMENTOS.map((s) => (total > 0 ? (conteo[s.clave] / total) * 100 : 0))
  // Cada tramo empieza donde terminan los anteriores.
  const partes = SEGMENTOS.map((s, i) => ({
    ...s,
    valor: valores[i] ?? 0,
    inicio: valores.slice(0, i).reduce((a, b) => a + b, 0),
  }))
  const resumen = SEGMENTOS.map((s) => `${s.texto}: ${conteo[s.clave]}`).join(', ')

  return (
    <div
      className={`flex items-center gap-5 ${tamano === 'chico' ? 'flex-row' : 'flex-col sm:flex-row'}`}
    >
      <div className={`relative shrink-0 ${tamano === 'chico' ? 'size-28' : 'size-40'}`}>
        <svg
          viewBox="0 0 42 42"
          className="size-full -rotate-90"
          role="img"
          aria-label={`Distribución de registros. ${resumen}.`}
        >
          <circle
            cx="21"
            cy="21"
            r={RADIO}
            fill="none"
            stroke="var(--color-borde)"
            strokeWidth="6"
          />
          {partes
            .filter((p) => p.valor > 0)
            .map((p) => (
              <circle
                key={p.clave}
                cx="21"
                cy="21"
                r={RADIO}
                fill="none"
                stroke={p.color}
                strokeWidth="6"
                strokeDasharray={`${p.valor} ${100 - p.valor}`}
                strokeDashoffset={-p.inicio}
              />
            ))}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span
            className={`font-semibold text-texto ${tamano === 'chico' ? 'text-base' : 'text-xl'}`}
          >
            {conteo.porcentaje === null ? '—' : porcentajeLegible(conteo.porcentaje)}
          </span>
          <span className="text-[11px] text-texto-suave">asistencia</span>
        </div>
      </div>
      <ul className={`flex w-full flex-col gap-1.5 ${tamano === 'chico' ? 'text-xs' : 'text-sm'}`}>
        {partes.map((p) => (
          <li key={p.clave} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-texto">
              <svg viewBox="0 0 10 10" className="size-2.5 shrink-0" aria-hidden="true">
                <circle cx="5" cy="5" r="5" fill={p.color} />
              </svg>
              {p.texto}
            </span>
            <span className="font-semibold text-texto tabular-nums">
              {conteo[p.clave]}
              <span className="ml-1 text-xs font-normal text-texto-suave">
                {total > 0 ? `${Math.round(p.valor)} %` : ''}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export type FilaBarra = {
  clave: string
  nombre: string
  porcentaje: number | null
  /** Aún sin registros en el periodo (distinto de «sin días evaluables»). */
  sinRegistro?: boolean
  ruta?: string
}

/** Barras horizontales del % de asistencia (0–100), una por grado, aula o estudiante. */
export function BarrasPorcentaje({ filas }: { filas: FilaBarra[] }) {
  return (
    <ul className="flex flex-col gap-2.5">
      {filas.map((f) => (
        <li
          key={f.clave}
          className="grid grid-cols-[minmax(0,11rem)_minmax(3rem,1fr)_5.5rem] items-center gap-3 text-sm"
        >
          {f.ruta ? (
            <Link
              to={f.ruta}
              className="truncate font-medium text-texto hover:text-primario hover:underline"
            >
              {f.nombre}
            </Link>
          ) : (
            <span className="truncate font-medium text-texto">{f.nombre}</span>
          )}
          <svg
            viewBox="0 0 100 10"
            preserveAspectRatio="none"
            className="h-3 w-full overflow-hidden rounded-full"
            aria-hidden="true"
          >
            <rect width="100" height="10" fill="var(--color-fondo)" />
            <rect width={f.porcentaje ?? 0} height="10" fill="var(--color-primario)" />
          </svg>
          <span className="text-right font-semibold text-texto tabular-nums">
            {f.sinRegistro
              ? 'Sin registro'
              : f.porcentaje === null
                ? '—'
                : porcentajeLegible(f.porcentaje)}
          </span>
        </li>
      ))}
    </ul>
  )
}
