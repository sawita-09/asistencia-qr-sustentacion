import {
  ArrowLeftRight,
  ArrowRight,
  Backpack,
  Ban,
  Bell,
  CalendarDays,
  ChartColumn,
  ClipboardPen,
  FileCheck,
  GraduationCap,
  Inbox,
  ListChecks,
  MessageSquareWarning,
  ScanLine,
  Presentation,
  Siren,
  UserCheck,
  Users,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'

import { tieneAlgunRol, useCuenta } from '../../auth/contexto'
import { TarjetaDato } from '../../components/TarjetaDato'
import { plural } from '../../lib/plural'
import { REFRESCO_AUTOMATICO_MS, useConsulta } from '../../hooks/useConsulta'
import { useMisAulas } from '../../hooks/useMisAulas'
import { servicioEstudiantes } from '../../services/estudiantes'
import { servicioAlertas } from '../../services/alertas'
import { servicioCorrecciones } from '../../services/correcciones'
import { servicioMensual } from '../../services/mensual'
import { servicioOrganizacion } from '../../services/organizacion'
import { servicioPersonal } from '../../services/personal'
import { servicioReportes } from '../../services/reportes'
import type { Personal } from '../../types/acceso'
import { estadoDelDia } from '../organizacion/diasDelMes'
import { fechaLegible, hoyIso, instanteLegible } from '../organizacion/formato'
import { porcentajeLegible } from '../reportes/formato'
import { anioPorDefecto } from '../organizacion/useAnioElegido'
import { useMatriculados } from '../estudiantes/useMatriculados'
import { ETIQUETA_ALCANCE } from '../../types/correcciones'
import { resumenFechas } from '../correcciones/reglas'
import { AulasDeHoy } from './AulasDeHoy'
import { CalendarioResumen } from './CalendarioResumen'
import { useAulas } from '../estudiantes/useAulas'
import { COLUMNAS, repartir, type Tarjeta } from './repartir'
import { alMarcarAvisos } from '../avisos/leidos'

const ZONA = 'America/Lima'

function saludo(ahora: Date): string {
  const hora = Number(
    new Intl.DateTimeFormat('es-PE', { hour: 'numeric', hourCycle: 'h23', timeZone: ZONA }).format(
      ahora,
    ),
  )
  if (hora < 12) return 'Buenos días'
  if (hora < 19) return 'Buenas tardes'
  return 'Buenas noches'
}

function fechaDeHoy(ahora: Date): string {
  const texto = new Intl.DateTimeFormat('es-PE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: ZONA,
  }).format(ahora)
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

/** Todo el personal activo (la API entrega de a 100). */
async function personalActivo(senal: AbortSignal): Promise<Personal[]> {
  const filas: Personal[] = []
  for (;;) {
    const pagina = await servicioPersonal.listar(
      { estado: 'ACTIVA', limite: 100, desplazamiento: filas.length },
      senal,
    )
    filas.push(...pagina.filas)
    if (pagina.filas.length === 0 || filas.length >= pagina.total) return filas
  }
}

const cifra = (n: number) => n.toLocaleString('es-PE')

/**
 * Inicio: un resumen con cifras reales del sistema; cada tarjeta lleva a su
 * sección. Cada rol ve solo lo que el servidor le deja consultar (Base §5).
 */
export function InicioPage() {
  const cuenta = useCuenta()
  const [ahora] = useState(() => new Date())
  const hoy = hoyIso(ahora)
  const esAdmin = tieneAlgunRol(cuenta.roles, ['ADMIN'])
  const operaAsistencia = tieneAlgunRol(cuenta.roles, ['ADMIN', 'AUXILIAR'])
  // Al recargar, las tarjetas muestran su última cifra mientras llega la nueva (08-12-2026).
  const recordar = `inicio:${cuenta.id}`

  const anios = useConsulta('inicio:anios', (senal) => servicioOrganizacion.listarAnios(senal), {
    recordar,
  })
  const anio = anioPorDefecto(anios.datos ?? [])

  const matriculados = useMatriculados(anio?.id ?? null, recordar)
  // La docente: su aula de tutoría y las aulas donde solo dicta (05-12-2026).
  const misAulas = useMisAulas()
  const aulas = useAulas(anio?.id ?? null)
  const idsTutoria = misAulas?.tutoria.map((a) => a.id).join(',') ?? ''
  const enTutoria = useConsulta(`inicio:tutoria:${anio?.id ?? ''}:${idsTutoria}`, async (senal) =>
    anio && misAulas && misAulas.tutoria.length
      ? (
          await Promise.all(
            misAulas.tutoria.map((a) =>
              servicioEstudiantes.buscar({ anio_id: anio.id, aula_id: a.id, limite: 1 }, senal),
            ),
          )
        ).reduce((suma, r) => suma + r.total, 0)
      : null,
  )

  const personal = useConsulta(
    `inicio:personal:${esAdmin}`,
    (senal) =>
      esAdmin
        ? personalActivo(senal).then((filas) => ({
            // Solo los conteos: se recuerdan en la pestaña y no deben llevar nombres ni correos.
            DOCENTE: filas.filter((p) => p.roles.includes('DOCENTE')).length,
            AUXILIAR: filas.filter((p) => p.roles.includes('AUXILIAR')).length,
          }))
        : Promise.resolve(null),
    { recordar },
  )
  const contar = (rol: 'DOCENTE' | 'AUXILIAR') =>
    personal.datos ? cifra(personal.datos[rol]) : null

  const asistencia = useConsulta(
    `inicio:asistencia:${operaAsistencia}:${hoy}`,
    (senal) =>
      operaAsistencia
        ? servicioReportes
            .estadisticas({ desde: hoy, hasta: hoy, alcance: 'SECUNDARIA' }, senal)
            // Sin la lista de estudiantes: se recuerda en la pestaña y no debe llevar nombres.
            .then((datos) => ({ ...datos, estudiantes: null }))
        : Promise.resolve(null),
    { refrescarCadaMs: REFRESCO_AUTOMATICO_MS, recordar },
  )

  const calendario = useConsulta(`inicio:calendario:${anio?.id ?? ''}`, (senal) =>
    anio ? servicioOrganizacion.listarCalendario(anio.id, senal) : Promise.resolve([]),
  )
  const avisos = useConsulta('inicio:avisos', (senal) => servicioMensual.avisos(false, senal), {
    refrescarCadaMs: REFRESCO_AUTOMATICO_MS,
  })
  // N-222: al abrir la campana los avisos quedan leídos; aquí dejan de verse como nuevos.
  const recargarAvisos = avisos.recargar
  useEffect(() => alMarcarAvisos(recargarAvisos), [recargarAvisos])
  // N-180: lo que hay que mirar hoy (administrador y auxiliar).
  const suspendidos = useConsulta(
    `inicio:suspendidos:${operaAsistencia}:${hoy}`,
    (senal) =>
      operaAsistencia
        ? servicioCorrecciones
            .suspensionesVigentes(hoy, senal)
            .then((datos) => ({ total: datos.total }))
        : Promise.resolve(null),
    { refrescarCadaMs: REFRESCO_AUTOMATICO_MS, recordar },
  )
  const casos = useConsulta(
    `inicio:casos:${operaAsistencia}`,
    (senal) =>
      operaAsistencia
        ? servicioCorrecciones
            .casos({ estado: 'ABIERTO', limite: 1, desplazamiento: 0 }, senal)
            .then((datos) => ({ abiertos: datos.abiertos }))
        : Promise.resolve(null),
    { refrescarCadaMs: REFRESCO_AUTOMATICO_MS, recordar },
  )
  // N-205: alertas de asistencia abiertas (solo si hay alguna).
  const alertas = useConsulta(
    `inicio:alertas:${operaAsistencia}`,
    (senal) =>
      operaAsistencia
        ? servicioAlertas
            .listar({ estado: 'ABIERTA', limite: 1, desplazamiento: 0 }, senal)
            .then((datos) => ({ abiertas: datos.abiertas }))
        : Promise.resolve(null),
    { refrescarCadaMs: REFRESCO_AUTOMATICO_MS, recordar },
  )
  const justificaciones = useConsulta(
    `inicio:justificaciones:${operaAsistencia}`,
    (senal) =>
      operaAsistencia
        ? servicioCorrecciones.justificacionesRecientes(
            { estado: 'ACTIVA', limite: 5, desplazamiento: 0 },
            senal,
          )
        : Promise.resolve(null),
    { refrescarCadaMs: REFRESCO_AUTOMATICO_MS },
  )

  const sinDato = (error: string | null) => (error ? '—' : null)
  // Cuántos llegaron hoy en cada aula (los que tienen ingreso, puntual o tarde).
  const llegaronPorAula = asistencia.datos
    ? new Map(
        asistencia.datos.aulas.map((a) => [
          a.aula_id,
          a.puntuales + a.tardanzas + a.tardanzas_justificadas,
        ]),
      )
    : undefined
  const porcentaje = asistencia.datos?.total.porcentaje
  const conteoHoy = asistencia.datos?.total
  // W4: antes del primer registro el porcentaje es nulo; que hoy sea un día de clases lo dice el
  // calendario, y «sin registrar» son los matriculados que aún no tienen estado hoy (los
  // «pendientes» de las estadísticas son otra cosa: presencias sin hora, RF-COR-03).
  const hoyLectivo = anio
    ? ['LECTIVO', 'JORNADA_ESPECIAL', 'INTERRUPCION'].includes(
        estadoDelDia(hoy, anio, calendario.datos ?? [], { tipo: 'INSTITUCION' }).estado,
      )
    : false
  const registradosHoy = conteoHoy
    ? conteoHoy.puntuales +
      conteoHoy.tardanzas +
      conteoHoy.tardanzas_justificadas +
      conteoHoy.faltas +
      conteoHoy.justificadas +
      conteoHoy.pendientes
    : 0
  const sinRegistrarHoy = Math.max(0, (matriculados.total ?? 0) - registradosHoy)
  // Las faltas nacen al cerrar el día: antes, el porcentaje solo cuenta a quienes llegaron y da
  // «100,0 %» con media aula sin registrar. Mientras falte cerrar, se dice cuántos llegaron.
  const hoySinCerrar = (asistencia.datos?.dias_sin_cerrar ?? 0) > 0
  const llegaronHoy = conteoHoy
    ? conteoHoy.puntuales + conteoHoy.tardanzas + conteoHoy.tardanzas_justificadas
    : 0

  const tarjetas: Tarjeta[] = [
    {
      clave: 'matriculados',
      nodo: (
        <TarjetaDato
          titulo={operaAsistencia ? 'Estudiantes matriculados' : 'Estudiantes de tus aulas'}
          Icono={Users}
          ruta="/estudiantes"
          destacada
          valor={
            matriculados.total !== null
              ? cifra(matriculados.total)
              : sinDato(matriculados.error ?? anios.error)
          }
          detalle={
            anio
              ? `Año escolar ${anio.anio}${
                  matriculados.detalle ? ` · ${matriculados.detalle}` : ''
                }`
              : anios.datos
                ? 'Aún no hay un año escolar registrado.'
                : undefined
          }
        />
      ),
    },
  ]
  if (!operaAsistencia && misAulas) {
    // En vez de «Estudiantes de tus aulas»: qué aula es su tutoría y dónde solo dicta.
    const { tutoria, curso } = misAulas
    tarjetas.splice(
      0,
      1,
      {
        clave: 'tutoria',
        nodo: (
          <TarjetaDato
            titulo="Mi tutoría"
            Icono={Users}
            destacada
            ruta={tutoria.length ? `/estudiantes?aula=${tutoria[0]!.id}` : undefined}
            valor={tutoria.length ? tutoria.map((a) => a.nombre).join(' y ') : 'Ninguna'}
            detalle={
              tutoria.length
                ? `${enTutoria.datos !== null && enTutoria.datos !== undefined ? `${plural(enTutoria.datos, 'estudiante', 'estudiantes')} · ` : ''}Ves su asistencia de todo el año, su calendario y sus alertas`
                : 'Este año no tienes un aula de tutoría.'
            }
          />
        ),
      },
      {
        clave: 'curso',
        nodo: (
          <TarjetaDato
            titulo="Aulas donde dictas"
            Icono={Presentation}
            ruta={
              curso.length === 1
                ? `/asistencia/relacion?aula=${curso[0]!.id}`
                : curso.length
                  ? '/asistencia/relacion'
                  : undefined
            }
            valor={curso.length ? curso.map((a) => a.nombre).join(', ') : 'Ninguna'}
            detalle={
              curso.length
                ? 'Solo ves la asistencia de hoy, en «Asistencia del día»'
                : 'No tienes aulas solo de curso este año.'
            }
          />
        ),
      },
    )
  }
  if (esAdmin) {
    tarjetas.push(
      {
        clave: 'docentes',
        nodo: (
          <TarjetaDato
            titulo="Docentes registrados"
            Icono={GraduationCap}
            ruta="/personal?rol=DOCENTE&estado=ACTIVA"
            valor={contar('DOCENTE') ?? sinDato(personal.error)}
            detalle="Cuentas activas con rol docente"
          />
        ),
      },
      {
        clave: 'auxiliares',
        nodo: (
          <TarjetaDato
            titulo="Auxiliares registrados"
            Icono={UserCheck}
            ruta="/personal?rol=AUXILIAR&estado=ACTIVA"
            valor={contar('AUXILIAR') ?? sinDato(personal.error)}
            detalle="Cuentas activas con rol auxiliar"
          />
        ),
      },
    )
  }
  if (operaAsistencia) {
    tarjetas.push(
      {
        clave: 'asistencia',
        nodo: (
          <TarjetaDato
            titulo="Asistencia de hoy"
            Icono={ChartColumn}
            ruta="/reportes/estadisticas"
            valor={
              asistencia.datos
                ? porcentaje === null || porcentaje === undefined
                  ? '—'
                  : hoySinCerrar
                    ? matriculados.total
                      ? `${cifra(llegaronHoy)} de ${cifra(matriculados.total)}`
                      : cifra(llegaronHoy)
                    : porcentajeLegible(porcentaje)
                : sinDato(asistencia.error)
            }
            detalle={
              conteoHoy
                ? porcentaje === null
                  ? hoyLectivo && (matriculados.total ?? 0) > 0
                    ? `Aún sin registros · ${cifra(sinRegistrarHoy)} sin registrar`
                    : 'Hoy no hay clases que evaluar.'
                  : `${hoySinCerrar ? 'Llegaron hasta ahora · ' : ''}${plural(
                      conteoHoy.puntuales,
                      'puntual',
                      'puntuales',
                    )} · ${plural(conteoHoy.tardanzas, 'tardanza', 'tardanzas')} · ${cifra(
                      sinRegistrarHoy,
                    )} sin registrar${hoySinCerrar ? '. El porcentaje sale al cerrar el día.' : ''}`
                : undefined
            }
          />
        ),
      },
      {
        clave: 'suspendidos',
        nodo: (
          <div data-ayuda="pantalla:inicio:revisar" className="grid">
            <TarjetaDato
              titulo="Suspendidos hoy"
              Icono={Ban}
              ruta="/asistencia/suspensiones"
              valor={
                suspendidos.datos ? cifra(suspendidos.datos.total) : sinDato(suspendidos.error)
              }
              detalle="Suspensiones que rigen hoy"
            />
          </div>
        ),
      },
    )
    if (casos.datos && casos.datos.abiertos > 0) {
      tarjetas.push({
        clave: 'casos',
        nodo: (
          <TarjetaDato
            titulo="Casos por revisar"
            Icono={Inbox}
            ruta="/asistencia/casos"
            valor={cifra(casos.datos.abiertos)}
            detalle="Casos que una persona debe revisar"
          />
        ),
      })
    }
    if (alertas.datos && alertas.datos.abiertas > 0) {
      tarjetas.push({
        clave: 'alertas',
        nodo: (
          <TarjetaDato
            titulo="Alertas de asistencia"
            Icono={Siren}
            ruta="/asistencia/alertas"
            valor={cifra(alertas.datos.abiertas)}
            detalle="Patrones de faltas o tardanzas que conviene revisar"
          />
        ),
      })
    }
  }

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-texto" data-ayuda="pantalla:inicio:saludo">
            {saludo(ahora)}, {cuenta.nombres}
          </h1>
          <p className="mt-1 text-sm text-texto-suave">
            Esto es lo que registra hoy el sistema de asistencia de la I. E. «Alfonso Ugarte».
          </p>
        </div>
        <p className="inline-flex items-center gap-2 self-start rounded-lg border border-borde bg-superficie px-3 py-2 text-sm font-medium text-texto">
          <CalendarDays className="size-4 text-primario" aria-hidden="true" />
          {fechaDeHoy(ahora)}
        </p>
      </div>

      {/* Una sola grilla para todas las tarjetas (antes «Alertas» iba aparte, en 4 columnas, y
          quedaba sola y más ancha que las demás; prueba de la responsable, 05-12-2026). */}
      <section
        aria-label="Resumen"
        data-ayuda="pantalla:inicio:resumen"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-12"
      >
        {repartir(tarjetas).map(({ clave, nodo, columnas }) => (
          <div key={clave} className={`grid ${COLUMNAS[columnas]}`}>
            {nodo}
          </div>
        ))}
      </section>

      <AulasDeHoy aulas={aulas} llegaron={llegaronPorAula} misAulas={misAulas} />

      <AccesosRapidos
        accesos={operaAsistencia ? ACCESOS_AUXILIAR : accesosDocente(misAulas?.tutoria[0] ?? null)}
      />

      {/* Calendario en 2/3 y avisos en 1/3: los mismos bordes que las tarjetas de arriba. El
          calendario toma el alto de la fila y sus días crecen para llenarlo (CalendarioResumen). */}
      <div className="grid gap-4 lg:grid-cols-3 lg:[&>*:first-child]:col-span-2">
        {anio && calendario.datos ? (
          <CalendarioResumen
            anio={anio}
            excepciones={calendario.datos.filter((e) => e.anio_id === anio.id)}
            ruta={operaAsistencia ? '/organizacion/calendario' : undefined}
          />
        ) : null}
        {anio && calendario.datos ? null : <div className="hidden lg:block" />}
        <div className="flex flex-col gap-4">
          <section
            aria-labelledby="titulo-avisos-inicio"
            data-ayuda="pantalla:inicio:avisos"
            className="flex flex-col gap-3 rounded-xl border border-borde bg-superficie p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                id="titulo-avisos-inicio"
                className="flex items-center gap-2 text-base font-semibold text-texto"
              >
                <Bell className="size-4 text-primario" aria-hidden="true" />
                Últimos avisos
              </h2>
              <Link
                to="/avisos"
                className="rounded text-sm font-semibold text-primario hover:underline"
              >
                Ver todos
              </Link>
            </div>
            {avisos.error ? <p className="text-sm text-peligro">{avisos.error}</p> : null}
            {!avisos.datos && !avisos.error ? (
              <p className="text-sm text-texto-suave">Cargando avisos…</p>
            ) : null}
            {avisos.datos && avisos.datos.avisos.length === 0 ? (
              <p className="rounded-lg bg-fondo p-4 text-sm text-texto-suave">
                No tienes avisos. Aquí aparecerán, por ejemplo, los cierres de mes.
              </p>
            ) : null}
            {avisos.datos && avisos.datos.avisos.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {avisos.datos.avisos.slice(0, 4).map((a) => (
                  <li
                    key={a.id}
                    className={`rounded-lg border p-3 text-sm ${
                      a.leido_en ? 'border-borde' : 'border-primario/40 bg-primario-suave'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p className={a.leido_en ? 'text-texto' : 'font-semibold text-texto'}>
                        {a.titulo}
                      </p>
                      {a.leido_en ? null : (
                        <span className="shrink-0 rounded bg-primario px-1.5 py-0.5 text-[11px] font-semibold text-sobre-primario">
                          Nuevo
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-texto-suave">{instanteLegible(a.creado_en)}</p>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          {operaAsistencia ? (
            <section
              aria-labelledby="titulo-justificaciones-inicio"
              className="flex flex-col gap-3 rounded-xl border border-borde bg-superficie p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h2
                  id="titulo-justificaciones-inicio"
                  className="flex items-center gap-2 text-base font-semibold text-texto"
                >
                  <FileCheck className="size-4 text-primario" aria-hidden="true" />
                  Últimas justificaciones
                </h2>
                <Link
                  to="/asistencia/justificaciones"
                  className="rounded text-sm font-semibold text-primario hover:underline"
                >
                  Ver todas
                </Link>
              </div>
              {justificaciones.error ? (
                <p className="text-sm text-peligro">{justificaciones.error}</p>
              ) : null}
              {!justificaciones.datos && !justificaciones.error ? (
                <p className="text-sm text-texto-suave">Cargando justificaciones…</p>
              ) : null}
              {justificaciones.datos && justificaciones.datos.filas.length === 0 ? (
                <p className="rounded-lg bg-fondo p-4 text-sm text-texto-suave">
                  No hay justificaciones vigentes registradas.
                </p>
              ) : null}
              {justificaciones.datos && justificaciones.datos.filas.length > 0 ? (
                <ul className="divide-y divide-borde text-sm">
                  {justificaciones.datos.filas.map((j) => (
                    <li
                      key={j.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2"
                    >
                      <span>
                        <Link
                          to={`/estudiantes/${j.estudiante.id}`}
                          className="font-medium text-primario hover:underline"
                        >
                          {j.estudiante.apellidos}, {j.estudiante.nombres}
                        </Link>
                        <span className="text-texto-suave">
                          {j.estudiante.aula ? ` · ${j.estudiante.aula}` : ''} ·{' '}
                          {ETIQUETA_ALCANCE[j.alcance]} · {resumenFechas(j.fechas, fechaLegible)}
                        </span>
                      </span>
                      <span className="text-xs text-texto-suave">
                        {instanteLegible(j.creada_en)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}
        </div>
      </div>
    </div>
  )
}

type Acceso = { ruta: string; titulo: string; detalle: string; Icono: typeof Ban }

const ACCESOS_AUXILIAR: readonly Acceso[] = [
  {
    ruta: '/asistencia/escaner',
    titulo: 'Escáner',
    detalle: 'Registrar ingreso o salida',
    Icono: ScanLine,
  },
  {
    ruta: '/asistencia/manual',
    titulo: 'Registro manual',
    detalle: 'Registrar asistencia',
    Icono: ClipboardPen,
  },
  {
    ruta: '/asistencia/movimientos',
    titulo: 'Salidas y regresos',
    detalle: 'Salidas, retornos y permanencias',
    Icono: ArrowLeftRight,
  },
]

const ACCESOS_DOCENTE: readonly Acceso[] = [
  {
    ruta: '/asistencia/relacion',
    titulo: 'Asistencia del día',
    detalle: 'La asistencia de hoy de tus aulas',
    Icono: ListChecks,
  },
  {
    ruta: '/incidencias',
    titulo: 'Incidencias',
    detalle: 'Reportar una situación a los auxiliares',
    Icono: MessageSquareWarning,
  },
  { ruta: '/estudiantes', titulo: 'Estudiantes', detalle: 'Fichas de tus aulas', Icono: Backpack },
]

/** Con tutoría, «Estudiantes» pasa a «Mi tutoría»: abre la lista ya filtrada por su aula. */
function accesosDocente(tutoria: { id: string; nombre: string } | null): readonly Acceso[] {
  if (!tutoria) return ACCESOS_DOCENTE
  return ACCESOS_DOCENTE.map((a) =>
    a.ruta === '/estudiantes'
      ? {
          ...a,
          ruta: `/estudiantes?aula=${tutoria.id}`,
          titulo: 'Mi tutoría',
          detalle: `Las fichas de tus estudiantes de ${tutoria.nombre}`,
        }
      : a,
  )
}

/** Accesos rápidos de la maqueta de la usuaria (10-11-2026): lo que más se usa cada día. */
function AccesosRapidos({ accesos }: { accesos: readonly Acceso[] }) {
  return (
    <section aria-labelledby="titulo-accesos" className="flex flex-col gap-3">
      <h2 id="titulo-accesos" className="text-base font-semibold text-texto">
        Accesos rápidos
      </h2>
      <ul className="grid gap-4 sm:grid-cols-3">
        {accesos.map(({ ruta, titulo, detalle, Icono }) => (
          <li key={ruta} className="grid">
            <Link
              to={ruta}
              className="flex h-full items-center gap-3 rounded-xl border border-borde bg-superficie p-4 hover:border-primario hover:bg-primario-suave/40"
            >
              <span
                aria-hidden="true"
                className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-primario-suave text-primario"
              >
                <Icono className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-texto">{titulo}</span>
                <span className="block text-xs text-texto-suave">{detalle}</span>
              </span>
              <ArrowRight className="size-4 shrink-0 text-texto-suave" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
