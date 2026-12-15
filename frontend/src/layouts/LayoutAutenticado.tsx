import { plazoSesionLegible } from '../auth/actividad'
import { ChevronDown, ChevronsLeft, ChevronsRight, IdCard, LogOut, Menu, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'

import { TamanoLetra } from '../components/TamanoLetra'
import { AsistenteFlotante } from '../features/asistente/AsistenteFlotante'
import { ProveedorAsistente } from '../features/asistente/ContextoAsistente'

import { tieneAlgunRol, useCuenta, useSesion, useSinConexion } from '../auth/contexto'
import { BotonAyuda } from '../ayuda/BotonAyuda'
import { Aviso } from '../components/Aviso'
import { Boton } from '../components/Boton'
import { Dialogo } from '../components/Dialogo'
import { LimiteError } from '../components/LimiteError'
import { enviarCola, vigentesDe } from '../features/asistencia/envioCola'
import { usePendientesEscaner } from '../features/asistencia/usePendientesEscaner'
import { plural } from '../lib/plural'
import { RecorridosDeCuenta } from '../ayuda/RecorridosDeCuenta'
import { Escudo } from '../components/Escudo'
import { REFRESCO_AUTOMATICO_MS, useConsulta } from '../hooks/useConsulta'
import { useMisTutorias } from '../hooks/useMisTutorias'
import { servicioAlertas } from '../services/alertas'
import { servicioCorrecciones } from '../services/correcciones'
import { servicioIncidencias } from '../services/incidencias'
import { servicioVinculos } from '../services/vinculos'
import { ETIQUETA_ROL } from '../types/acceso'
import { entradaActual, esSubmenu, menuPara, type ElementoMenu, type Submenu } from './menu'
import { PanelAvisos } from './PanelAvisos'

const CLAVE_CONTRAIDO = 'menu-contraido'

function leerContraido(): boolean {
  try {
    return localStorage.getItem(CLAVE_CONTRAIDO) === '1'
  } catch {
    return false
  }
}

function iniciales(nombres: string, apellidos: string): string {
  return `${nombres.trim()[0] ?? ''}${apellidos.trim()[0] ?? ''}`.toUpperCase()
}

export function LayoutAutenticado() {
  const cuenta = useCuenta()
  const { cerrarSesion } = useSesion()
  // N-199: sin conexión solo funciona el escáner; los contadores y avisos esperan a la red.
  const sinConexion = useSinConexion()
  const navegar = useNavigate()
  const ubicacion = useLocation()
  const [cerrando, setCerrando] = useState(false)
  // La cola del escáner se envía desde cualquier pantalla, y se avisa de lo que quede en el equipo.
  const escaner = usePendientesEscaner(cuenta.id)
  const [avisoPendientes, setAvisoPendientes] = useState<number | null>(null)
  const [menuAbierto, setMenuAbierto] = useState(false)
  // En la computadora el menú se puede contraer a solo iconos; se recuerda en este equipo.
  const [contraido, setContraido] = useState(leerContraido)
  // N-210: la tutora ve «Solicitudes de apoderados» de su aula.
  const tutorias = useMisTutorias()
  const esTutor = (tutorias?.length ?? 0) > 0
  const secciones = menuPara((roles) => tieneAlgunRol(cuenta.roles, roles), esTutor)
  // Submenús desplegados a mano (W15). El de la pantalla actual se despliega solo.
  const [desplegados, setDesplegados] = useState<ReadonlySet<string>>(() => new Set())
  // El recorrido guiado despliega el submenú de la entrada que señala (`menu:<ruta>`).
  const [rutaSenalada, setRutaSenalada] = useState<string | null>(null)
  const alNecesitarMenu = useCallback((abierto: boolean, ancla?: string) => {
    setMenuAbierto(abierto)
    setRutaSenalada(abierto && ancla?.startsWith('menu:') ? ancla.slice('menu:'.length) : null)
  }, [])
  // N-93: incidencias que el auxiliar puede asumir; se revisa al cambiar de pantalla y, como
  // los demás contadores, cada minuto en silencio (W21).
  const esAuxiliar = tieneAlgunRol(cuenta.roles, ['AUXILIAR']) && !sinConexion
  const porAsumir = useConsulta(
    `incidencias-contador:${ubicacion.pathname}:${esAuxiliar}`,
    (senal) => (esAuxiliar ? servicioIncidencias.contador(senal) : Promise.resolve(null)),
    { refrescarCadaMs: REFRESCO_AUTOMATICO_MS },
  )
  // N-125: solicitudes de apoderados pendientes (administrador y auxiliar).
  const gestiona = tieneAlgunRol(cuenta.roles, ['ADMIN', 'AUXILIAR'])
  const consultaGestion = gestiona && !sinConexion
  const consultaSolicitudes = (gestiona || esTutor) && !sinConexion
  const solicitudes = useConsulta(
    `vinculos-contador:${ubicacion.pathname}:${consultaSolicitudes}`,
    (senal) => (consultaSolicitudes ? servicioVinculos.contador(senal) : Promise.resolve(null)),
    { refrescarCadaMs: REFRESCO_AUTOMATICO_MS },
  )
  // N-180: casos en revisión abiertos (la bandeja ya los cuenta; se pide una sola fila).
  const casos = useConsulta(
    `casos-contador:${ubicacion.pathname}:${consultaGestion}`,
    (senal) =>
      consultaGestion
        ? servicioCorrecciones.casos({ estado: 'ABIERTO', limite: 1, desplazamiento: 0 }, senal)
        : Promise.resolve(null),
    { refrescarCadaMs: REFRESCO_AUTOMATICO_MS },
  )
  // N-205: alertas de asistencia abiertas (la bandeja ya las cuenta; se pide una sola fila).
  const alertas = useConsulta(
    `alertas-contador:${ubicacion.pathname}:${consultaGestion}`,
    (senal) =>
      consultaGestion
        ? servicioAlertas.listar({ estado: 'ABIERTA', limite: 1, desplazamiento: 0 }, senal)
        : Promise.resolve(null),
    { refrescarCadaMs: REFRESCO_AUTOMATICO_MS },
  )
  const contadores = {
    incidencias: porAsumir.datos?.por_asumir ?? 0,
    vinculos: solicitudes.datos?.pendientes ?? 0,
    casos: casos.datos?.abiertos ?? 0,
    alertas: alertas.datos?.abiertas ?? 0,
  }
  const numeroDe = (elemento: ElementoMenu) =>
    elemento.contador ? contadores[elemento.contador] : 0
  const SENTIDO_CONTADOR = {
    incidencias: 'por asumir',
    vinculos: 'pendientes',
    casos: 'abiertos',
    alertas: 'abiertas',
  } as const

  // En el celular, el menú se cierra al navegar y con la tecla Esc.
  const [rutaAnterior, setRutaAnterior] = useState(ubicacion.pathname)
  if (rutaAnterior !== ubicacion.pathname) {
    setRutaAnterior(ubicacion.pathname)
    setMenuAbierto(false)
  }
  useEffect(() => {
    if (!menuAbierto) return
    const alPresionar = (evento: KeyboardEvent) => {
      if (evento.key === 'Escape') setMenuAbierto(false)
    }
    window.addEventListener('keydown', alPresionar)
    return () => window.removeEventListener('keydown', alPresionar)
  }, [menuAbierto])

  function alternarContraido() {
    const nuevo = !contraido
    setContraido(nuevo)
    try {
      localStorage.setItem(CLAVE_CONTRAIDO, nuevo ? '1' : '0')
    } catch {
      // Sin almacenamiento (modo privado estricto): solo dura hasta recargar.
    }
  }

  async function salir() {
    setAvisoPendientes(null)
    setCerrando(true)
    await cerrarSesion()
    navegar('/ingresar', { replace: true })
  }

  /** Antes de cerrar sesión intenta enviar lo pendiente; si algo queda, pregunta. */
  async function cambiarOperador() {
    if (vigentesDe(cuenta.id).length > 0) {
      setCerrando(true)
      await enviarCola(cuenta.id)
      const quedan = vigentesDe(cuenta.id).length
      if (quedan > 0) {
        setCerrando(false)
        setAvisoPendientes(quedan)
        return
      }
    }
    await salir()
  }

  const roles = cuenta.roles.map((rol) => ETIQUETA_ROL[rol]).join(' · ')
  // Clases que solo aplican en la computadora (md:); en el celular el menú siempre va completo.
  const soloAbierto = contraido ? 'md:hidden' : ''
  const textoOculto = contraido ? 'md:sr-only' : ''

  return (
    <ProveedorAsistente>
      {/* Con el asistente acoplado a la derecha (pantalla ancha), la página se corre su ancho. */}
      <div className="min-h-screen bg-fondo md:flex 2xl:has-[[data-asistente=acoplado]]:pr-96">
        {menuAbierto ? (
          <button
            type="button"
            aria-label="Cerrar menú"
            onClick={() => setMenuAbierto(false)}
            className="fixed inset-0 z-40 bg-texto/40 md:hidden"
          />
        ) : null}

        <aside
          id="menu-lateral"
          className={`fixed inset-y-0 left-0 z-50 flex w-72 flex-col gap-4 overflow-y-auto border-r border-borde bg-superficie p-4 transition-transform md:sticky md:top-0 md:h-screen md:translate-x-0 motion-reduce:transition-none ${
            contraido ? 'md:w-20 md:px-3' : 'md:w-64'
          } ${menuAbierto ? 'translate-x-0' : '-translate-x-full'}`}
        >
          <div className="flex items-center justify-between gap-2">
            <Link
              to="/"
              title="Ir al inicio"
              aria-label="Ir al inicio"
              className="flex items-center gap-3 rounded-lg"
            >
              <Escudo className="size-11 shrink-0" />
              <div className={`leading-tight ${soloAbierto}`}>
                <p className="font-semibold text-texto">Alfonso Ugarte</p>
                <p className="text-xs text-texto-suave">I. E. 88021 · Nuevo Chimbote</p>
              </div>
            </Link>
            <button
              type="button"
              onClick={() => setMenuAbierto(false)}
              className="inline-flex size-9 items-center justify-center rounded-lg text-texto-suave hover:bg-fondo md:hidden"
            >
              <X className="size-5" aria-hidden="true" />
              <span className="sr-only">Cerrar menú</span>
            </button>
          </div>

          <nav aria-label="Principal" className="flex flex-1 flex-col gap-4">
            {secciones.map((seccion) => (
              <div key={seccion.titulo ?? entradaClave(seccion.entradas[0])}>
                {seccion.titulo ? (
                  <p
                    className={`px-3 pb-1.5 text-[11px] font-semibold tracking-wide text-texto-suave uppercase ${soloAbierto}`}
                  >
                    {seccion.titulo}
                  </p>
                ) : null}
                <ul className="flex flex-col gap-0.5">
                  {seccion.entradas.map((entrada) =>
                    esSubmenu(entrada) ? (
                      <li key={entrada.titulo}>
                        <GrupoDelMenu
                          grupo={entrada}
                          ruta={ubicacion.pathname}
                          contraido={contraido}
                          desplegado={
                            entrada.elementos.some((e) => e.ruta === rutaSenalada) ||
                            desplegados.has(entrada.titulo) ||
                            entrada.elementos.some((e) => entradaActual(e, ubicacion.pathname))
                          }
                          alAlternar={() =>
                            setDesplegados((previos) => {
                              const nuevos = new Set(previos)
                              if (nuevos.has(entrada.titulo)) nuevos.delete(entrada.titulo)
                              else nuevos.add(entrada.titulo)
                              return nuevos
                            })
                          }
                          numeroDe={numeroDe}
                          sentido={SENTIDO_CONTADOR}
                        />
                      </li>
                    ) : (
                      <li key={entrada.ruta}>
                        <EnlaceDelMenu
                          elemento={entrada}
                          ruta={ubicacion.pathname}
                          contraido={contraido}
                          numero={numeroDe(entrada)}
                          sentido={entrada.contador ? SENTIDO_CONTADOR[entrada.contador] : ''}
                        />
                      </li>
                    ),
                  )}
                </ul>
              </div>
            ))}
          </nav>

          <div className="flex flex-col gap-2 border-t border-borde pt-3">
            {/* N-175: el docente no tiene ficha. */}
            {gestiona ? (
              <Link
                to={`/personal/${cuenta.id}`}
                title={contraido ? 'Mi ficha' : undefined}
                className={`inline-flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-texto hover:bg-primario-suave ${
                  contraido ? 'md:justify-center md:px-0' : ''
                }`}
              >
                <IdCard className="size-4 shrink-0" aria-hidden="true" />
                <span className={textoOculto}>Mi ficha</span>
              </Link>
            ) : null}
            <button
              type="button"
              onClick={cambiarOperador}
              disabled={cerrando}
              title={contraido ? 'Cerrar sesión / cambiar operador' : undefined}
              className={`inline-flex min-h-11 items-center gap-2 rounded-lg border border-borde bg-superficie px-3 py-2 text-left text-sm font-medium text-texto hover:bg-fondo disabled:opacity-60 ${
                contraido ? 'md:justify-center md:px-0' : ''
              }`}
            >
              <LogOut className="size-4 shrink-0" aria-hidden="true" />
              <span className={textoOculto}>
                {cerrando ? 'Cerrando…' : 'Cerrar sesión / cambiar operador'}
              </span>
            </button>
          </div>
        </aside>

        <div className="flex min-h-screen min-w-0 flex-1 flex-col">
          {/* Barra superior: avisos y operador a la derecha (en el celular, también el menú). */}
          <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-borde bg-superficie px-4 md:px-8">
            <button
              type="button"
              onClick={() => setMenuAbierto(true)}
              aria-expanded={menuAbierto}
              aria-controls="menu-lateral"
              className="inline-flex size-11 items-center justify-center rounded-lg border border-borde text-texto md:hidden"
            >
              <Menu className="size-5" aria-hidden="true" />
              <span className="sr-only">Abrir menú</span>
            </button>
            <button
              type="button"
              onClick={alternarContraido}
              aria-expanded={!contraido}
              aria-controls="menu-lateral"
              title={contraido ? 'Expandir menú' : 'Contraer menú'}
              className="hidden size-10 items-center justify-center rounded-lg border border-borde text-texto-suave hover:bg-fondo hover:text-texto md:inline-flex"
            >
              {contraido ? (
                <ChevronsRight className="size-5" aria-hidden="true" />
              ) : (
                <ChevronsLeft className="size-5" aria-hidden="true" />
              )}
              <span className="sr-only">{contraido ? 'Expandir menú' : 'Contraer menú'}</span>
            </button>
            <Link
              to="/"
              aria-label="Ir al inicio"
              className="flex items-center gap-2 rounded-lg md:hidden"
            >
              <Escudo className="size-9" />
              <span className="hidden text-sm font-semibold text-texto min-[400px]:inline">
                Alfonso Ugarte
              </span>
            </Link>

            <div className="ml-auto flex items-center gap-3">
              <TamanoLetra />
              <BotonAyuda base="/ayuda" />
              {sinConexion ? null : <PanelAvisos />}

              <div className="flex items-center gap-3">
                <div className="hidden min-w-0 text-right leading-tight sm:block">
                  <p className="max-w-56 truncate text-sm font-semibold text-texto">
                    {cuenta.nombres} {cuenta.apellidos}
                  </p>
                  <p className="max-w-56 truncate text-xs font-medium text-primario">{roles}</p>
                </div>
                <span
                  title={`${cuenta.nombres} ${cuenta.apellidos} · ${roles}`}
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-primario text-sm font-semibold text-sobre-primario ring-2 ring-primario-suave"
                >
                  <span aria-hidden="true">{iniciales(cuenta.nombres, cuenta.apellidos)}</span>
                  <span className="sr-only sm:hidden">
                    {cuenta.nombres} {cuenta.apellidos} · {roles}
                  </span>
                </span>
              </div>
            </div>
          </header>

          {/* pb-24: el botón redondo del asistente no tapa la última fila ni la última columna al
              llegar al final (05-12-2026). */}
          <main className="min-w-0 flex-1 p-4 pb-24 md:p-8 md:pb-24">
            {sinConexion ? (
              <div className="mb-4">
                <Aviso tipo="aviso">
                  Sin conexión: solo funciona el escáner. Las lecturas quedan pendientes y se envían
                  solas cuando vuelve la red.
                </Aviso>
              </div>
            ) : null}
            {escaner.porEnviar + escaner.rechazadas > 0 &&
            ubicacion.pathname !== '/asistencia/escaner' ? (
              <div className="mb-4">
                <Aviso tipo={escaner.rechazadas > 0 ? 'error' : 'aviso'}>
                  {escaner.porEnviar > 0
                    ? `${plural(escaner.porEnviar, 'lectura del escáner sigue', 'lecturas del escáner siguen')} en este equipo sin enviar. `
                    : ''}
                  {escaner.rechazadas > 0
                    ? `${plural(escaner.rechazadas, 'lectura no se registró', 'lecturas no se registraron')}. `
                    : ''}
                  <Link to="/asistencia/escaner" className="font-semibold underline">
                    Abrir el escáner
                  </Link>
                </Aviso>
              </div>
            ) : null}
            <LimiteError inicio="/">
              <Outlet />
            </LimiteError>
          </main>
          <Dialogo
            abierto={avisoPendientes !== null}
            titulo="Hay lecturas sin enviar"
            alCerrar={() => setAvisoPendientes(null)}
          >
            <p className="text-sm text-texto">
              {plural(
                avisoPendientes ?? 0,
                'lectura del escáner sigue guardada',
                'lecturas del escáner siguen guardadas',
              )}{' '}
              en este equipo y todavía no está en el sistema. Solo se envían con tu cuenta, hoy y
              con conexión. Si cierras sesión ahora, tendrás que volver a ingresar hoy en este
              equipo para que se envíen.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Boton variante="secundario" onClick={() => setAvisoPendientes(null)}>
                Seguir aquí
              </Boton>
              <Boton variante="peligro" onClick={() => void salir()}>
                Cerrar sesión de todos modos
              </Boton>
            </div>
          </Dialogo>
          {/* Recorrido guiado al primer ingreso (N-188); en el celular abre el menú para señalarlo. */}
          <RecorridosDeCuenta cuenta={cuenta} rutaInicio="/" alNecesitarMenu={alNecesitarMenu} />

          {/* Pie común: siempre al fondo, aunque el contenido sea corto. */}
          <footer className="flex flex-col gap-1 border-t border-borde px-4 py-3 pr-24 text-xs text-texto-suave sm:flex-row sm:items-center sm:justify-between md:px-8 md:pr-24">
            <p>I. E. N.º 88021 «Alfonso Ugarte» · Asistencia QR</p>
            <p>
              Por seguridad, la sesión se cierra tras{' '}
              {plazoSesionLegible(cuenta.inactividad_segundos)} sin actividad. En equipos
              compartidos, cierra sesión al terminar.
            </p>
          </footer>
        </div>
        {/* F17: el asistente en una ventanita abajo a la derecha, en todas las pantallas. */}
        <AsistenteFlotante />
      </div>
    </ProveedorAsistente>
  )
}

const entradaClave = (entrada: ElementoMenu | Submenu | undefined) =>
  entrada ? ('ruta' in entrada ? entrada.ruta : entrada.titulo) : ''

type Sentidos = Record<NonNullable<ElementoMenu['contador']>, string>

function Contador({
  numero,
  sentido,
  oculto,
}: {
  numero: number
  sentido: string
  oculto: string
}) {
  if (numero <= 0) return null
  return (
    <span
      className={`rounded-full bg-acento-amarillo px-2 text-xs font-semibold text-texto ${oculto}`}
    >
      {numero}
      <span className="sr-only"> {sentido}</span>
    </span>
  )
}

/** Enlace del menú: suelto (con icono) o dentro de un submenú (con sangría, sin icono). */
function EnlaceDelMenu({
  elemento,
  ruta,
  contraido,
  numero,
  sentido,
  enGrupo = false,
}: {
  elemento: ElementoMenu
  ruta: string
  contraido: boolean
  numero: number
  sentido: string
  enGrupo?: boolean
}) {
  const { ruta: destino, texto, Icono } = elemento
  const actual = entradaActual(elemento, ruta)
  const soloAbierto = contraido ? 'md:hidden' : ''
  const textoOculto = contraido ? 'md:sr-only' : ''
  // Contraído (solo iconos), las pantallas de un submenú se ven como iconos sueltos.
  const conIcono = !enGrupo || contraido
  return (
    <NavLink
      to={destino}
      end={destino === '/'}
      data-ayuda={`menu:${destino}`}
      aria-current={actual ? 'page' : undefined}
      title={contraido ? (numero > 0 ? `${texto} (${numero})` : texto) : undefined}
      className={`flex items-center gap-2.5 rounded-lg text-sm ${
        enGrupo ? 'min-h-11 pr-3 pl-3' : 'min-h-11 px-3'
      } ${contraido ? 'md:justify-center md:px-0' : ''} ${
        actual
          ? 'bg-primario font-semibold text-sobre-primario'
          : 'text-texto hover:bg-primario-suave'
      }`}
    >
      {conIcono ? (
        <Icono
          className={`size-4 shrink-0 ${enGrupo ? 'hidden md:block' : ''} ${
            enGrupo && !contraido ? 'md:hidden' : ''
          }`}
          aria-hidden="true"
        />
      ) : null}
      <span className={`flex-1 ${textoOculto}`}>{texto}</span>
      <Contador numero={numero} sentido={sentido} oculto={soloAbierto} />
      {actual ? (
        <span
          aria-hidden="true"
          className={`size-2 rounded-full bg-acento-amarillo ${soloAbierto}`}
        />
      ) : null}
    </NavLink>
  )
}

/**
 * Submenú desplegable (W15). El botón muestra la suma de sus contadores; contraído el menú,
 * el botón se oculta y sus pantallas se ven como iconos.
 */
function GrupoDelMenu({
  grupo,
  ruta,
  contraido,
  desplegado,
  alAlternar,
  numeroDe,
  sentido,
}: {
  grupo: Submenu
  ruta: string
  contraido: boolean
  desplegado: boolean
  alAlternar: () => void
  numeroDe: (elemento: ElementoMenu) => number
  sentido: Sentidos
}) {
  const id = `submenu-${grupo.titulo.toLowerCase().replace(/[^a-z]+/g, '-')}`
  const total = grupo.elementos.reduce((suma, e) => suma + numeroDe(e), 0)
  const contieneActual = grupo.elementos.some((e) => entradaActual(e, ruta))
  const { Icono } = grupo
  return (
    <>
      <button
        type="button"
        onClick={alAlternar}
        aria-expanded={desplegado}
        aria-controls={id}
        className={`flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm hover:bg-primario-suave ${
          contieneActual ? 'font-semibold text-primario' : 'text-texto'
        } ${contraido ? 'md:hidden' : ''}`}
      >
        <Icono className="size-4 shrink-0" aria-hidden="true" />
        <span className="flex-1">{grupo.titulo}</span>
        {total > 0 ? (
          <span className="rounded-full bg-acento-amarillo px-2 text-xs font-semibold text-texto">
            {total}
            <span className="sr-only"> por atender</span>
          </span>
        ) : null}
        <ChevronDown
          className={`size-4 shrink-0 text-texto-suave transition-transform motion-reduce:transition-none ${
            desplegado ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>
      <ul
        id={id}
        aria-label={grupo.titulo}
        hidden={!desplegado && !contraido}
        className={`mt-0.5 flex flex-col gap-0.5 ${
          contraido ? 'md:ml-0 md:border-l-0 md:pl-0' : ''
        } ml-5 border-l border-borde pl-2 ${!desplegado && contraido ? 'max-md:hidden' : ''}`}
      >
        {grupo.elementos.map((elemento) => (
          <li key={elemento.ruta}>
            <EnlaceDelMenu
              elemento={elemento}
              ruta={ruta}
              contraido={contraido}
              numero={numeroDe(elemento)}
              sentido={elemento.contador ? sentido[elemento.contador] : ''}
              enGrupo
            />
          </li>
        ))}
      </ul>
    </>
  )
}
