import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router'

import { plural } from '../../lib/plural'
import type { Anio, ExcepcionCalendario } from '../../types/organizacion'
import {
  CLASE_ESTADO_DIA,
  ETIQUETA_ESTADO_DIA,
  lectivosDelMes,
  semanasDelMes,
  type EstadoDia,
} from '../organizacion/diasDelMes'
import { hoyIso } from '../organizacion/formato'

const MESES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Setiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
]
const DIAS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']

type Props = {
  anio: Anio
  excepciones: ExcepcionCalendario[]
  /** Si se indica, el calendario completo (solo para quien puede abrirlo). */
  ruta?: string
}

/**
 * El mes actual con los mismos colores del Calendario escolar, en pequeño y
 * solo para mirar (Base §7.2). Para registrar o ver detalles: el calendario completo.
 */
export function CalendarioResumen({ anio, excepciones, ruta }: Props) {
  const hoy = hoyIso()
  const anioMes = Number(hoy.slice(0, 4))
  const mes = Number(hoy.slice(5, 7))
  const semanas = semanasDelMes(anioMes, mes, anio, excepciones, { tipo: 'INSTITUCION' })
  const presentes = [
    ...new Set(
      semanas
        .flat()
        .filter((d) => d !== null)
        .map((d) => d.estado),
    ),
  ].filter((e): e is EstadoDia => e !== 'FUERA_DEL_ANIO')
  const lectivos = lectivosDelMes(semanas)

  return (
    <section
      data-ayuda="pantalla:inicio:calendario"
      aria-labelledby="titulo-calendario-resumen"
      // h-full + días que crecen (flex-1, auto-rows-fr): ocupa el alto de la columna de avisos de
      // al lado sin dejar un hueco abajo (prueba de la responsable, 05-12-2026).
      className="flex h-full flex-col gap-3 rounded-xl border border-borde bg-superficie p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="titulo-calendario-resumen" className="text-base font-semibold text-texto">
          {MESES[mes - 1]} {anioMes}
        </h2>
        {ruta ? (
          <Link
            to={ruta}
            className="inline-flex items-center gap-1 rounded text-sm font-semibold text-primario hover:underline"
          >
            Ver calendario
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        ) : null}
      </div>

      <div className="grid grid-cols-7 gap-1 text-center" aria-hidden="true">
        {DIAS.map((d, i) => (
          <span key={`${d}${i}`} className="py-0.5 text-xs font-semibold text-texto-suave">
            {d}
          </span>
        ))}
      </div>
      <div className="grid flex-1 auto-rows-fr grid-cols-7 gap-1 text-center" aria-hidden="true">
        {semanas.flat().map((d, i) =>
          d ? (
            <span
              key={d.fecha}
              title={ETIQUETA_ESTADO_DIA[d.estado]}
              className={`flex aspect-square max-h-12 items-center justify-center rounded text-sm font-medium sm:aspect-auto sm:h-auto sm:max-h-24 sm:min-h-12 ${
                CLASE_ESTADO_DIA[d.estado]
              } ${d.fecha === hoy ? 'ring-2 ring-primario ring-offset-1' : ''}`}
            >
              {d.dia}
            </span>
          ) : (
            <span key={`vacio-${i}`} />
          ),
        )}
      </div>

      <p className="text-sm text-texto-suave">
        {plural(lectivos, 'día lectivo', 'días lectivos')} este mes para toda la institución.
      </p>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-texto-suave">
        {presentes.map((e) => (
          <li key={e} className="flex items-center gap-1">
            <span className={`inline-block size-3 rounded-sm ${CLASE_ESTADO_DIA[e]}`} />
            {ETIQUETA_ESTADO_DIA[e]}
          </li>
        ))}
      </ul>
    </section>
  )
}
