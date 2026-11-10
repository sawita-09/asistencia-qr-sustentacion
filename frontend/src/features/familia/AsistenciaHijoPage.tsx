import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleX,
  Clock,
  FileCheck,
  type LucideIcon,
} from 'lucide-react'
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
  fechaLarga,
  iniciales,
  moverMes,
  nombreMes,
  resumenDia,
} from './presentacion'

const INICIALES = ['L', 'M', 'X', 'J', 'V', 'S', 'D']

/** Estados que aparecen en el historial del mes (los demás no son días con registro). */
const CON_REGISTRO = new Set<DiaFamilia['estado']>([
  'PUNTUAL',
  'TARDANZA',
  'FALTA',
  'JUSTIFICADA',
  'TARDANZA_JUSTIFICADA',
  'ASISTIO',
  'SIN_REGISTRO',
])

type Fila = {
  nombre: string
  valor: number
  Icono: LucideIcon
  tono: keyof typeof CLASES_TONO
  barra: string
}

function filasConteo(conteo: Conteo): Fila[] {
  return [
    {
      nombre: 'Puntual',
      valor: conteo.puntuales,
      Icono: CircleCheck,
      tono: 'exito',
      barra: 'bg-exito',
    },
    {
      nombre: 'Tardanza',
      valor: conteo.tardanzas + conteo.tardanzas_justificadas,
      Icono: Clock,
      tono: 'aviso',
      barra: 'bg-aviso',
    },
    { nombre: 'Falta', valor: conteo.faltas, Icono: CircleX, tono: 'peligro', barra: 'bg-peligro' },
    {
      nombre: 'Justificada',
      valor: conteo.justificadas,
      Icono: FileCheck,
      tono: 'primario',
      barra: 'bg-primario',
    },
  ]
}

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
  const historial = datos
    ? datos.dias.filter((d) => d.fecha <= hoy && CON_REGISTRO.has(d.estado)).reverse()
    : []

  function cambiarMes(n: number) {
    const nuevo = moverMes(mes, n)
    setMes(nuevo)
    setElegido(nuevo.slice(0, 7) === hoy.slice(0, 7) ? hoy : nuevo)
  }

  // Huecos al inicio para que el día 1 caiga en su columna (lunes primero).
  const primero = datos?.dias[0]?.fecha
  const huecos = primero ? (new Date(`${primero}T12:00:00Z`).getUTCDay() + 6) % 7 : 0

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <Link
        to={base}
        className="inline-flex items-center gap-1 self-start text-sm font-medium text-primario hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Mi familia
      </Link>
      {consulta.error ? <Aviso tipo="error">{consulta.error}</Aviso> : null}

      {consulta.datos ? (
        <div className="flex items-center gap-4 rounded-lg border border-borde bg-superficie p-4">
          <span
            aria-hidden="true"
            className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-primario-suave text-base font-bold text-primario"
          >
            {iniciales(consulta.datos.estudiante.nombres, consulta.datos.estudiante.apellidos)}
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold text-texto">
              {consulta.datos.estudiante.apellidos}, {consulta.datos.estudiante.nombres}
            </h1>
            <p className="text-sm text-texto-suave">
              {consulta.datos.estudiante.codigo} · {consulta.datos.aula ?? 'Sin aula vigente'} · Año{' '}
              {consulta.datos.anio.anio}
            </p>
          </div>
        </div>
      ) : null}

      {!datos && !consulta.error ? <Cargando texto="Cargando la asistencia…" /> : null}

      {datos ? (
        <>
          <Indicadores
            titulo={`Resumen de ${nombreMes(mes).toLowerCase()}`}
            conteo={datos.resumen_mes}
          />

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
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
                  <CeldaDia
                    key={d.fecha}
                    dia={d}
                    elegido={d.fecha === elegido}
                    elegir={setElegido}
                  />
                ))}
              </div>
              <p
                className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-texto-suave"
                aria-hidden="true"
              >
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
              </p>
            </section>

            <div className="flex flex-col gap-4">
              {dia ? <DetalleDia dia={dia} hoy={hoy} /> : null}
              <Vistazo conteo={datos.resumen_mes} />
              <Resumen titulo={`Año ${datos.anio.anio} hasta hoy`} conteo={datos.resumen_anio} />
            </div>
          </div>

          <Historial filas={historial} elegido={elegido} elegir={setElegido} mes={nombreMes(mes)} />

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

/** Cuatro cifras del mes con su icono (RF-APO-05). */
function Indicadores({ titulo, conteo }: { titulo: string; conteo: Conteo }) {
  return (
    <section aria-label={titulo} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <h2 className="sr-only">{titulo}</h2>
      {filasConteo(conteo).map(({ nombre, valor, Icono, tono }) => (
        <div key={nombre} className="rounded-lg border border-borde bg-superficie p-4">
          <div className="flex items-start justify-between gap-2">
            <p className="text-3xl font-semibold tracking-tight text-texto">
              {String(valor).padStart(2, '0')}
            </p>
            <span
              aria-hidden="true"
              className={`inline-flex size-9 shrink-0 items-center justify-center rounded-lg ${CLASES_TONO[tono]}`}
            >
              <Icono className="size-5" />
            </span>
          </div>
          <p className="mt-1 text-sm font-medium text-texto">{nombre}</p>
        </div>
      ))}
    </section>
  )
}

/** Barras del mes: proporción de cada estado sobre los días ya registrados. */
function Vistazo({ conteo }: { conteo: Conteo }) {
  const filas = filasConteo(conteo)
  const total = filas.reduce((suma, f) => suma + f.valor, 0)
  return (
    <section
      aria-label="El mes de un vistazo"
      className="flex flex-col gap-3 rounded-lg border border-borde bg-superficie p-4"
    >
      <div>
        <h2 className="text-base font-semibold text-texto">El mes de un vistazo</h2>
        <p className="text-xs text-texto-suave">
          {total === 0
            ? 'Todavía no hay días registrados este mes.'
            : `${total} ${total === 1 ? 'día registrado' : 'días registrados'}`}
        </p>
      </div>
      {total > 0 ? (
        <ul className="flex flex-col gap-2">
          {filas.map((f) => (
            <li key={f.nombre} className="text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-texto">
                  <f.Icono
                    className={`size-4 ${CLASES_TONO[f.tono].split(' ')[1]}`}
                    aria-hidden="true"
                  />
                  {f.nombre}
                </span>
                <span className="font-medium text-texto">
                  {f.valor} {f.valor === 1 ? 'día' : 'días'}
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-fondo" aria-hidden="true">
                <div
                  className={`h-full rounded-full ${f.barra}`}
                  style={{ width: `${Math.round((f.valor / total) * 100)}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}

function DetalleDia({ dia, hoy }: { dia: DiaFamilia; hoy: string }) {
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

function Resumen({ titulo, conteo }: { titulo: string; conteo: Conteo }) {
  return (
    <section
      aria-label={titulo}
      className="flex flex-col gap-2 rounded-lg border border-borde bg-superficie p-4"
    >
      <h2 className="text-base font-semibold text-texto">{titulo}</h2>
      <dl className="grid grid-cols-4 gap-2 text-center">
        {filasConteo(conteo).map(({ nombre, valor }) => (
          <div key={nombre}>
            <dt className="text-xs text-texto-suave">{nombre}</dt>
            <dd className="text-lg font-semibold text-texto">{valor}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-texto">
        Asistencia:{' '}
        <span className="font-semibold">
          {conteo.porcentaje === null ? 'sin días evaluables' : `${conteo.porcentaje} %`}
        </span>
      </p>
    </section>
  )
}

/** Días del mes con registro, del más reciente al más antiguo; tocar uno lo elige en el calendario. */
function Historial({
  filas,
  elegido,
  elegir,
  mes,
}: {
  filas: DiaFamilia[]
  elegido: string
  elegir: (fecha: string) => void
  mes: string
}) {
  return (
    <section
      aria-label="Historial de registros"
      className="flex flex-col gap-3 rounded-lg border border-borde bg-superficie p-4"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-texto">Historial de registros</h2>
        <p className="text-xs text-texto-suave">
          {filas.length} {filas.length === 1 ? 'día' : 'días'} · {mes}
        </p>
      </div>
      {filas.length === 0 ? (
        <p className="text-sm text-texto-suave">Todavía no hay días con registro este mes.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs text-texto-suave">
                <th scope="col" className="py-2 pr-3 font-medium">
                  Fecha
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Estado
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Ingreso
                </th>
                <th scope="col" className="py-2 font-medium">
                  Salida
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {filas.map((d) => {
                const estado = ESTADO_DIA[d.estado]
                return (
                  <tr key={d.fecha} className={d.fecha === elegido ? 'bg-primario-suave/60' : ''}>
                    <td className="py-2 pr-3">
                      <button
                        type="button"
                        onClick={() => elegir(d.fecha)}
                        className="font-medium text-texto hover:text-primario hover:underline"
                      >
                        {fechaLegible(d.fecha)}
                        <span className="sr-only">: ver este día</span>
                      </button>
                    </td>
                    <td className="py-2 pr-3">
                      <span
                        className={`rounded px-2 py-0.5 text-xs font-medium ${CLASES_TONO[estado.tono]}`}
                      >
                        {d.estado === 'SIN_REGISTRO' ? resumenDia(d) : estado.texto}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-texto">{d.hora_ingreso ?? '—'}</td>
                    <td className="py-2 text-texto">{d.hora_salida ?? '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
