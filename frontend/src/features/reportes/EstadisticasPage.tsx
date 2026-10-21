import { ChartColumn } from 'lucide-react'
import { useState } from 'react'

import { tieneAlgunRol, useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioReportes, type FiltrosReporte } from '../../services/reportes'
import type { Conteo } from '../../types/reportes'
import { useAulas } from '../estudiantes/useAulas'
import { hoyIso } from '../organizacion/formato'
import { SelectorAnio } from '../organizacion/SelectorAnio'
import { useAnioElegido } from '../organizacion/useAnioElegido'
import { porcentajeLegible, rangoDelMes } from './formato'

function Fila({ nombre, c }: { nombre: string; c: Conteo }) {
  return (
    <tr>
      <th scope="row" className="px-3 py-2 text-left font-medium text-texto">
        {nombre}
      </th>
      <td className="px-3 py-2 text-right font-semibold">{porcentajeLegible(c.porcentaje)}</td>
      <td className="px-3 py-2 text-right">{c.puntuales}</td>
      <td className="px-3 py-2 text-right">{c.tardanzas}</td>
      <td className="px-3 py-2 text-right">{c.tardanzas_justificadas}</td>
      <td className="px-3 py-2 text-right">{c.faltas}</td>
      <td className="px-3 py-2 text-right">{c.justificadas}</td>
      <td className="px-3 py-2 text-right text-texto-suave">{c.pendientes || '—'}</td>
    </tr>
  )
}

function Tabla({ titulo, filas }: { titulo: string; filas: { nombre: string; c: Conteo }[] }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold text-texto">{titulo}</h2>
      <div className="overflow-x-auto rounded-lg border border-borde bg-superficie">
        <table className="w-full text-sm">
          <thead className="bg-fondo text-xs text-texto-suave uppercase">
            <tr>
              <th scope="col" className="px-3 py-2 text-left font-medium">
                {titulo}
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                % asistencia
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium" title="Puntuales">
                .
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                T
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                U
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                F
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                J
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                Pendientes
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borde">
            {filas.map((f) => (
              <Fila key={f.nombre} nombre={f.nombre} c={f.c} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

/**
 * Estadísticas de asistencia (RF-REP-05/06): conteos y porcentaje por
 * secundaria, grado, aula y estudiante. ADMIN y AUXILIAR; el docente, sus
 * tutorías (lo decide el servidor).
 */
export function EstadisticasPage() {
  const gestiona = tieneAlgunRol(useCuenta().roles, ['ADMIN', 'AUXILIAR'])
  const anios = useAnioElegido()
  const aulas = useAulas(anios.elegido?.id ?? null)
  const inicial = rangoDelMes(hoyIso())
  const [desde, setDesde] = useState(inicial.desde)
  const [hasta, setHasta] = useState(inicial.hasta)
  const [alcance, setAlcance] = useState<FiltrosReporte['alcance']>(
    gestiona ? 'SECUNDARIA' : 'AULA',
  )
  const [aulaId, setAulaId] = useState('')
  const [grado, setGrado] = useState('1')

  const filtros = {
    desde,
    hasta,
    alcance,
    aula_id: alcance === 'AULA' ? aulaId || undefined : undefined,
    grado: alcance === 'GRADO' ? Number(grado) : undefined,
  }
  const listo = Boolean(desde && hasta) && (alcance !== 'AULA' || Boolean(aulaId))
  const datos = useConsulta(`estadisticas:${JSON.stringify(filtros)}`, (senal) =>
    listo ? servicioReportes.estadisticas(filtros, senal) : Promise.resolve(null),
  )
  const e = datos.datos

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <ChartColumn className="size-6" aria-hidden="true" />
          Estadísticas
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          % de asistencia = (puntuales + T + U) ÷ (puntuales + T + U + F). Las faltas justificadas
          (J) no entran. Se suman días, no se promedian porcentajes.
        </p>
      </div>

      <section className="grid gap-3 rounded-lg border border-borde bg-superficie p-4 sm:grid-cols-2 lg:grid-cols-5">
        <SelectorAnio anios={anios.anios} elegido={anios.elegido} alElegir={anios.elegir} />
        <Campo
          etiqueta="Desde"
          type="date"
          value={desde}
          onChange={(ev) => setDesde(ev.target.value)}
        />
        <Campo
          etiqueta="Hasta"
          type="date"
          min={desde}
          value={hasta}
          onChange={(ev) => setHasta(ev.target.value)}
        />
        <Selector
          etiqueta="Alcance"
          value={alcance}
          onChange={(ev) => setAlcance(ev.target.value as FiltrosReporte['alcance'])}
        >
          {gestiona ? <option value="SECUNDARIA">Toda la secundaria</option> : null}
          {gestiona ? <option value="GRADO">Un grado</option> : null}
          <option value="AULA">Un aula (por estudiante)</option>
        </Selector>
        {alcance === 'AULA' ? (
          <Selector etiqueta="Aula" value={aulaId} onChange={(ev) => setAulaId(ev.target.value)}>
            <option value="">Elige un aula</option>
            {aulas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nombre}
              </option>
            ))}
          </Selector>
        ) : alcance === 'GRADO' ? (
          <Selector etiqueta="Grado" value={grado} onChange={(ev) => setGrado(ev.target.value)}>
            {[1, 2, 3, 4, 5].map((g) => (
              <option key={g} value={g}>
                {g}.º grado
              </option>
            ))}
          </Selector>
        ) : null}
      </section>

      {datos.error ? <Aviso tipo="error">{datos.error}</Aviso> : null}
      {listo && datos.cargando && !e ? <Cargando texto="Calculando…" /> : null}
      {e ? (
        <>
          <div className="flex flex-wrap items-end gap-4 rounded-lg border border-borde bg-superficie p-4">
            <div>
              <p className="text-xs text-texto-suave uppercase">Asistencia del periodo</p>
              <p className="text-3xl font-semibold text-texto">
                {porcentajeLegible(e.total.porcentaje)}
              </p>
            </div>
            {e.total.pendientes > 0 ? (
              <Aviso tipo="aviso">
                {e.total.pendientes} día(s) con puntualidad pendiente: no entran hasta
                regularizarse.
              </Aviso>
            ) : null}
          </div>
          {e.alcance === 'SECUNDARIA' && e.grados.length > 1 ? (
            <Tabla
              titulo="Grado"
              filas={e.grados.map((g) => ({ nombre: `${g.grado}.º grado`, c: g }))}
            />
          ) : null}
          {e.aulas.length > 1 ? (
            <Tabla titulo="Aula" filas={e.aulas.map((a) => ({ nombre: a.aula, c: a }))} />
          ) : null}
          {e.estudiantes ? (
            <Tabla
              titulo="Estudiante"
              filas={e.estudiantes.map((s) => ({ nombre: `${s.apellidos}, ${s.nombres}`, c: s }))}
            />
          ) : null}
        </>
      ) : null}
    </div>
  )
}
