import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { Boton } from '../../components/Boton'
import { Selector } from '../../components/Selector'
import { plural } from '../../lib/plural'
import type { Aula, ExcepcionCalendario } from '../../types/organizacion'
import {
  CLASE_ESTADO_DIA,
  ETIQUETA_ESTADO_DIA,
  lectivosDelMes,
  semanasDelMes,
  type EstadoDia,
  type Vista,
} from './diasDelMes'
import { hoyIso } from './formato'

const MESES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
]
const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const LEYENDA: EstadoDia[] = [
  'LECTIVO',
  'SIN_CLASES',
  'FERIADO',
  'VACACIONES',
  'JORNADA_ESPECIAL',
  'INTERRUPCION',
  'FIN_DE_SEMANA',
]

type Props = {
  anio: { anio: number; inicio: string; fin: string }
  excepciones: ExcepcionCalendario[]
  aulas: Aula[]
  /** Al tocar un día: se muestra si hay clases ese día (07-12-2026). */
  alElegirDia?: (fecha: string) => void
  /** El día elegido, marcado en el calendario; si es de otro mes, el calendario va a ese mes. */
  elegido?: string
}

/** Mes con cada día pintado según su estado (Base §7.2). Solo presentación. */
export function CalendarioMensual({ anio, excepciones, aulas, alElegirDia, elegido }: Props) {
  const hoy = hoyIso()
  const inicial = elegido ?? (hoy >= anio.inicio && hoy <= anio.fin ? hoy : anio.inicio)
  const [mes, setMes] = useState({
    anio: Number(inicial.slice(0, 4)),
    mes: Number(inicial.slice(5, 7)),
  })
  // Si eligen (o escriben) un día de otro mes, el calendario se mueve a ese mes.
  const [elegidoAntes, setElegidoAntes] = useState(elegido)
  if (elegido !== elegidoAntes) {
    setElegidoAntes(elegido)
    if (elegido && elegido >= anio.inicio && elegido <= anio.fin) {
      setMes({ anio: Number(elegido.slice(0, 4)), mes: Number(elegido.slice(5, 7)) })
    }
  }
  const [aulaId, setAulaId] = useState('')
  const aula = aulas.find((a) => a.id === aulaId)
  const vista: Vista = aula
    ? { tipo: 'AULA', aula_id: aula.id, grado: aula.grado }
    : { tipo: 'INSTITUCION' }
  const semanas = semanasDelMes(mes.anio, mes.mes, anio, excepciones, vista)
  const clave = (a: number, m: number) => a * 12 + m
  const min = clave(Number(anio.inicio.slice(0, 4)), Number(anio.inicio.slice(5, 7)))
  const max = clave(Number(anio.fin.slice(0, 4)), Number(anio.fin.slice(5, 7)))
  const actual = clave(mes.anio, mes.mes)

  function mover(delta: number) {
    const total = mes.anio * 12 + (mes.mes - 1) + delta
    setMes({ anio: Math.floor(total / 12), mes: (total % 12) + 1 })
  }

  return (
    <section aria-label="Calendario del mes" className="flex flex-col gap-3">
      {/* Arriba qué calendario se ve; debajo el mes con sus flechas a los lados (06-12-2026:
          en la columna angosta la etiqueta se partía en tres líneas). */}
      <div className="flex flex-col gap-3">
        <Selector
          etiqueta="Ver el calendario de"
          value={aulaId}
          onChange={(e) => setAulaId(e.target.value)}
        >
          <option value="">Institución (todas las aulas)</option>
          {aulas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.nombre}
            </option>
          ))}
        </Selector>
        <div className="flex items-center justify-between gap-2">
          <Boton
            variante="secundario"
            className="min-h-11 px-2"
            onClick={() => mover(-1)}
            disabled={actual <= min}
            aria-label="Mes anterior"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </Boton>
          <h2 className="text-center text-lg font-semibold text-texto" aria-live="polite">
            {MESES[mes.mes - 1]} {mes.anio}
          </h2>
          <Boton
            variante="secundario"
            className="min-h-11 px-2"
            onClick={() => mover(1)}
            disabled={actual >= max}
            aria-label="Mes siguiente"
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </Boton>
        </div>
      </div>

      <div
        role="grid"
        aria-label={`${MESES[mes.mes - 1]} ${mes.anio}`}
        className="grid grid-cols-7 gap-1"
      >
        {DIAS.map((d) => (
          <div
            key={d}
            role="columnheader"
            className="py-1 text-center text-xs font-medium text-texto-suave"
          >
            {d}
          </div>
        ))}
        {semanas.flat().map((d, i) =>
          d ? (
            <button
              key={d.fecha}
              type="button"
              role="gridcell"
              aria-selected={d.fecha === elegido}
              onClick={() => alElegirDia?.(d.fecha)}
              disabled={!alElegirDia || d.estado === 'FUERA_DEL_ANIO'}
              title={[
                ETIQUETA_ESTADO_DIA[d.estado],
                d.excepcion?.motivo,
                d.otras.length > 0
                  ? `${plural(d.otras.length, 'regla', 'reglas')} de grado o aula`
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
              aria-label={`${d.dia} de ${MESES[mes.mes - 1]}: ${ETIQUETA_ESTADO_DIA[d.estado]}${
                d.excepcion?.motivo ? `, ${d.excepcion.motivo}` : ''
              }${d.otras.length > 0 ? `, con ${plural(d.otras.length, 'regla', 'reglas')} de grado o aula` : ''}`}
              className={`relative flex aspect-square min-h-10 flex-col items-center justify-center rounded-md text-sm font-medium transition-[filter] enabled:hover:brightness-95 disabled:cursor-default ${CLASE_ESTADO_DIA[d.estado]} ${
                d.fecha === elegido ? 'ring-2 ring-primario ring-offset-2' : ''
              } ${d.fecha === hoy ? 'font-bold underline underline-offset-4' : ''}`}
            >
              {d.dia}
              {d.otras.length > 0 ? (
                <span
                  className="absolute top-1 right-1 size-1.5 rounded-full bg-primario"
                  aria-hidden="true"
                />
              ) : null}
            </button>
          ) : (
            <div key={`vacio-${i}`} aria-hidden="true" />
          ),
        )}
      </div>

      <p className="text-xs text-texto-suave">
        {plural(lectivosDelMes(semanas), 'día lectivo', 'días lectivos')} en el mes
        {vista.tipo === 'INSTITUCION' ? ' para toda la institución' : ` para ${aula?.nombre}`}.
        {vista.tipo === 'INSTITUCION' ? ' El punto azul indica reglas de un grado o aula.' : ''}
      </p>
      <ul className="flex flex-wrap gap-x-4 gap-y-2 text-xs" aria-label="Leyenda">
        {LEYENDA.map((e) => (
          <li key={e} className="flex items-center gap-1.5">
            <span
              className={`inline-block size-3.5 rounded ${CLASE_ESTADO_DIA[e]}`}
              aria-hidden="true"
            />
            {ETIQUETA_ESTADO_DIA[e]}
          </li>
        ))}
      </ul>
    </section>
  )
}
