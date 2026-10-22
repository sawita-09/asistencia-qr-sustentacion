import { ChartColumn, CircleCheck, CircleX, Clock } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { tieneAlgunRol, useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Selector } from '../../components/Selector'
import { TarjetaDato } from '../../components/TarjetaDato'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioReportes, type FiltrosReporte } from '../../services/reportes'
import type { Conteo } from '../../types/reportes'
import { useAulas } from '../estudiantes/useAulas'
import { fechaLegible, hoyIso } from '../organizacion/formato'
import { SelectorAnio } from '../organizacion/SelectorAnio'
import { useAnioElegido } from '../organizacion/useAnioElegido'
import { porcentajeLegible, rangoDelMes } from './formato'
import { BarrasPorcentaje, DonaAsistencia, type FilaBarra } from './graficos'

function Fila({ nombre, ruta, c }: { nombre: string; ruta?: string; c: Conteo }) {
  return (
    <tr className="hover:bg-fondo/60">
      <th scope="row" className="px-4 py-2.5 text-left font-medium text-texto">
        {ruta ? (
          <Link to={ruta} className="hover:text-primario hover:underline">
            {nombre}
          </Link>
        ) : (
          nombre
        )}
      </th>
      <td className="px-3 py-2.5 text-right font-semibold">{porcentajeLegible(c.porcentaje)}</td>
      <td className="px-3 py-2.5 text-right">{c.puntuales}</td>
      <td className="px-3 py-2.5 text-right">{c.tardanzas}</td>
      <td className="px-3 py-2.5 text-right">{c.tardanzas_justificadas}</td>
      <td className="px-3 py-2.5 text-right">{c.faltas}</td>
      <td className="px-3 py-2.5 text-right">{c.justificadas}</td>
      <td className="px-4 py-2.5 text-right text-texto-suave">{c.pendientes || '—'}</td>
    </tr>
  )
}

function Tabla({
  titulo,
  columna,
  filas,
}: {
  titulo: string
  columna: string
  filas: { nombre: string; ruta?: string; c: Conteo }[]
}) {
  return (
    <section
      className="overflow-hidden rounded-xl border border-borde bg-superficie"
      aria-label={titulo}
    >
      <h2 className="px-4 pt-4 pb-3 text-base font-semibold text-texto">{titulo}</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-fondo text-xs text-texto-suave uppercase">
            <tr>
              <th scope="col" className="px-4 py-2 text-left font-medium">
                {columna}
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                % asistencia
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium" title="Puntuales">
                .
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium" title="Tardanzas">
                T
              </th>
              <th
                scope="col"
                className="px-3 py-2 text-right font-medium"
                title="Tardanzas justificadas"
              >
                U
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium" title="Faltas">
                F
              </th>
              <th
                scope="col"
                className="px-3 py-2 text-right font-medium"
                title="Faltas justificadas"
              >
                J
              </th>
              <th scope="col" className="px-4 py-2 text-right font-medium">
                Pendientes
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borde">
            {filas.map((f) => (
              <Fila key={f.nombre} nombre={f.nombre} ruta={f.ruta} c={f.c} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function Panel({
  titulo,
  subtitulo,
  children,
}: {
  titulo: string
  subtitulo: string
  children: React.ReactNode
}) {
  return (
    <section
      className="flex flex-col gap-4 rounded-xl border border-borde bg-superficie p-4 md:p-5"
      aria-label={titulo}
    >
      <div>
        <h2 className="text-base font-semibold text-texto">{titulo}</h2>
        <p className="text-xs text-texto-suave">{subtitulo}</p>
      </div>
      {children}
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

  const periodo = `Del ${fechaLegible(desde)} al ${fechaLegible(hasta)}`
  // Barras: los grados en toda la secundaria; las aulas en un grado; los estudiantes en un aula.
  const barras: { titulo: string; filas: FilaBarra[] } | null = !e
    ? null
    : e.alcance === 'SECUNDARIA'
      ? {
          titulo: 'Asistencia por grado',
          filas: e.grados.map((g) => ({
            clave: String(g.grado),
            nombre: `${g.grado}.º grado`,
            porcentaje: g.porcentaje,
          })),
        }
      : e.alcance === 'GRADO'
        ? {
            titulo: 'Asistencia por aula',
            filas: e.aulas.map((a) => ({
              clave: a.aula_id,
              nombre: a.aula,
              porcentaje: a.porcentaje,
            })),
          }
        : {
            titulo: 'Asistencia por estudiante',
            filas: (e.estudiantes ?? []).map((s) => ({
              clave: s.estudiante_id,
              nombre: `${s.apellidos}, ${s.nombres}`,
              porcentaje: s.porcentaje,
              ruta: `/estudiantes/${s.estudiante_id}`,
            })),
          }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <ChartColumn className="size-6" aria-hidden="true" />
          Estadísticas
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Asistencia de la secundaria por periodo: toda la institución, un grado o un aula.
        </p>
      </div>

      <section
        aria-label="Filtros"
        className="grid gap-3 rounded-xl border border-borde bg-superficie p-4 sm:grid-cols-2 lg:grid-cols-5"
      >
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
      {!listo ? (
        <p className="rounded-xl border border-dashed border-borde bg-superficie p-8 text-center text-sm text-texto-suave">
          Elige un aula para ver sus estadísticas.
        </p>
      ) : null}
      {listo && datos.cargando && !e ? <Cargando texto="Calculando…" /> : null}
      {e ? (
        <>
          <section
            aria-label="Resumen del periodo"
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            <TarjetaDato
              titulo="Asistencia del periodo"
              Icono={ChartColumn}
              destacada
              valor={e.total.porcentaje === null ? '—' : porcentajeLegible(e.total.porcentaje)}
              detalle={e.total.porcentaje === null ? 'Sin días evaluables en el periodo' : periodo}
            />
            <TarjetaDato
              titulo="Puntuales"
              Icono={CircleCheck}
              valor={e.total.puntuales.toLocaleString('es-PE')}
              detalle="Registros puntuales en el periodo"
            />
            <TarjetaDato
              titulo="Tardanzas"
              Icono={Clock}
              valor={(e.total.tardanzas + e.total.tardanzas_justificadas).toLocaleString('es-PE')}
              detalle={`${e.total.tardanzas_justificadas} justificada(s) (U)`}
            />
            <TarjetaDato
              titulo="Faltas"
              Icono={CircleX}
              valor={e.total.faltas.toLocaleString('es-PE')}
              detalle={`Además, ${e.total.justificadas} falta(s) justificada(s) (J)`}
            />
          </section>

          {e.total.pendientes > 0 ? (
            <Aviso tipo="aviso">
              {e.total.pendientes} día(s) con puntualidad pendiente: no entran hasta regularizarse.
            </Aviso>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
            {barras ? (
              <Panel
                titulo={barras.titulo}
                subtitulo={`% de asistencia · ${periodo.toLowerCase()}`}
              >
                {barras.filas.length > 0 ? (
                  <BarrasPorcentaje filas={barras.filas} />
                ) : (
                  <p className="text-sm text-texto-suave">Sin datos en el periodo.</p>
                )}
              </Panel>
            ) : null}
            <Panel
              titulo="Distribución de registros"
              subtitulo="Cada día de cada estudiante cuenta una vez"
            >
              <DonaAsistencia conteo={e.total} />
            </Panel>
          </div>

          {e.alcance === 'SECUNDARIA' && e.grados.length > 1 ? (
            <Tabla
              titulo="Resumen comparativo por grado"
              columna="Grado"
              filas={e.grados.map((g) => ({ nombre: `${g.grado}.º grado`, c: g }))}
            />
          ) : null}
          {e.aulas.length > 1 ? (
            <Tabla
              titulo="Resumen comparativo por aula"
              columna="Aula"
              filas={e.aulas.map((a) => ({ nombre: a.aula, c: a }))}
            />
          ) : null}
          {e.estudiantes ? (
            <Tabla
              titulo="Detalle por estudiante"
              columna="Estudiante"
              filas={e.estudiantes.map((s) => ({
                nombre: `${s.apellidos}, ${s.nombres}`,
                ruta: `/estudiantes/${s.estudiante_id}`,
                c: s,
              }))}
            />
          ) : null}

          <p className="text-xs text-texto-suave">
            % de asistencia = (puntuales + T + U) ÷ (puntuales + T + U + F). Las faltas justificadas
            (J) no entran. Se suman días, no se promedian porcentajes.
          </p>
        </>
      ) : null}
    </div>
  )
}
