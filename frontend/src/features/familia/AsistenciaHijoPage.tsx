import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Cargando } from '../../components/Cargando'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioFamilia } from '../../services/familia'
import type { Conteo, DiaFamilia } from '../../types/familia'
import { fechaLegible, hoyIso } from '../organizacion/formato'
import {
  CLASES_TONO,
  ESTADO_DIA,
  MOVIMIENTO,
  moverMes,
  nombreMes,
  resumenDia,
} from './presentacion'

const INICIALES = ['L', 'M', 'X', 'J', 'V', 'S', 'D']

/**
 * Asistencia de una hija o un hijo (RF-APO-05): calendario del mes del año escolar
 * actual, el detalle del día elegido y los resúmenes del mes y del año (N-133 a N-140).
 * La usan la cuenta de familia y el personal que también es apoderado.
 */
export function AsistenciaHijoPage() {
  const { id = '' } = useParams()
  const base = useLocation().pathname.startsWith('/mi-familia') ? '/mi-familia' : '/familia'
  const hoy = hoyIso()
  // Al tocar un aviso se abre el día del aviso (N-161): ?fecha=AAAA-MM-DD.
  const [parametros] = useSearchParams()
  const fechaAviso = parametros.get('fecha') ?? ''
  const inicial = /^\d{4}-\d{2}-\d{2}$/.test(fechaAviso) && fechaAviso <= hoy ? fechaAviso : hoy
  const [mes, setMes] = useState(`${inicial.slice(0, 7)}-01`)
  const [elegido, setElegido] = useState<string>(inicial)
  const consulta = useConsulta(`familia-mes:${id}:${mes}`, (senal) =>
    servicioFamilia.mes(id, mes, senal),
  )
  const datos = consulta.cargando ? null : consulta.datos
  const dia = datos?.dias.find((d) => d.fecha === elegido) ?? null
  const puedeAtras = datos ? moverMes(mes, -1) >= datos.anio.inicio.slice(0, 7) + '-01' : false
  const puedeAdelante = datos ? moverMes(mes, 1) <= datos.anio.fin : false

  function cambiarMes(n: number) {
    const nuevo = moverMes(mes, n)
    setMes(nuevo)
    setElegido(nuevo.slice(0, 7) === hoy.slice(0, 7) ? hoy : nuevo)
  }

  // Huecos al inicio para que el día 1 caiga en su columna (lunes primero).
  const primero = datos?.dias[0]?.fecha
  const huecos = primero ? (new Date(`${primero}T12:00:00Z`).getUTCDay() + 6) % 7 : 0

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <Link
        to={base}
        className="inline-flex items-center gap-1 self-start text-sm font-medium text-primario hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Mi familia
      </Link>
      {consulta.error ? <Aviso tipo="error">{consulta.error}</Aviso> : null}

      {consulta.datos ? (
        <div>
          <h1 className="text-xl font-semibold text-texto">
            {consulta.datos.estudiante.apellidos}, {consulta.datos.estudiante.nombres}
          </h1>
          <p className="text-sm text-texto-suave">
            {consulta.datos.estudiante.codigo} · {consulta.datos.aula ?? 'Sin aula vigente'} · Año{' '}
            {consulta.datos.anio.anio}
          </p>
        </div>
      ) : null}

      <div className="flex items-center justify-between rounded-lg border border-borde bg-superficie p-2">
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

      {!datos && !consulta.error ? <Cargando texto="Cargando la asistencia…" /> : null}
      {datos ? (
        <>
          <div
            role="grid"
            aria-label={`Asistencia de ${nombreMes(mes)}`}
            className="grid grid-cols-7 gap-1 text-center text-sm"
          >
            {INICIALES.map((i) => (
              <span
                key={i}
                className="py-1 text-xs font-semibold text-texto-suave"
                aria-hidden="true"
              >
                {i}
              </span>
            ))}
            {Array.from({ length: huecos }, (_, n) => (
              <span key={`h${n}`} aria-hidden="true" />
            ))}
            {datos.dias.map((d) => (
              <CeldaDia key={d.fecha} dia={d} elegido={d.fecha === elegido} elegir={setElegido} />
            ))}
          </div>

          {dia ? <DetalleDia dia={dia} /> : null}
          <Resumen
            titulo={`Resumen de ${nombreMes(mes).toLowerCase()}`}
            conteo={datos.resumen_mes}
          />
          <Resumen
            titulo={`Año ${datos.anio.anio} hasta hoy`}
            conteo={datos.resumen_anio}
            porcentaje
          />
          <p className="text-xs text-texto-suave">
            Se muestra el estado actual de cada día: puede cambiar si la institución registra una
            justificación o una corrección. El registro oficial es el reporte mensual de la
            institución.
          </p>
        </>
      ) : null}
    </div>
  )
}

function CeldaDia({
  dia,
  elegido,
  elegir,
}: {
  dia: DiaFamilia
  elegido: boolean
  elegir: (fecha: string) => void
}) {
  const estado = ESTADO_DIA[dia.estado]
  const numero = Number(dia.fecha.slice(8))
  const etiqueta = `${fechaLegible(dia.fecha)}: ${resumenDia(dia) || 'sin datos'}`
  return (
    <button
      type="button"
      role="gridcell"
      aria-label={etiqueta}
      aria-selected={elegido}
      onClick={() => elegir(dia.fecha)}
      className={`flex aspect-square flex-col items-center justify-center rounded-lg ${CLASES_TONO[estado.tono]} ${
        elegido ? 'ring-2 ring-primario' : ''
      } ${dia.estado === 'FUTURO' ? 'opacity-50' : ''}`}
    >
      <span className="text-xs">{numero}</span>
      <span className="text-sm font-bold" aria-hidden="true">
        {estado.letra}
      </span>
    </button>
  )
}

function DetalleDia({ dia }: { dia: DiaFamilia }) {
  const estado = ESTADO_DIA[dia.estado]
  return (
    <section
      aria-label="Detalle del día"
      className="flex flex-col gap-2 rounded-lg border border-borde bg-superficie p-4 text-sm"
    >
      <p className="font-semibold text-texto">{fechaLegible(dia.fecha)}</p>
      {dia.estado === 'FUTURO' ? (
        <p className="text-texto-suave">Todavía no llega este día.</p>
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

function Resumen({
  titulo,
  conteo,
  porcentaje = false,
}: {
  titulo: string
  conteo: Conteo
  porcentaje?: boolean
}) {
  const filas: [string, number][] = [
    ['Puntual', conteo.puntuales],
    ['Tardanza', conteo.tardanzas + conteo.tardanzas_justificadas],
    ['Falta', conteo.faltas],
    ['Justificada', conteo.justificadas],
  ]
  return (
    <section aria-label={titulo} className="rounded-lg border border-borde bg-superficie p-4">
      <h2 className="mb-2 text-sm font-semibold text-texto">{titulo}</h2>
      <dl className="grid grid-cols-4 gap-2 text-center">
        {filas.map(([nombre, valor]) => (
          <div key={nombre}>
            <dt className="text-xs text-texto-suave">{nombre}</dt>
            <dd className="text-lg font-semibold text-texto">{valor}</dd>
          </div>
        ))}
      </dl>
      {porcentaje ? (
        <p className="mt-2 text-sm text-texto">
          Asistencia:{' '}
          <span className="font-semibold">
            {conteo.porcentaje === null ? 'sin días evaluables' : `${conteo.porcentaje} %`}
          </span>
        </p>
      ) : null}
    </section>
  )
}
