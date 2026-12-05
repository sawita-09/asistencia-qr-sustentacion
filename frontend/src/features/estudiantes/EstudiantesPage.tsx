import {
  ChevronLeft,
  ChevronRight,
  FileUp,
  School,
  Search,
  UserPlus,
  Users,
  UserX,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { tieneAlgunRol, useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { FiltroPorEstado, type OpcionFiltro } from '../../components/FiltroPorEstado'
import { Insignia } from '../../components/Insignia'
import { Selector } from '../../components/Selector'
import { TarjetaDato } from '../../components/TarjetaDato'
import { useConsulta } from '../../hooks/useConsulta'
import { marcaAula, useMisAulas } from '../../hooks/useMisAulas'
import { useMisTutorias } from '../../hooks/useMisTutorias'
import { plural } from '../../lib/plural'
import { servicioEstudiantes } from '../../services/estudiantes'
import {
  type EstudianteResumen,
  type FiltroApoderado,
  type ResultadoEstudiante,
  type ResumenApoderados,
} from '../../types/estudiantes'
import { fechaLegible, hoyIso } from '../organizacion/formato'
import { useAnioElegido } from '../organizacion/useAnioElegido'
import { textoAula } from './aula'
import { DialogoRegistrar } from './DialogoRegistrar'
import { useAulas } from './useAulas'
import { useMatriculados } from './useMatriculados'

const POR_PAGINA = 20

/** N-218: con un aula elegida, cada opción lleva su número (el resumen del servidor). */
function opcionesApoderado(resumen: ResumenApoderados | null | undefined): OpcionFiltro[] {
  return [
    { valor: '', texto: 'Todos' },
    { valor: 'CON', texto: 'Con apoderado', cantidad: resumen?.con },
    { valor: 'SIN', texto: 'Sin apoderado', cantidad: resumen?.sin },
    { valor: 'PENDIENTE', texto: 'Con solicitud pendiente', cantidad: resumen?.pendientes },
  ]
}

/**
 * Búsqueda de estudiantes (RF-EST-04). ADMIN y AUXILIAR ven documento y fecha
 * de nacimiento y pueden registrar; el docente ve solo sus aulas de hoy. Quien
 * resuelve las solicitudes de apoderados (administrador, auxiliar y la tutora en
 * su aula) ve además quién tiene apoderado vinculado y puede filtrar por eso
 * (N-218). El servidor decide qué se devuelve: la interfaz solo se adapta.
 */
export function EstudiantesPage() {
  const misAulas = useMisAulas()
  const cuenta = useCuenta()
  const gestiona = tieneAlgunRol(cuenta.roles, ['ADMIN', 'AUXILIAR'])
  // N-218: mismo ámbito que las solicitudes (N-210). `null` = sin límite de aula.
  const tutorias = useMisTutorias()
  const veApoderados = gestiona || (tutorias?.length ?? 0) > 0
  const anios = useAnioElegido()
  const [texto, setTexto] = useState('')
  const [buscar, setBuscar] = useState('')
  // El asistente (F17) abre la lista ya filtrada: ?aula=<id> o ?grado=<1-5>.
  const [parametros] = useSearchParams()
  const [aulaId, setAulaId] = useState(() => parametros.get('aula') ?? '')
  const [grado, setGrado] = useState(() => {
    const pedido = parametros.get('aula') ? '' : (parametros.get('grado') ?? '')
    return /^[1-5]$/.test(pedido) ? pedido : ''
  })
  const [fecha, setFecha] = useState('')
  const [apoderado, setApoderado] = useState<FiltroApoderado | ''>('')
  const [pagina, setPagina] = useState(0)
  const [registrando, setRegistrando] = useState(false)
  const [registrado, setRegistrado] = useState<ResultadoEstudiante | null>(null)
  const aulas = useAulas(anios.elegido?.id ?? null)

  useEffect(() => {
    const espera = window.setTimeout(() => {
      setBuscar(texto.trim())
      setPagina(0)
    }, 350)
    return () => window.clearTimeout(espera)
  }, [texto])

  // Un aula de un año que no incluye hoy se consulta desde el inicio de ese año.
  const anio = anios.elegido
  const hoy = hoyIso()
  const fechaConsulta =
    fecha || (aulaId && anio && (hoy < anio.inicio || hoy > anio.fin) ? anio.inicio : undefined)
  const filtros = {
    buscar: buscar || undefined,
    aula_id: aulaId || undefined,
    grado: grado ? Number(grado) : undefined,
    fecha: gestiona ? fechaConsulta : undefined,
    apoderado: veApoderados && apoderado ? apoderado : undefined,
    limite: POR_PAGINA,
    desplazamiento: pagina * POR_PAGINA,
  }
  const consulta = useConsulta(JSON.stringify(filtros), (senal) =>
    servicioEstudiantes.buscar(filtros, senal),
  )
  const datos = consulta.datos
  const matriculados = useMatriculados(anio?.id ?? null)
  // «Pendientes de aula»: sin aula vigente en el año (RF-EST-10); solo ADMIN y AUXILIAR.
  const pendientes = useConsulta(`pendientes:${gestiona}:${anio?.id ?? ''}`, (senal) =>
    gestiona && anio
      ? servicioEstudiantes.sinAsignacion({ anio_id: anio.id, limite: 1 }, senal)
      : Promise.resolve(null),
  )
  const grados = new Set(aulas.map((a) => a.grado)).size
  const desde = datos && datos.total > 0 ? datos.desplazamiento + 1 : 0
  const hasta = datos ? datos.desplazamiento + datos.filas.length : 0

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-texto">Estudiantes</h1>
          <p className="mt-1 text-sm text-texto-suave">
            {gestiona
              ? 'Cada estudiante tiene un ID propio que no cambia con el aula, el año ni el documento.'
              : 'Estudiantes de tus aulas asignadas.'}
          </p>
        </div>
        {gestiona ? (
          <div className="flex flex-wrap gap-2" data-ayuda="pantalla:estudiantes:acciones">
            <Link
              to="/estudiantes/sin-aula"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-borde bg-superficie px-4 text-sm font-medium text-texto hover:bg-fondo"
            >
              <UserX className="size-4" aria-hidden="true" />
              Sin aula
            </Link>
            <Link
              to="/estudiantes/importar"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-borde bg-superficie px-4 text-sm font-medium text-texto hover:bg-fondo"
            >
              <FileUp className="size-4" aria-hidden="true" />
              Importar nómina
            </Link>
            <Boton onClick={() => setRegistrando(true)} disabled={!anio}>
              <UserPlus className="size-4" aria-hidden="true" />
              Registrar estudiante
            </Boton>
          </div>
        ) : null}
      </div>

      {anio ? (
        <section
          aria-label="Resumen del año"
          data-ayuda="pantalla:estudiantes:resumen"
          className={`grid gap-4 sm:grid-cols-2 ${gestiona ? 'lg:grid-cols-3' : ''}`}
        >
          <TarjetaDato
            titulo={gestiona ? 'Estudiantes matriculados' : 'Estudiantes de tus aulas'}
            Icono={Users}
            destacada
            valor={matriculados.total ?? (matriculados.error ? '—' : null)}
            detalle={matriculados.detalle ?? `Año escolar ${anio.anio}`}
          />
          {gestiona ? (
            <TarjetaDato
              titulo="Pendientes de aula"
              Icono={UserX}
              ruta="/estudiantes/sin-aula"
              valor={pendientes.datos?.total ?? (pendientes.error ? '—' : null)}
              detalle="Sin aula vigente en el año: asignar o revisar"
            />
          ) : null}
          <TarjetaDato
            titulo={`Aulas del año ${anio.anio}`}
            Icono={School}
            valor={aulas.length}
            detalle={`${plural(grados, 'grado', 'grados')} · solo secundaria`}
          />
        </section>
      ) : null}

      {registrado ? (
        <div className="flex flex-col gap-2">
          <Aviso tipo="exito">
            Se registró a {registrado.estudiante.nombres} {registrado.estudiante.apellidos} con el
            ID {registrado.estudiante.codigo}.{' '}
            <Link className="font-medium underline" to={`/estudiantes/${registrado.estudiante.id}`}>
              Ver ficha
            </Link>
          </Aviso>
          {registrado.advertencias.map((advertencia) => (
            <Aviso key={advertencia.codigo} tipo="aviso">
              {advertencia.mensaje}
            </Aviso>
          ))}
        </div>
      ) : null}

      <section
        aria-labelledby="titulo-listado"
        data-ayuda="pantalla:estudiantes:filtros"
        className="overflow-hidden rounded-xl border border-borde bg-superficie"
      >
        <div className="flex flex-wrap items-center gap-2 px-4 pt-4 md:px-5">
          <h2 id="titulo-listado" className="text-lg font-semibold text-texto">
            Listado de estudiantes
          </h2>
          {anio ? (
            <span className="rounded-md bg-fondo px-2 py-0.5 text-xs font-medium text-texto-suave">
              Año escolar {anio.anio}
            </span>
          ) : null}
        </div>

        <div
          className={`grid gap-3 border-b border-borde p-4 sm:grid-cols-2 md:px-5 ${gestiona ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}
        >
          <Campo
            etiqueta="Buscar"
            type="search"
            icono={Search}
            placeholder={gestiona ? 'Nombre, apellido, ID o documento' : 'Nombre, apellido o ID'}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            className="sm:col-span-2 lg:col-span-1"
            maxLength={100}
          />
          <Selector
            etiqueta="Año escolar"
            value={anio?.id ?? ''}
            onChange={(e) => {
              anios.elegir(e.target.value)
              setAulaId('')
              setGrado('')
              setPagina(0)
            }}
          >
            {anios.anios.length === 0 ? <option value="">Sin años registrados</option> : null}
            {anios.anios.map((a) => (
              <option key={a.id} value={a.id}>
                {a.anio}
              </option>
            ))}
          </Selector>
          <Selector
            etiqueta="Grado"
            value={grado}
            onChange={(e) => {
              setGrado(e.target.value)
              setAulaId('')
              setPagina(0)
            }}
          >
            <option value="">Todos</option>
            {/* La docente, solo los grados de sus aulas (05-12-2026). */}
            {[1, 2, 3, 4, 5]
              .filter((g) => !misAulas || aulas.some((a) => a.grado === g))
              .map((g) => (
                <option key={g} value={g}>
                  {g}.º grado
                </option>
              ))}
          </Selector>
          <Selector
            etiqueta="Sección / aula"
            value={aulaId}
            onChange={(e) => {
              setAulaId(e.target.value)
              setPagina(0)
            }}
          >
            <option value="">{grado ? 'Todas las secciones' : 'Todas'}</option>
            {aulas
              .filter((a) => !grado || String(a.grado) === grado)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nombre}
                  {marcaAula(a.id, misAulas)}
                </option>
              ))}
          </Selector>
          {gestiona ? (
            <Campo
              etiqueta="Aula a la fecha"
              type="date"
              ayuda="Vacío: hoy."
              value={fecha}
              onChange={(e) => {
                setFecha(e.target.value)
                setPagina(0)
              }}
            />
          ) : null}
        </div>

        {veApoderados ? (
          <div className="flex flex-col gap-1.5 border-b border-borde p-4 md:px-5">
            <FiltroPorEstado
              etiqueta="Apoderado"
              opciones={opcionesApoderado(datos?.resumen_apoderados)}
              valor={apoderado}
              alCambiar={(valor) => {
                setApoderado(valor as FiltroApoderado | '')
                setPagina(0)
              }}
            />
            <p className="text-xs text-texto-suave">
              {datos?.resumen_apoderados
                ? 'Los números son del aula elegida. «Sin apoderado» incluye a quien solo tiene una solicitud pendiente.'
                : 'Elige un aula para ver cuántos estudiantes tienen apoderado vinculado.'}
            </p>
          </div>
        ) : null}

        {consulta.error ? (
          <div className="flex flex-col items-start gap-3 p-4 md:px-5">
            <Aviso tipo="error">{consulta.error}</Aviso>
            <Boton variante="secundario" onClick={consulta.recargar}>
              Reintentar
            </Boton>
          </div>
        ) : consulta.cargando && !datos ? (
          <Cargando texto="Cargando estudiantes…" />
        ) : datos && datos.filas.length === 0 ? (
          <p className="p-8 text-center text-sm text-texto-suave">
            {buscar || aulaId || grado || apoderado
              ? 'Ningún estudiante coincide con la búsqueda.'
              : gestiona
                ? 'Todavía no hay estudiantes registrados.'
                : 'No tienes estudiantes en tus aulas asignadas.'}
          </p>
        ) : datos ? (
          <div
            aria-label="Lista de estudiantes"
            role="region"
            aria-busy={consulta.cargando}
            data-ayuda="pantalla:estudiantes:lista"
          >
            <ul className="divide-y divide-borde md:hidden">
              {datos.filas.map((estudiante) => (
                <li key={estudiante.id} className="p-4">
                  <FichaBreve
                    estudiante={estudiante}
                    gestiona={gestiona}
                    veApoderados={veApoderados}
                  />
                </li>
              ))}
            </ul>
            <table className="hidden w-full text-sm md:table">
              <thead className="bg-fondo text-left text-xs text-texto-suave uppercase">
                <tr>
                  <th scope="col" className="px-5 py-3 font-medium">
                    Estudiante
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Aula
                  </th>
                  {veApoderados ? (
                    <th scope="col" className="px-4 py-3 font-medium">
                      Apoderados
                    </th>
                  ) : null}
                  {gestiona ? (
                    <>
                      <th scope="col" className="px-4 py-3 font-medium">
                        Documento
                      </th>
                      <th scope="col" className="px-4 py-3 font-medium">
                        Nacimiento
                      </th>
                    </>
                  ) : null}
                  <th scope="col" className="px-5 py-3 text-right font-medium">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borde">
                {datos.filas.map((estudiante) => (
                  <tr key={estudiante.id} className="hover:bg-fondo/60">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <Iniciales estudiante={estudiante} />
                        <div className="min-w-0">
                          <Link
                            to={`/estudiantes/${estudiante.id}`}
                            className="font-semibold text-texto hover:text-primario hover:underline"
                          >
                            {estudiante.apellidos}, {estudiante.nombres}
                          </Link>
                          <p className="font-mono text-xs text-texto-suave">{estudiante.codigo}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <EtiquetaAula estudiante={estudiante} />
                    </td>
                    {veApoderados ? (
                      <td className="px-4 py-3">
                        <EtiquetaApoderados estudiante={estudiante} />
                      </td>
                    ) : null}
                    {gestiona ? (
                      <>
                        <td className="px-4 py-3">
                          <span className="font-mono">{estudiante.documento?.numero ?? '—'}</span>
                        </td>
                        <td className="px-4 py-3">
                          {estudiante.fecha_nacimiento
                            ? fechaLegible(estudiante.fecha_nacimiento)
                            : '—'}
                        </td>
                      </>
                    ) : null}
                    <td className="px-5 py-3 text-right">
                      <Link
                        to={`/estudiantes/${estudiante.id}`}
                        aria-label={`Ver ficha de ${estudiante.apellidos}, ${estudiante.nombres}`}
                        className="rounded text-sm font-semibold whitespace-nowrap text-primario hover:underline"
                      >
                        Ver ficha
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <nav
              aria-label="Paginación"
              className="flex flex-wrap items-center justify-between gap-2 border-t border-borde px-4 py-3 text-sm md:px-5"
            >
              <p className="text-texto-suave">
                Mostrando {desde}–{hasta} de {datos.total}
                <span className="hidden sm:inline"> · aula al {fechaLegible(datos.fecha)}</span>
              </p>
              <div className="flex gap-2">
                <Boton
                  variante="secundario"
                  disabled={pagina === 0}
                  onClick={() => setPagina((p) => p - 1)}
                >
                  <ChevronLeft className="size-4" aria-hidden="true" />
                  Anterior
                </Boton>
                <Boton
                  variante="secundario"
                  disabled={hasta >= datos.total}
                  onClick={() => setPagina((p) => p + 1)}
                >
                  Siguiente
                  <ChevronRight className="size-4" aria-hidden="true" />
                </Boton>
              </div>
            </nav>
          </div>
        ) : null}
      </section>

      {gestiona && anio ? (
        <DialogoRegistrar
          key={anio.id}
          abierto={registrando}
          anio={anio}
          aulas={aulas}
          alCerrar={() => setRegistrando(false)}
          alRegistrar={(resultado) => {
            setRegistrado(resultado)
            consulta.recargar()
          }}
        />
      ) : null}
    </div>
  )
}

function Iniciales({ estudiante }: { estudiante: EstudianteResumen }) {
  const letras = `${estudiante.apellidos.trim()[0] ?? ''}${estudiante.nombres.trim()[0] ?? ''}`
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-primario-suave text-xs font-semibold text-primario"
    >
      {letras.toUpperCase()}
    </span>
  )
}

/** Aula como etiqueta: azul si es vigente, ámbar si empieza después, gris si no tiene. */
function EtiquetaAula({ estudiante }: { estudiante: EstudianteResumen }) {
  const color = estudiante.aula
    ? 'bg-primario-suave text-primario'
    : estudiante.proxima_aula
      ? 'bg-aviso-suave text-aviso'
      : 'bg-fondo text-texto-suave'
  return (
    <span className={`inline-block rounded-md px-2 py-0.5 text-xs font-semibold ${color}`}>
      {textoAula(estudiante)}
    </span>
  )
}

/**
 * N-218: apoderados aprobados y solicitudes pendientes. Una raya si el servidor no entrega el
 * dato para este estudiante (la tutora, en un aula donde solo dicta curso).
 */
function EtiquetaApoderados({ estudiante }: { estudiante: EstudianteResumen }) {
  const apoderados = estudiante.apoderados
  if (!apoderados) return <span className="text-texto-suave">—</span>
  return (
    <span className="flex flex-wrap gap-1">
      {apoderados.aprobados > 0 ? (
        <Insignia tono="exito">{plural(apoderados.aprobados, 'apoderado', 'apoderados')}</Insignia>
      ) : (
        <Insignia>Sin apoderado</Insignia>
      )}
      {apoderados.pendientes > 0 ? (
        <Insignia tono="aviso">
          {plural(apoderados.pendientes, 'solicitud pendiente', 'solicitudes pendientes')}
        </Insignia>
      ) : null}
    </span>
  )
}

function FichaBreve({
  estudiante,
  gestiona,
  veApoderados,
}: {
  estudiante: EstudianteResumen
  gestiona: boolean
  veApoderados: boolean
}) {
  return (
    <div className="flex items-start gap-3">
      <Iniciales estudiante={estudiante} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Link to={`/estudiantes/${estudiante.id}`} className="font-semibold text-texto">
          {estudiante.apellidos}, {estudiante.nombres}
        </Link>
        <p className="font-mono text-xs text-texto-suave">{estudiante.codigo}</p>
        <div className="flex flex-wrap items-center gap-1">
          <EtiquetaAula estudiante={estudiante} />
          {veApoderados && estudiante.apoderados ? (
            <EtiquetaApoderados estudiante={estudiante} />
          ) : null}
        </div>
        {gestiona && estudiante.documento ? (
          <p className="text-xs text-texto-suave">
            <span className="font-mono">{estudiante.documento.numero}</span>
            {estudiante.fecha_nacimiento ? ` · ${fechaLegible(estudiante.fecha_nacimiento)}` : ''}
          </p>
        ) : null}
      </div>
    </div>
  )
}
