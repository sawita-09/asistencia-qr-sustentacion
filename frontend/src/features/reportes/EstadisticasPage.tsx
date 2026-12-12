import {
  ChartColumn,
  ChevronRight,
  CircleCheck,
  CircleX,
  Clock,
  TriangleAlert,
  Trophy,
} from 'lucide-react'
import { Link, useSearchParams } from 'react-router'

import { tieneAlgunRol, useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { TarjetaDato } from '../../components/TarjetaDato'
import { useConsulta } from '../../hooks/useConsulta'
import { plural } from '../../lib/plural'
import { servicioReportes, type FiltrosReporte } from '../../services/reportes'
import { servicioEstudiantes } from '../../services/estudiantes'
import type { EstudianteResumen } from '../../types/estudiantes'
import type { Conteo, Estadisticas } from '../../types/reportes'
import { useAulas } from '../estudiantes/useAulas'
import { fechaLegible, hoyIso } from '../organizacion/formato'
import { SelectorAnio } from '../organizacion/SelectorAnio'
import { useAnioElegido } from '../organizacion/useAnioElegido'
import { porcentajeLegible, rangoDelMes } from './formato'
import { CuadroEstudiantes, DestacadosPorGrupo } from './Destacados'
import {
  type ConRegistro,
  type Grupo,
  masFaltas,
  sinFaltas,
  useEstudiantesDeAulas,
} from './rankings'
import { BarrasPorcentaje, DonaAsistencia, type FilaBarra } from './graficos'
import { BotonesAula } from '../../components/BotonesAula'
import { useMisAulas } from '../../hooks/useMisAulas'
import { leerValorAula } from '../../lib/filtroAula'

function Fila({ nombre, ruta, c }: { nombre: string; ruta?: string; c: Conteo | null }) {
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
      {c === null ? (
        <td colSpan={7} className="px-4 py-2.5 text-right text-texto-suave">
          Sin registro en el periodo
        </td>
      ) : (
        <>
          <td className="px-3 py-2.5 text-right font-semibold">
            {porcentajeLegible(c.porcentaje)}
          </td>
          <td className="px-3 py-2.5 text-right">{c.puntuales}</td>
          <td className="px-3 py-2.5 text-right">{c.tardanzas}</td>
          <td className="px-3 py-2.5 text-right">{c.tardanzas_justificadas}</td>
          <td className="px-3 py-2.5 text-right">{c.faltas}</td>
          <td className="px-3 py-2.5 text-right">{c.justificadas}</td>
          <td className="px-4 py-2.5 text-right text-texto-suave">{c.pendientes || '—'}</td>
        </>
      )}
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
  filas: { clave: string; nombre: string; ruta?: string; c: Conteo | null }[]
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
              <Fila key={f.clave} nombre={f.nombre} ruta={f.ruta} c={f.c} />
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

type FilaRelacion = { id: string; nombre: string; conteo: Conteo | null }

/** Une el padrón del aula con sus estadísticas, en orden alfabético (apellidos, nombres). */
function relacionDelAula(
  estadisticas: NonNullable<Estadisticas['estudiantes']>,
  padron: EstudianteResumen[],
): FilaRelacion[] {
  const filas = new Map<string, FilaRelacion & { orden: string }>()
  for (const p of padron) {
    filas.set(p.id, {
      id: p.id,
      nombre: `${p.apellidos}, ${p.nombres}`,
      orden: `${p.apellidos} ${p.nombres}`,
      conteo: null,
    })
  }
  // También quien tuvo registros en el periodo aunque ya no esté en el aula.
  for (const s of estadisticas) {
    filas.set(s.estudiante_id, {
      id: s.estudiante_id,
      nombre: `${s.apellidos}, ${s.nombres}`,
      orden: `${s.apellidos} ${s.nombres}`,
      conteo: s,
    })
  }
  return [...filas.values()]
    .sort((a, b) => a.orden.localeCompare(b.orden, 'es', { sensitivity: 'base' }))
    .map(({ orden: _orden, ...fila }) => fila)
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
  const misAulas = useMisAulas()
  // Los filtros viven en la dirección: cada nivel (secundaria › grado › aula) tiene la suya
  // y «Atrás» vuelve al anterior.
  const [parametros, setParametros] = useSearchParams()
  const inicial = rangoDelMes(hoyIso())
  const desde = parametros.get('desde') ?? inicial.desde
  const hasta = parametros.get('hasta') ?? inicial.hasta
  const pedido = parametros.get('alcance')
  const alcance: FiltrosReporte['alcance'] = !gestiona
    ? 'AULA'
    : pedido === 'GRADO' || pedido === 'AULA'
      ? pedido
      : 'SECUNDARIA'
  const aulaId = parametros.get('aula') ?? ''
  const grado = parametros.get('grado') ?? '1'

  function con(cambios: Record<string, string>): URLSearchParams {
    const nuevos = new URLSearchParams({ desde, hasta, alcance, grado, aula: aulaId })
    for (const [clave, valor] of Object.entries(cambios)) nuevos.set(clave, valor)
    if (nuevos.get('alcance') !== 'GRADO') nuevos.delete('grado')
    if (nuevos.get('alcance') !== 'AULA') nuevos.delete('aula')
    return nuevos
  }
  const enlace = (cambios: Record<string, string>) => `?${con(cambios).toString()}`
  const cambiar = (cambios: Record<string, string>) =>
    setParametros(con(cambios), { replace: true })
  const aulaElegida = aulas.find((a) => a.id === aulaId)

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
  // Solo datos del periodo y alcance pedidos: mientras carga (Render puede tardar en
  // despertar) o si falla, no se muestran los anteriores con las fechas nuevas.
  const e = datos.cargando || datos.error ? null : datos.datos
  // La ficha abre con el mismo periodo.
  const conPeriodo = (id: string) => `/estudiantes/${id}?desde=${desde}&hasta=${hasta}`

  // Relación completa del aula: también quien aún no tiene registros («Sin registro»).
  const hoy = hoyIso()
  const padron = useConsulta(`padron:${alcance}:${aulaId}:${hasta}`, async (senal) => {
    if (alcance !== 'AULA' || !aulaId) return null
    const filas: EstudianteResumen[] = []
    for (;;) {
      const pagina = await servicioEstudiantes.buscar(
        {
          aula_id: aulaId,
          // El aula al cierre del periodo (o hoy); el docente siempre ve la de hoy.
          fecha: gestiona ? (hasta < hoy ? hasta : hoy) : undefined,
          limite: 100,
          desplazamiento: filas.length,
        },
        senal,
      )
      filas.push(...pagina.filas)
      if (pagina.filas.length === 0 || filas.length >= pagina.total) return filas
    }
  })
  const relacion =
    e?.estudiantes && !padron.cargando
      ? relacionDelAula(e.estudiantes, padron.error ? [] : (padron.datos ?? []))
      : null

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
            ruta: enlace({ alcance: 'GRADO', grado: String(g.grado) }),
          })),
        }
      : e.alcance === 'GRADO'
        ? {
            titulo: 'Asistencia por aula',
            filas: e.aulas.map((a) => ({
              clave: a.aula_id,
              nombre: a.aula,
              porcentaje: a.porcentaje,
              ruta: enlace({ alcance: 'AULA', aula: a.aula_id }),
            })),
          }
        : null // En un aula, la relación completa va en «Detalle por estudiante».
  const conRegistro = (relacion ?? []).filter((r): r is ConRegistro => r.conteo !== null)
  const destacados = relacion
    ? { sinFaltas: sinFaltas(conRegistro), masFaltas: masFaltas(conRegistro) }
    : null
  // Grado y secundaria: el detalle por estudiante sale de cada aula.
  const porAula = useEstudiantesDeAulas(
    e && e.alcance !== 'AULA' ? e.aulas : null,
    e?.desde ?? desde,
    e?.hasta ?? hasta,
  )
  const grupos: Grupo[] | null =
    !porAula.datos || porAula.cargando || porAula.error
      ? null
      : alcance === 'GRADO'
        ? porAula.datos.map((d) => ({
            clave: d.aula_id,
            titulo: d.aula,
            estudiantes: d.estudiantes,
          }))
        : [1, 2, 3, 4, 5]
            .map((g) => ({
              clave: String(g),
              titulo: `${g}.º grado`,
              estudiantes: porAula
                .datos!.filter((d) => d.grado === g)
                .flatMap((d) => d.estudiantes),
            }))
            .filter((g) => porAula.datos!.some((d) => d.grado === Number(g.clave)))

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <ChartColumn className="size-6" aria-hidden="true" />
          Estadísticas
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Asistencia de la secundaria por periodo: toda la institución, un grado o un aula.
        </p>
      </div>

      {gestiona ? (
        <nav aria-label="Ruta" className="-mb-2 text-sm">
          <ol className="flex flex-wrap items-center gap-1.5 text-texto-suave">
            <li>
              {alcance === 'SECUNDARIA' ? (
                <span aria-current="page" className="font-semibold text-texto">
                  Toda la secundaria
                </span>
              ) : (
                <Link
                  to={enlace({ alcance: 'SECUNDARIA' })}
                  className="text-primario hover:underline"
                >
                  Toda la secundaria
                </Link>
              )}
            </li>
            {alcance !== 'SECUNDARIA' ? (
              <li className="flex items-center gap-1.5">
                <ChevronRight className="size-4" aria-hidden="true" />
                {alcance === 'GRADO' ? (
                  <span aria-current="page" className="font-semibold text-texto">
                    {grado}.º grado
                  </span>
                ) : aulaElegida ? (
                  <Link
                    to={enlace({ alcance: 'GRADO', grado: String(aulaElegida.grado) })}
                    className="text-primario hover:underline"
                  >
                    {aulaElegida.grado}.º grado
                  </Link>
                ) : (
                  <span>Aula</span>
                )}
              </li>
            ) : null}
            {alcance === 'AULA' && aulaElegida ? (
              <li className="flex items-center gap-1.5">
                <ChevronRight className="size-4" aria-hidden="true" />
                <span aria-current="page" className="font-semibold text-texto">
                  {aulaElegida.nombre}
                </span>
              </li>
            ) : null}
          </ol>
        </nav>
      ) : null}

      <section
        aria-label="Filtros"
        className="grilla-filtros rounded-xl border border-borde bg-superficie p-4"
      >
        <SelectorAnio anios={anios.anios} elegido={anios.elegido} alElegir={anios.elegir} />
        <Campo
          etiqueta="Desde"
          type="date"
          value={desde}
          onChange={(ev) => cambiar({ desde: ev.target.value })}
        />
        <Campo
          etiqueta="Hasta"
          type="date"
          min={desde}
          value={hasta}
          onChange={(ev) => cambiar({ hasta: ev.target.value })}
        />
        {/* También se llega navegando (ruta y tarjetas); el docente elige entre sus aulas. */}
        <div className="col-span-full">
          <BotonesAula
            aulas={aulas}
            valor={
              alcance === 'AULA' ? aulaId && `a:${aulaId}` : alcance === 'GRADO' ? `g:${grado}` : ''
            }
            alCambiar={(valor) => {
              const elegido = leerValorAula(valor)
              // Sin `replace`: «Atrás» vuelve al nivel anterior, como con las tarjetas.
              setParametros(
                con(
                  elegido.aulaId
                    ? { alcance: 'AULA', aula: elegido.aulaId }
                    : elegido.grado
                      ? { alcance: 'GRADO', grado: elegido.grado }
                      : { alcance: 'SECUNDARIA' },
                ),
              )
            }}
            conGrados={gestiona}
            sinTodas={!gestiona}
            misAulas={misAulas}
          />
        </div>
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
              detalle={`${plural(e.total.tardanzas_justificadas, 'justificada', 'justificadas')} (U)`}
            />
            <TarjetaDato
              titulo="Faltas"
              Icono={CircleX}
              valor={e.total.faltas.toLocaleString('es-PE')}
              detalle={`Además, ${plural(e.total.justificadas, 'falta justificada', 'faltas justificadas')} (J)`}
            />
          </section>

          {(e.dias_sin_cerrar ?? 0) > 0 ? (
            <Aviso tipo="aviso">
              {e.dias_sin_cerrar === 1
                ? 'Este periodo incluye 1 día que sigue sin cerrar.'
                : `Este periodo incluye ${e.dias_sin_cerrar} días que siguen sin cerrar.`}{' '}
              En esos días todavía no hay faltas, así que el porcentaje puede bajar cuando se
              cierren.
            </Aviso>
          ) : null}
          {e.total.pendientes > 0 ? (
            <Aviso tipo="aviso">
              {plural(e.total.pendientes, 'día', 'días')} con puntualidad pendiente:{' '}
              {e.total.pendientes === 1 ? 'no entra' : 'no entran'} hasta corregirse.
            </Aviso>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
            {destacados ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <CuadroEstudiantes
                  consulta={`?desde=${desde}&hasta=${hasta}`}
                  titulo="Sin faltas"
                  subtitulo="Ninguna falta en el periodo"
                  Icono={Trophy}
                  tono="exito"
                  filas={destacados.sinFaltas.slice(0, 3).map((r) => ({
                    ...r,
                    dato: plural(r.conteo.puntuales, 'puntual', 'puntuales'),
                  }))}
                  resto={destacados.sinFaltas.length - 3}
                  vacio="Aún nadie completa el periodo sin faltas."
                />
                <CuadroEstudiantes
                  consulta={`?desde=${desde}&hasta=${hasta}`}
                  titulo="Con más faltas"
                  subtitulo="Faltas (F) en el periodo"
                  Icono={TriangleAlert}
                  tono="peligro"
                  filas={destacados.masFaltas.slice(0, 3).map((r) => ({
                    ...r,
                    dato: plural(r.conteo.faltas, 'falta', 'faltas'),
                  }))}
                  resto={0}
                  vacio="Nadie tiene faltas en el periodo."
                />
              </div>
            ) : null}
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

          {e.alcance !== 'AULA' ? (
            <section aria-label="Estudiantes destacados" className="flex flex-col gap-3">
              <h2 className="text-base font-semibold text-texto">Estudiantes destacados</h2>
              {porAula.error ? (
                <Aviso tipo="error">{porAula.error}</Aviso>
              ) : grupos ? (
                <DestacadosPorGrupo
                  consulta={`?desde=${desde}&hasta=${hasta}`}
                  grupos={grupos}
                  porGrupo={e.alcance === 'GRADO' ? 2 : 3}
                  de={e.alcance === 'GRADO' ? 'sección' : 'grado'}
                />
              ) : (
                <Cargando texto="Revisando cada aula…" />
              )}
            </section>
          ) : null}

          {e.alcance === 'GRADO' && e.aulas.length > 0 ? (
            <section aria-label={`Aulas de ${grado}.º grado`} className="flex flex-col gap-3">
              <h2 className="text-base font-semibold text-texto">Aulas de {grado}.º grado</h2>
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {e.aulas.map((a) => (
                  <li key={a.aula_id}>
                    <Link
                      to={enlace({ alcance: 'AULA', aula: a.aula_id })}
                      className="flex h-full flex-col gap-3 rounded-xl border border-borde bg-superficie p-4 transition-shadow hover:shadow-md motion-reduce:transition-none"
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-lg font-semibold text-texto">{a.aula}</span>
                        <span className="inline-flex items-center gap-1 text-sm font-semibold text-primario">
                          Ver estudiantes
                          <ChevronRight className="size-4" aria-hidden="true" />
                        </span>
                      </span>
                      <DonaAsistencia conteo={a} tamano="chico" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {e.alcance === 'SECUNDARIA' && e.grados.length > 1 ? (
            <Tabla
              titulo="Resumen comparativo por grado"
              columna="Grado"
              filas={e.grados.map((g) => ({
                clave: String(g.grado),
                nombre: `${g.grado}.º grado`,
                ruta: enlace({ alcance: 'GRADO', grado: String(g.grado) }),
                c: g,
              }))}
            />
          ) : null}
          {e.alcance === 'GRADO' && e.aulas.length > 1 ? (
            <Tabla
              titulo="Resumen comparativo por aula"
              columna="Aula"
              filas={e.aulas.map((a) => ({
                clave: a.aula_id,
                nombre: a.aula,
                ruta: enlace({ alcance: 'AULA', aula: a.aula_id }),
                c: a,
              }))}
            />
          ) : null}
          {relacion ? (
            <Tabla
              titulo="Detalle por estudiante"
              columna="Estudiante"
              filas={relacion.map((r) => ({
                clave: r.id,
                nombre: r.nombre,
                ruta: conPeriodo(r.id),
                c: r.conteo,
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
