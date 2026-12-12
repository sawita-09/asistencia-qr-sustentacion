import { ArrowLeft, Pencil, ShieldCheck, UserCheck, UserRoundPlus, UserX } from 'lucide-react'
import { useId, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'

import { useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioOrganizacion } from '../../services/organizacion'
import { servicioPersonal } from '../../services/personal'
import { servicioReportes } from '../../services/reportes'
import type { FichaPersonal } from '../../types/acceso'
import { ETIQUETA_TIPO_ASIGNACION, type AsignacionDocente } from '../../types/organizacion'
import type { ActividadPersona } from '../../types/reportes'
import { HistorialAuditoria } from '../auditoria/HistorialAuditoria'
import { DialogoNuevaAsignacion, DialogoTerminar } from '../organizacion/DialogoAsignacion'
import { fechaLegible, hoyIso, instanteLegible, mensajeAsignadas } from '../organizacion/formato'
import { SelectorAnio } from '../organizacion/SelectorAnio'
import { useAnioElegido } from '../organizacion/useAnioElegido'
import { DialogoDatos } from './DialogoDatos'
import { DialogoEstado } from './DialogoEstado'
import { DialogoRoles } from './DialogoRoles'
import { RolInsignia } from './RolInsignia'

type Pestana = 'datos' | 'aulas' | 'actividad' | 'hizo' | 'cuenta'

const ETIQUETA_PESTANA: Record<Pestana, string> = {
  datos: 'Datos y roles',
  aulas: 'Aulas',
  actividad: 'Actividad',
  hizo: 'Cambios que hizo',
  cuenta: 'Cambios en su cuenta',
}

const CONTEOS: [keyof ActividadPersona, string][] = [
  ['ingresos_qr', 'Ingresos QR'],
  ['ingresos_manuales', 'Ingresos manuales'],
  ['salidas', 'Salidas'],
  ['retornos', 'Retornos'],
  ['correcciones', 'Correcciones'],
  ['cierres_diarios', 'Cierres del día'],
  ['cierres_mensuales', 'Cierres mensuales'],
]

/** «aaaa-mm-dd» menos n días (fechas de calendario, sin zona horaria). */
function haceDias(iso: string, dias: number): string {
  const [anio, mes, dia] = iso.split('-').map(Number)
  return new Date(Date.UTC(anio!, mes! - 1, dia! - dias)).toISOString().slice(0, 10)
}

function cuando(valor: string | null): string {
  return valor ? instanteLegible(valor) : 'Nunca'
}

/**
 * Ficha del personal (N-175, U2): datos y roles, aulas (si es docente),
 * actividad y auditoría de una persona, sin ir a menús separados. El
 * administrador abre cualquiera; el auxiliar, solo la suya («Mi ficha»). El
 * servidor lo decide; la pantalla solo oculta lo que no corresponde.
 */
export function FichaPersonalPage() {
  const { id = '' } = useParams()
  const cuenta = useCuenta()
  const esAdmin = cuenta.roles.includes('ADMIN')
  const esPropia = id === cuenta.id
  const consulta = useConsulta(
    `ficha-personal:${id}`,
    (senal) => servicioPersonal.obtener(id, senal),
    { soloDeEstaClave: true },
  )
  const [pestana, setPestana] = useState<Pestana>('datos')
  const [exito, setExito] = useState<string | null>(null)
  const persona = consulta.datos

  if (consulta.error) {
    return (
      <div className="mx-auto flex max-w-5xl flex-col gap-4">
        <Aviso tipo="error">{consulta.error}</Aviso>
      </div>
    )
  }
  if (!persona) return <Cargando texto="Cargando la ficha…" />

  const nombre = `${persona.nombres} ${persona.apellidos}`
  const pestanas: Pestana[] = [
    'datos',
    ...(esAdmin && persona.roles.includes('DOCENTE') ? (['aulas'] as const) : []),
    'actividad',
    'hizo',
    // N-175: el auxiliar no ve lo que otros cambiaron en su cuenta.
    ...(esAdmin ? (['cuenta'] as const) : []),
  ]

  function completado(mensaje: string) {
    setExito(mensaje)
    consulta.recargar()
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      {esAdmin ? (
        <Link
          to="/personal"
          className="inline-flex w-fit items-center gap-1 text-sm text-primario hover:underline"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Personal
        </Link>
      ) : null}
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-texto">{nombre}</h1>
        <p className="text-sm break-all text-texto-suave">
          {persona.correo ?? 'Sin correo'}
          {esPropia ? ' · Tu cuenta' : ''}
        </p>
        <div className="flex flex-wrap gap-1">
          {persona.roles.map((r) => (
            <RolInsignia key={r} rol={r} />
          ))}
          {persona.estado === 'ACTIVA' ? (
            <Insignia tono="exito">Activa</Insignia>
          ) : (
            <Insignia tono="peligro">Inactiva</Insignia>
          )}
          {persona.activacion_pendiente ? (
            <Insignia tono="aviso">Invitación pendiente</Insignia>
          ) : null}
        </div>
      </div>
      {exito ? <Aviso tipo="exito">{exito}</Aviso> : null}

      <Pestanas pestanas={pestanas} actual={pestana} alElegir={setPestana}>
        {pestana === 'datos' ? (
          <PanelDatos
            persona={persona}
            esAdmin={esAdmin}
            esPropia={esPropia}
            alCompletar={completado}
          />
        ) : pestana === 'aulas' ? (
          <PanelAulas persona={persona} alCompletar={setExito} />
        ) : pestana === 'actividad' ? (
          <PanelActividad persona={persona} />
        ) : pestana === 'hizo' ? (
          <ConPeriodo>
            {(desde, hasta) => (
              <HistorialAuditoria
                desde={desde}
                hasta={hasta}
                filtros={{ actor_id: persona.id }}
                vacio="No registró cambios en ese periodo."
              />
            )}
          </ConPeriodo>
        ) : (
          <ConPeriodo>
            {(desde, hasta) => (
              <HistorialAuditoria
                desde={desde}
                hasta={hasta}
                filtros={{ entidad: 'cuenta', entidad_id: persona.id }}
                vacio="Nadie cambió esta cuenta en ese periodo."
              />
            )}
          </ConPeriodo>
        )}
      </Pestanas>
    </div>
  )
}

function Pestanas({
  pestanas,
  actual,
  alElegir,
  children,
}: {
  pestanas: Pestana[]
  actual: Pestana
  alElegir: (p: Pestana) => void
  children: ReactNode
}) {
  const base = useId()
  // Flechas izquierda y derecha para moverse entre pestañas (patrón ARIA).
  function teclas(evento: KeyboardEvent<HTMLDivElement>) {
    const i = pestanas.indexOf(actual)
    const destino =
      evento.key === 'ArrowRight'
        ? pestanas[(i + 1) % pestanas.length]
        : evento.key === 'ArrowLeft'
          ? pestanas[(i - 1 + pestanas.length) % pestanas.length]
          : null
    if (destino) {
      evento.preventDefault()
      alElegir(destino)
      document.getElementById(`${base}-${destino}`)?.focus()
    }
  }
  return (
    <div className="flex flex-col gap-4">
      <div
        role="tablist"
        aria-label="Secciones de la ficha"
        onKeyDown={teclas}
        className="flex gap-1 overflow-x-auto border-b border-borde"
      >
        {pestanas.map((p) => (
          <button
            key={p}
            id={`${base}-${p}`}
            type="button"
            role="tab"
            aria-selected={p === actual}
            aria-controls={`${base}-panel`}
            tabIndex={p === actual ? 0 : -1}
            onClick={() => alElegir(p)}
            className={`-mb-px min-h-11 shrink-0 border-b-2 px-3 text-sm font-medium ${
              p === actual
                ? 'border-primario text-primario'
                : 'border-transparent text-texto-suave hover:text-texto'
            }`}
          >
            {ETIQUETA_PESTANA[p]}
          </button>
        ))}
      </div>
      <div id={`${base}-panel`} role="tabpanel" aria-labelledby={`${base}-${actual}`}>
        {children}
      </div>
    </div>
  )
}

function PanelDatos({
  persona,
  esAdmin,
  esPropia,
  alCompletar,
}: {
  persona: FichaPersonal
  esAdmin: boolean
  esPropia: boolean
  alCompletar: (mensaje: string) => void
}) {
  const [dialogo, setDialogo] = useState<'datos' | 'roles' | 'estado' | null>(null)
  const filas: [string, string][] = [
    ['Correo', persona.correo ?? '—'],
    ['Último ingreso', cuando(persona.ultimo_ingreso)],
    ['Última actividad', cuando(persona.ultima_actividad)],
    ['Cuenta creada', cuando(persona.creada_en)],
  ]
  return (
    <section className="flex flex-col gap-4 rounded-lg border border-borde bg-superficie p-4">
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        {filas.map(([titulo, valor]) => (
          <div key={titulo}>
            <dt className="text-xs text-texto-suave">{titulo}</dt>
            <dd className="text-texto">{valor}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        {/* N-175: el administrador corrige a cualquiera; el auxiliar, solo lo suyo. */}
        {esAdmin || esPropia ? (
          <Boton variante="secundario" onClick={() => setDialogo('datos')}>
            <Pencil className="size-4" aria-hidden="true" />
            Corregir nombres
          </Boton>
        ) : null}
        {esAdmin ? (
          <>
            <Boton variante="secundario" onClick={() => setDialogo('roles')}>
              <ShieldCheck className="size-4" aria-hidden="true" />
              Roles
            </Boton>
            {persona.estado === 'ACTIVA' ? (
              <Boton
                variante="secundario"
                onClick={() => setDialogo('estado')}
                disabled={esPropia}
                title={esPropia ? 'No puedes desactivar tu propia cuenta.' : undefined}
              >
                <UserX className="size-4" aria-hidden="true" />
                Desactivar
              </Boton>
            ) : (
              <Boton variante="secundario" onClick={() => setDialogo('estado')}>
                <UserCheck className="size-4" aria-hidden="true" />
                Activar
              </Boton>
            )}
          </>
        ) : null}
      </div>
      <DialogoDatos
        persona={dialogo === 'datos' ? persona : null}
        alCerrar={() => setDialogo(null)}
        alCambiar={(p) => alCompletar(`Datos de ${p.nombres} actualizados.`)}
      />
      <DialogoRoles
        persona={dialogo === 'roles' ? persona : null}
        esCuentaPropia={esPropia}
        alCerrar={() => setDialogo(null)}
        alCambiar={(p) => alCompletar(`Roles de ${p.nombres} actualizados.`)}
      />
      <DialogoEstado
        persona={dialogo === 'estado' ? persona : null}
        alCerrar={() => setDialogo(null)}
        alCambiar={(p) =>
          alCompletar(
            p.estado === 'ACTIVA'
              ? `Cuenta de ${p.nombres} activada.`
              : `Cuenta de ${p.nombres} desactivada.`,
          )
        }
      />
    </section>
  )
}

/** Aulas del docente en un año, con «Nueva asignación» y «Terminar antes» (U5). */
function PanelAulas({
  persona,
  alCompletar,
}: {
  persona: FichaPersonal
  alCompletar: (mensaje: string) => void
}) {
  const nombre = `${persona.nombres} ${persona.apellidos}`
  const anios = useAnioElegido()
  const elegido = anios.elegido
  const [dialogo, setDialogo] = useState<'nueva' | AsignacionDocente | null>(null)
  const aulas = useConsulta(`aulas:${elegido?.id ?? ''}`, (senal) =>
    elegido ? servicioOrganizacion.listarAulas(elegido.id, senal) : Promise.resolve([]),
  )
  const asignaciones = useConsulta(`asignaciones:${elegido?.id ?? ''}:${persona.id}`, (senal) =>
    elegido
      ? servicioOrganizacion.listarAsignacionesDocentes(
          elegido.id,
          { cuenta_id: persona.id },
          senal,
        )
      : Promise.resolve([]),
  )
  const modificable = elegido !== null && elegido.estado !== 'CERRADO'

  function completado(mensaje: string) {
    alCompletar(mensaje)
    asignaciones.recargar()
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SelectorAnio
          anios={anios.anios}
          elegido={elegido}
          alElegir={anios.elegir}
          className="sm:w-64"
        />
        <Boton
          onClick={() => setDialogo('nueva')}
          disabled={!modificable || persona.estado !== 'ACTIVA'}
          title={persona.estado !== 'ACTIVA' ? 'La cuenta está desactivada.' : undefined}
        >
          <UserRoundPlus className="size-4" aria-hidden="true" />
          Nueva asignación
        </Boton>
      </div>
      {anios.error ? <Aviso tipo="error">{anios.error}</Aviso> : null}
      {asignaciones.error ? (
        <Aviso tipo="error">{asignaciones.error}</Aviso>
      ) : asignaciones.cargando && !asignaciones.datos ? (
        <Cargando texto="Cargando asignaciones…" />
      ) : (asignaciones.datos ?? []).length === 0 ? (
        <p className="rounded-lg border border-dashed border-borde bg-superficie p-6 text-center text-sm text-texto-suave">
          Sin asignaciones en este año.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-borde bg-superficie">
          <table className="w-full text-sm" aria-label={`Asignaciones de ${nombre}`}>
            <thead className="bg-fondo text-left text-xs text-texto-suave uppercase">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">
                  Aula
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Tipo
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Vigencia
                </th>
                <th scope="col" className="px-4 py-3">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {(asignaciones.datos ?? []).map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-3 font-medium text-texto">{a.aula.nombre}</td>
                  <td className="px-4 py-3">
                    <Insignia tono={a.tipo === 'TUTORIA' ? 'primario' : 'neutro'}>
                      {ETIQUETA_TIPO_ASIGNACION[a.tipo]}
                    </Insignia>
                  </td>
                  <td className="px-4 py-3 text-texto-suave">
                    {fechaLegible(a.inicio)} – {fechaLegible(a.fin)}{' '}
                    {a.vigente ? <Insignia tono="exito">Vigente</Insignia> : null}
                    {a.motivo_termino ? (
                      <p className="text-xs">Terminada: {a.motivo_termino}</p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {modificable ? (
                      <button
                        type="button"
                        className="rounded-md px-2 py-1 text-xs font-medium text-primario hover:bg-primario-suave"
                        onClick={() => setDialogo(a)}
                        aria-label={`Terminar la asignación en ${a.aula.nombre}`}
                      >
                        Terminar antes
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {elegido ? (
        <DialogoNuevaAsignacion
          abierto={dialogo === 'nueva'}
          anio={elegido}
          aulas={(aulas.datos ?? []).filter((a) => a.estado === 'ACTIVA')}
          docente={persona}
          alCerrar={() => setDialogo(null)}
          alCompletar={(creadas) => completado(mensajeAsignadas(creadas))}
        />
      ) : null}
      <DialogoTerminar
        asignacion={dialogo && dialogo !== 'nueva' ? dialogo : null}
        alCerrar={() => setDialogo(null)}
        alCompletar={(a) => completado(`Asignación en ${a.aula.nombre} terminada.`)}
      />
    </section>
  )
}

/** Periodo (por defecto, los últimos 30 días) para la actividad y la auditoría. */
function ConPeriodo({ children }: { children: (desde: string, hasta: string) => ReactNode }) {
  const [hasta, setHasta] = useState(hoyIso())
  const [desde, setDesde] = useState(haceDias(hoyIso(), 30))
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 rounded-lg border border-borde bg-superficie p-4 sm:grid-cols-2">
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
      </div>
      {children(desde, hasta)}
    </div>
  )
}

function PanelActividad({ persona }: { persona: FichaPersonal }) {
  // Solo administradores y auxiliares registran asistencia (RF-REP-08).
  const registra = persona.roles.some((r) => r === 'ADMIN' || r === 'AUXILIAR')
  return (
    <ConPeriodo>
      {(desde, hasta) => (
        <>
          {registra ? <ResumenActividad id={persona.id} desde={desde} hasta={hasta} /> : null}
          <section className="flex flex-col gap-2">
            <h2 className="text-base font-semibold text-texto">Sesiones</h2>
            <HistorialAuditoria
              desde={desde}
              hasta={hasta}
              filtros={{ actor_id: persona.id, temas: ['sesion'] }}
              vacio="No inició sesión en ese periodo."
            />
          </section>
        </>
      )}
    </ConPeriodo>
  )
}

function ResumenActividad({ id, desde, hasta }: { id: string; desde: string; hasta: string }) {
  const actividad = useConsulta(`actividad:${desde}:${hasta}`, (senal) =>
    desde && hasta ? servicioReportes.actividad(desde, hasta, senal) : Promise.resolve(null),
  )
  const titulo = useId()
  if (actividad.error) return <Aviso tipo="error">{actividad.error}</Aviso>
  if (!actividad.datos) return <Cargando texto="Cargando la actividad…" />
  const propia = actividad.datos.personas.find((p) => p.cuenta_id === id)
  return (
    <section
      aria-labelledby={titulo}
      className="flex flex-col gap-3 rounded-lg border border-borde bg-superficie p-4"
    >
      <h2 id={titulo} className="text-base font-semibold text-texto">
        Resumen de actividad
      </h2>
      <p className="text-xs text-texto-suave">
        Cuánto registró en el periodo. Es informativo: no mide ni califica el trabajo.
      </p>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        {CONTEOS.map(([clave, texto]) => (
          <div key={clave} className="rounded bg-fondo p-2">
            <dt className="text-xs text-texto-suave">{texto}</dt>
            <dd className="text-lg font-semibold text-texto">{propia ? propia[clave] : 0}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
