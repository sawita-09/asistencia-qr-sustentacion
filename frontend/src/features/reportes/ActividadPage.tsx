import { Activity, ArrowRight, ScrollText } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioReportes } from '../../services/reportes'
import { hoyIso } from '../organizacion/formato'

const COLUMNAS: [keyof import('../../types/reportes').ActividadPersona, string][] = [
  ['ingresos_qr', 'Ingresos QR'],
  ['ingresos_manuales', 'Ingresos manuales'],
  ['salidas', 'Salidas'],
  ['retornos', 'Retornos'],
  ['correcciones', 'Correcciones'],
  ['cierres_diarios', 'Cierres del día'],
  ['cierres_mensuales', 'Cierres mensuales'],
]

/**
 * Resumen de actividad (RF-REP-08): lo registrado y confirmado por cada persona
 * (los reintentos no suman). No califica el desempeño. El auxiliar ve lo suyo;
 * el administrador, a todos.
 */
export function ActividadPage() {
  const [desde, setDesde] = useState(hoyIso())
  const [hasta, setHasta] = useState(hoyIso())
  const actividad = useConsulta(`actividad:${desde}:${hasta}`, (senal) =>
    desde && hasta ? servicioReportes.actividad(desde, hasta, senal) : Promise.resolve(null),
  )
  const a = actividad.datos

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
            <Activity className="size-6" aria-hidden="true" />
            Actividad
          </h1>
          <p className="mt-1 text-sm text-texto-suave">
            Cuánto registró cada persona en el periodo. Es informativo: no mide ni califica el
            trabajo de nadie.
          </p>
        </div>
        {/* W18: la auditoría (cada cambio, con quién y por qué) ya no está en el menú. */}
        <Link
          to="/reportes/auditoria"
          className="inline-flex min-h-11 shrink-0 items-center gap-2 self-start rounded-lg border border-borde bg-superficie px-4 text-sm font-medium text-texto hover:bg-primario-suave"
        >
          <ScrollText className="size-4" aria-hidden="true" />
          Ver auditoría
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
      <section className="grid gap-3 rounded-lg border border-borde bg-superficie p-4 sm:grid-cols-2">
        <Campo
          etiqueta="Desde"
          type="date"
          value={desde}
          onChange={(e) => setDesde(e.target.value)}
        />
        <Campo
          etiqueta="Hasta"
          type="date"
          min={desde}
          value={hasta}
          onChange={(e) => setHasta(e.target.value)}
        />
      </section>
      {actividad.error ? <Aviso tipo="error">{actividad.error}</Aviso> : null}
      {actividad.cargando && !a ? <Cargando texto="Cargando…" /> : null}
      {a ? (
        <div className="overflow-x-auto rounded-lg border border-borde bg-superficie">
          <table className="w-full text-sm">
            <thead className="bg-fondo text-xs text-texto-suave uppercase">
              <tr>
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  Persona
                </th>
                {COLUMNAS.map(([, t]) => (
                  <th key={t} scope="col" className="px-3 py-2 text-right font-medium">
                    {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {a.personas.map((p) => (
                <tr key={p.cuenta_id}>
                  <th scope="row" className="px-3 py-2 text-left font-medium text-texto">
                    {p.nombre}
                  </th>
                  {COLUMNAS.map(([k]) => (
                    <td key={k} className="px-3 py-2 text-right">
                      {p[k] as number}
                    </td>
                  ))}
                </tr>
              ))}
              {a.automaticos ? (
                <tr className="bg-fondo">
                  <th scope="row" className="px-3 py-2 text-left font-medium text-texto-suave">
                    Procesos automáticos
                  </th>
                  {/* Cada cifra automática bajo su columna (salidas y cierres del día). */}
                  {COLUMNAS.map(([k]) => (
                    <td key={k} className="px-3 py-2 text-right text-texto-suave">
                      {k === 'salidas' || k === 'cierres_diarios' ? (a.automaticos?.[k] ?? 0) : ''}
                    </td>
                  ))}
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  )
}
