import { ChevronLeft, ChevronRight } from 'lucide-react'

import type { DiaCalendario } from '../../types/familia'
import { fechaLegible } from '../organizacion/formato'
import {
  CLASES_TONO,
  ESTADO_DIA,
  MOVIMIENTO,
  fechaLarga,
  nombreMes,
  resumenDia,
} from './presentacion'

const INICIALES = ['L', 'M', 'X', 'J', 'V', 'S', 'D']

/**
 * Calendario de un mes de asistencia, con un día elegido. Lo usan la familia (RF-APO-05) y,
 * en la ficha del estudiante, el personal (N-230). Solo presentación: qué días y qué datos se
 * ven lo decide el servidor.
 */
export function CalendarioMes({
  mes,
  dias,
  elegido,
  elegir,
  cambiarMes,
  puedeAtras,
  puedeAdelante,
  marcas,
}: {
  mes: string
  dias: DiaCalendario[]
  elegido: string
  elegir: (fecha: string) => void
  cambiarMes: (n: number) => void
  puedeAtras: boolean
  puedeAdelante: boolean
  /** Días de un patrón de asistencia (F18, solo en la ficha del personal): fecha → qué patrón. */
  marcas?: Record<string, string>
}) {
  // Huecos al inicio para que el día 1 caiga en su columna (lunes primero).
  const primero = dias[0]?.fecha
  const huecos = primero ? (new Date(`${primero}T12:00:00Z`).getUTCDay() + 6) % 7 : 0
  const hayOtraAula = dias.some((d) => d.estado === 'OTRA_AULA')
  const hayMarcas = dias.some((d) => marcas?.[d.fecha])

  return (
    <section
      aria-label="Calendario"
      className="flex flex-col gap-3 rounded-lg border border-borde bg-superficie p-4"
    >
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => cambiarMes(-1)}
          disabled={!puedeAtras}
          className="inline-flex size-10 items-center justify-center rounded-lg text-texto hover:bg-fondo disabled:opacity-40"
        >
          <ChevronLeft className="size-5" aria-hidden="true" />
          <span className="sr-only">Mes anterior</span>
        </button>
        <h2 className="text-base font-semibold text-texto">{nombreMes(mes)}</h2>
        <button
          type="button"
          onClick={() => cambiarMes(1)}
          disabled={!puedeAdelante}
          className="inline-flex size-10 items-center justify-center rounded-lg text-texto hover:bg-fondo disabled:opacity-40"
        >
          <ChevronRight className="size-5" aria-hidden="true" />
          <span className="sr-only">Mes siguiente</span>
        </button>
      </div>
      <div
        role="grid"
        aria-label={`Asistencia de ${nombreMes(mes)}`}
        className="grid grid-cols-7 gap-1 text-center text-sm"
      >
        {INICIALES.map((i) => (
          <span key={i} className="py-1 text-xs font-semibold text-texto-suave" aria-hidden="true">
            {i}
          </span>
        ))}
        {Array.from({ length: huecos }, (_, n) => (
          <span key={`h${n}`} aria-hidden="true" />
        ))}
        {dias.map((d) => (
          <CeldaDia
            key={d.fecha}
            dia={d}
            elegido={d.fecha === elegido}
            elegir={elegir}
            marca={marcas?.[d.fecha]}
          />
        ))}
      </div>
      <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-texto-suave" aria-hidden="true">
        <span>
          <b className="text-exito">P</b> Puntual
        </span>
        <span>
          <b className="text-aviso">T</b> Tardanza
        </span>
        <span>
          <b className="text-peligro">F</b> Falta
        </span>
        <span>
          <b className="text-primario">J</b> Justificada
        </span>
        <span>
          <b>·</b> Sin registro
        </span>
        {hayOtraAula ? <span>Borde punteado: en otra aula</span> : null}
      </p>
      {hayMarcas ? (
        <p className="flex items-center gap-1.5 text-xs text-texto-suave">
          <span className="size-2 rounded-full bg-peligro" aria-hidden="true" />
          Día de un patrón de asistencia
        </p>
      ) : null}
    </section>
  )
}

function CeldaDia({
  dia,
  elegido,
  elegir,
  marca,
}: {
  dia: DiaCalendario
  elegido: boolean
  elegir: (fecha: string) => void
  marca?: string
}) {
  const estado = ESTADO_DIA[dia.estado]
  const numero = Number(dia.fecha.slice(8))
  const etiqueta = `${fechaLegible(dia.fecha)}: ${resumenDia(dia) || 'sin datos'}${marca ? ` · ${marca}` : ''}`
  return (
    <button
      type="button"
      role="gridcell"
      aria-label={etiqueta}
      aria-selected={elegido}
      onClick={() => elegir(dia.fecha)}
      className={`relative flex aspect-square flex-col items-center justify-center rounded-lg ${CLASES_TONO[estado.tono]} ${
        elegido ? 'ring-2 ring-primario' : ''
      } ${dia.estado === 'FUTURO' ? 'opacity-50' : ''} ${
        dia.estado === 'OTRA_AULA' ? 'border border-dashed border-texto-suave/50' : ''
      }`}
    >
      <span className="text-xs">{numero}</span>
      <span className="text-sm font-bold" aria-hidden="true">
        {estado.letra}
      </span>
      {marca ? (
        <span
          className="absolute top-1 right-1 size-2 rounded-full bg-peligro"
          aria-hidden="true"
        />
      ) : null}
    </button>
  )
}

/** El día elegido: estado, justificación, salida y movimientos (N-133 a N-137). */
export function DetalleDia({
  dia,
  hoy,
  marca,
}: {
  dia: DiaCalendario
  hoy: string
  marca?: string
}) {
  const estado = ESTADO_DIA[dia.estado]
  return (
    <section
      aria-label="Detalle del día"
      className="flex flex-col gap-2 rounded-lg border border-primario/40 bg-superficie p-4 text-sm"
    >
      <p className="text-xs font-semibold tracking-wide text-texto-suave uppercase">
        {dia.fecha === hoy ? 'Hoy' : 'Día seleccionado'}
      </p>
      <p className="text-base font-semibold text-texto">{fechaLarga(dia.fecha)}</p>
      {dia.estado === 'FUTURO' ? (
        <p className="text-texto-suave">Todavía no llega este día.</p>
      ) : dia.estado === 'OTRA_AULA' ? (
        <p className="text-texto-suave">
          Ese día estuvo en otra aula: su asistencia la ve el tutor de esa aula.
        </p>
      ) : (
        <>
          <p>
            <span className={`rounded px-2 py-0.5 font-medium ${CLASES_TONO[estado.tono]}`}>
              {resumenDia(dia)}
            </span>
          </p>
          {dia.justificacion ? (
            <p className="text-texto">
              Justificada por la institución (
              {dia.justificacion === 'FALTA'
                ? 'falta'
                : dia.justificacion === 'TARDANZA'
                  ? 'tardanza'
                  : 'falta o tardanza'}
              ).
            </p>
          ) : null}
          {dia.hora_salida ? <p className="text-texto">Salida: {dia.hora_salida}</p> : null}
          {marca ? <p className="font-medium text-peligro">{marca}</p> : null}
          {dia.movimientos && dia.movimientos.length > 0 ? (
            <ul className="flex flex-col gap-0.5 text-texto" aria-label="Movimientos">
              {dia.movimientos.map((m, n) => (
                <li key={n}>
                  {MOVIMIENTO[m.tipo]}
                  {m.hora ? `: ${m.hora}` : ''}
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </section>
  )
}
