import {
  ArrowLeft,
  ArrowRightLeft,
  FilePen,
  FilePlus2,
  LogOut,
  Pencil,
  Sparkles,
  UserRoundPlus,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'

import { tieneAlgunRol, useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { useConsulta } from '../../hooks/useConsulta'
import { useMisTutorias } from '../../hooks/useMisTutorias'
import { servicioCorrecciones } from '../../services/correcciones'
import { servicioEstudiantes } from '../../services/estudiantes'
import {
  ETIQUETA_ORIGEN,
  ABREVIATURA_TIPO_DOCUMENTO,
  ETIQUETA_TIPO_DOCUMENTO,
  type Advertencia,
  type AsignacionEstudiante,
  type Documento,
  type EstudianteDetalle,
} from '../../types/estudiantes'
import {
  fechaDeInstanteLegible,
  fechaLegible,
  hoyIso,
  instanteLegible,
} from '../organizacion/formato'
import {
  DialogoCambiarAula,
  DialogoDatosEstudiante,
  DialogoDocumento,
  DialogoIncorporar,
  DialogoTerminar,
} from './DialogosFicha'
import { AlertasDelEstudiante } from '../alertas/AlertasDelEstudiante'
import { useAlertasEstudiante, useMarcasPatron } from '../alertas/marcasPatron'
import { RiesgoDelEstudiante } from '../riesgo/RiesgoDelEstudiante'
import { useAsistenteOpcional } from '../asistente/usoAsistente'
import { SeccionApoderados } from '../apoderados/SeccionApoderados'
import { CasosDelEstudiante } from '../correcciones/CasosDelEstudiante'
import { PanelJustificaciones } from '../correcciones/PanelJustificaciones'
import { PanelSuspensiones } from '../correcciones/PanelSuspensiones'
import { estadoSuspension } from '../correcciones/reglas'
import { AsistenciaEstudiante } from './AsistenciaEstudiante'
import { CalendarioEstudiante } from './CalendarioEstudiante'
import { textoAula } from './aula'

type Accion =
  | { tipo: 'datos' | 'agregar-documento' | 'cambiar-aula' | 'terminar' | 'incorporar' }
  | { tipo: 'corregir-documento'; documento: Documento }
  | null

/**
 * Ficha del estudiante: datos, documentos y asignaciones con su historial. Desde
 * ella, el administrador y el auxiliar registran suspensiones y justificaciones,
 * corrigen un día y cierran sus casos en revisión (N-178).
 */
export function FichaEstudiantePage() {
  const { id = '' } = useParams()
  const cuenta = useCuenta()
  const gestiona = tieneAlgunRol(cuenta.roles, ['ADMIN', 'AUXILIAR'])
  const asistente = useAsistenteOpcional()
  // N-210: la tutora ve y revoca los apoderados de los estudiantes de su aula.
  const tutorias = useMisTutorias()
  const consulta = useConsulta(
    `estudiante-${id}`,
    (senal) => servicioEstudiantes.obtener(id, senal),
    { soloDeEstaClave: true },
  )
  const [accion, setAccion] = useState<Accion>(null)
  const [aviso, setAviso] = useState<{ exito: string; advertencias: Advertencia[] } | null>(null)
  // Sube cuando cambia una suspensión o un caso, para refrescar el estado de arriba.
  const [version, setVersion] = useState(0)
  const estudiante = consulta.datos
  // La tutora de su aula, también antes del primer día: vale el aula próxima (N-215).
  const tutoraDelAula =
    tutorias?.includes((estudiante?.aula ?? estudiante?.proxima_aula)?.id ?? '') ?? false
  // Alertas abiertas (quien las ve): el bloque de la ficha y, en F18, los días de sus patrones
  // marcados en el calendario, con una sola petición.
  const alertas = useAlertasEstudiante(id, gestiona || tutoraDelAula)
  const marcas = useMarcasPatron(alertas.datos?.filas)
  // F17: con la ficha abierta, el asistente pregunta sobre este estudiante sin tocar ningún
  // botón (observación de la responsable, 02-12-2026); al salir de la ficha se suelta solo.
  const elegirEnAsistente = asistente?.elegirEstudiante
  const puedePreguntar = !!estudiante && (gestiona || tutoraDelAula)
  const nombreCompleto = estudiante ? `${estudiante.apellidos}, ${estudiante.nombres}` : ''
  useEffect(() => {
    if (puedePreguntar && elegirEnAsistente && estudiante?.id) {
      elegirEnAsistente({ id: estudiante.id, nombre: nombreCompleto })
    }
  }, [puedePreguntar, elegirEnAsistente, estudiante?.id, nombreCompleto])

  function completado(exito: string, advertencias: Advertencia[] = []) {
    setAviso({ exito, advertencias })
    consulta.recargar()
  }

  if (consulta.error && !estudiante) {
    return (
      <div className="mx-auto flex max-w-4xl flex-col items-start gap-3">
        <Volver />
        <Aviso tipo="error">{consulta.error}</Aviso>
        <Boton variante="secundario" onClick={consulta.recargar}>
          Reintentar
        </Boton>
      </div>
    )
  }
  if (!estudiante) {
    return <Cargando texto="Cargando ficha…" />
  }

  // La asignación vigente o, si no la hay, la próxima: sobre ella actúan el cambio y el término.
  const hoy = hoyIso()
  const actual =
    estudiante.asignaciones?.find((a) => a.vigente) ??
    estudiante.asignaciones?.find((a) => a.inicio > hoy) ??
    null

  const vigente = estudiante.asignaciones?.find((a) => a.vigente) ?? null
  const esSuTutora = !gestiona && tutoraDelAula

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5">
      <Volver />
      <header
        className="flex flex-wrap items-start justify-between gap-3"
        data-ayuda="pantalla:ficha-estudiante:cabecera"
      >
        <div>
          <p className="font-mono text-sm text-texto-suave">{estudiante.codigo}</p>
          <h1 className="text-2xl font-semibold text-texto">
            {estudiante.apellidos}, {estudiante.nombres}
          </h1>
          <p className="mt-1 text-sm text-texto-suave">
            {estudiante.aula || estudiante.proxima_aula
              ? `Aula: ${textoAula(estudiante)}`
              : 'Hoy no tiene aula asignada.'}
          </p>
        </div>
        {gestiona || esSuTutora ? (
          <div className="flex flex-wrap gap-2">
            {/* F17: abre la ventanita del asistente con este estudiante elegido. */}
            {asistente ? (
              <Boton
                variante="secundario"
                onClick={() =>
                  asistente.abrir({
                    id: estudiante.id,
                    nombre: `${estudiante.apellidos}, ${estudiante.nombres}`,
                  })
                }
              >
                <Sparkles className="size-4" aria-hidden="true" />
                Preguntar al asistente
              </Boton>
            ) : null}
            {gestiona ? (
              <>
                <Link
                  to={`/asistencia/correccion?estudiante=${estudiante.id}`}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-borde bg-superficie px-4 text-sm font-medium text-texto hover:bg-fondo"
                >
                  <FilePen className="size-4" aria-hidden="true" />
                  Corregir asistencia
                </Link>
                <Boton variante="secundario" onClick={() => setAccion({ tipo: 'datos' })}>
                  <Pencil className="size-4" aria-hidden="true" />
                  Corregir datos
                </Boton>
              </>
            ) : null}
          </div>
        ) : null}
      </header>
      {gestiona ? <EstadoSuspension estudianteId={estudiante.id} version={version} /> : null}

      {aviso ? (
        <div className="flex flex-col gap-2">
          <Aviso tipo="exito">{aviso.exito}</Aviso>
          {aviso.advertencias.map((a) => (
            <Aviso key={a.codigo} tipo="aviso">
              {a.mensaje}
            </Aviso>
          ))}
        </div>
      ) : null}
      {gestiona ? (
        <CasosDelEstudiante
          estudianteId={estudiante.id}
          alCambiar={() => setVersion((v) => v + 1)}
        />
      ) : null}
      {gestiona ? <AlertasDelEstudiante estudianteId={estudiante.id} alertas={alertas} /> : null}
      {/* F19 (solo demostración): el servidor decide; el tutor solo ve a los de su aula. */}
      {gestiona || tutoraDelAula ? <RiesgoDelEstudiante estudianteId={estudiante.id} /> : null}

      {vigente ? <AsistenciaEstudiante estudianteId={estudiante.id} asignacion={vigente} /> : null}

      {/* N-230: el docente de curso no lo ve. */}
      {gestiona || esSuTutora ? (
        <CalendarioEstudiante estudianteId={estudiante.id} marcas={marcas} />
      ) : null}

      {esSuTutora ? (
        <SeccionApoderados estudianteId={estudiante.id} estudianteNombres={estudiante.nombres} />
      ) : null}

      {gestiona ? (
        <>
          <PanelSuspensiones
            estudiante={estudiante}
            enFicha
            alCambiar={() => setVersion((v) => v + 1)}
          />
          <PanelJustificaciones estudiante={estudiante} enFicha />
          <SeccionApoderados estudianteId={estudiante.id} estudianteNombres={estudiante.nombres} />
          <Seccion titulo="Datos personales" ancla="pantalla:ficha-estudiante:datos">
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <Dato etiqueta="Fecha de nacimiento">
                {estudiante.fecha_nacimiento ? fechaLegible(estudiante.fecha_nacimiento) : '—'}
              </Dato>
              <Dato etiqueta="Documento principal">
                <span className="font-mono">{estudiante.documento?.numero ?? '—'}</span>
              </Dato>
              <Dato etiqueta="Registrado">
                {estudiante.creado_en ? instanteLegible(estudiante.creado_en) : '—'}
              </Dato>
            </dl>
          </Seccion>

          <Seccion
            titulo="Documentos"
            accion={
              <Boton variante="texto" onClick={() => setAccion({ tipo: 'agregar-documento' })}>
                <FilePlus2 className="size-4" aria-hidden="true" />
                Agregar documento
              </Boton>
            }
          >
            <ul className="divide-y divide-borde text-sm">
              {(estudiante.documentos ?? []).map((documento) => (
                <li
                  key={documento.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <div>
                    <p
                      className={
                        documento.estado === 'ANULADO' ? 'text-texto-suave line-through' : ''
                      }
                    >
                      <span
                        className="mr-2 inline-flex rounded bg-fondo px-1.5 py-0.5 text-xs font-medium text-texto-suave"
                        title={ETIQUETA_TIPO_DOCUMENTO[documento.tipo]}
                      >
                        {ABREVIATURA_TIPO_DOCUMENTO[documento.tipo]}
                      </span>
                      <span className="font-mono">{documento.numero}</span>
                    </p>
                    {documento.estado === 'ANULADO' ? (
                      <p className="text-xs text-texto-suave">
                        Corregido el{' '}
                        {documento.anulado_en ? instanteLegible(documento.anulado_en) : '—'}:{' '}
                        {documento.motivo_anulacion}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    {documento.estado === 'VIGENTE' ? (
                      <>
                        <Insignia tono="exito">Vigente</Insignia>
                        <Boton
                          variante="texto"
                          onClick={() => setAccion({ tipo: 'corregir-documento', documento })}
                          aria-label={`Corregir ${ETIQUETA_TIPO_DOCUMENTO[documento.tipo]}`}
                        >
                          Corregir
                        </Boton>
                      </>
                    ) : (
                      <Insignia tono="neutro">Anulado</Insignia>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Seccion>

          <Seccion
            ancla="pantalla:ficha-estudiante:aulas"
            titulo="Aulas asignadas"
            accion={
              <div className="flex flex-wrap gap-1">
                {actual ? (
                  <>
                    <Boton variante="texto" onClick={() => setAccion({ tipo: 'cambiar-aula' })}>
                      <ArrowRightLeft className="size-4" aria-hidden="true" />
                      Cambiar de aula
                    </Boton>
                    <Boton variante="texto" onClick={() => setAccion({ tipo: 'terminar' })}>
                      <LogOut className="size-4" aria-hidden="true" />
                      Traslado o retiro
                    </Boton>
                  </>
                ) : null}
                <Boton variante="texto" onClick={() => setAccion({ tipo: 'incorporar' })}>
                  <UserRoundPlus className="size-4" aria-hidden="true" />
                  Incorporar
                </Boton>
              </div>
            }
          >
            <HistorialAsignaciones estudiante={estudiante} />
          </Seccion>
        </>
      ) : null}

      {gestiona ? (
        <>
          <DialogoDatosEstudiante
            estudiante={accion?.tipo === 'datos' ? estudiante : null}
            alCerrar={() => setAccion(null)}
            alCompletar={() => completado('Datos corregidos.')}
          />
          <DialogoDocumento
            estudiante={estudiante}
            abierto={accion?.tipo === 'agregar-documento' || accion?.tipo === 'corregir-documento'}
            documento={accion?.tipo === 'corregir-documento' ? accion.documento : null}
            alCerrar={() => setAccion(null)}
            alCompletar={(texto) => completado(texto)}
          />
          {actual && accion?.tipo === 'cambiar-aula' ? (
            <DialogoCambiarAula
              estudiante={estudiante}
              actual={actual}
              esAdmin={tieneAlgunRol(cuenta.roles, ['ADMIN'])}
              abierto
              alCerrar={() => setAccion(null)}
              alCompletar={(r) => completado('Cambio de aula registrado.', r.advertencias)}
            />
          ) : null}
          {actual && accion?.tipo === 'terminar' ? (
            <DialogoTerminar
              estudiante={estudiante}
              actual={actual}
              esAdmin={tieneAlgunRol(cuenta.roles, ['ADMIN'])}
              abierto
              alCerrar={() => setAccion(null)}
              alCompletar={() => completado('Término de la asignación registrado.')}
            />
          ) : null}
          <DialogoIncorporar
            estudiante={estudiante}
            abierto={accion?.tipo === 'incorporar'}
            alCerrar={() => setAccion(null)}
            alCompletar={(r) => completado('Incorporación registrada.', r.advertencias)}
          />
        </>
      ) : null}
    </div>
  )
}

/** Arriba de la ficha: si está suspendido hoy (o lo estará), y hasta cuándo (N-178). */
function EstadoSuspension({ estudianteId, version }: { estudianteId: string; version: number }) {
  const consulta = useConsulta(`suspension-estado:${estudianteId}:${version}`, (senal) =>
    servicioCorrecciones.suspensiones(estudianteId, senal),
  )
  const hoy = hoyIso()
  const lista = consulta.datos ?? []
  const vigente = lista.find((s) => estadoSuspension(s, hoy) === 'VIGENTE')
  const programada = lista.find((s) => estadoSuspension(s, hoy) === 'PROGRAMADA')
  if (vigente) {
    return (
      <Aviso tipo="error">
        Suspendido hasta el {fechaLegible(vigente.hasta_efectivo)}: el escáner y el registro manual
        rechazan su ingreso.
      </Aviso>
    )
  }
  if (programada) {
    return (
      <Aviso tipo="aviso">
        Suspensión programada del {fechaLegible(programada.desde)} al{' '}
        {fechaLegible(programada.hasta_efectivo)}.
      </Aviso>
    )
  }
  return null
}

function HistorialAsignaciones({ estudiante }: { estudiante: EstudianteDetalle }) {
  const asignaciones = estudiante.asignaciones ?? []
  const anuladas = estudiante.asignaciones_anuladas ?? []
  return (
    <>
      {asignaciones.length === 0 ? (
        <p className="text-sm text-texto-suave">Sin aulas asignadas.</p>
      ) : (
        <ListaAsignaciones asignaciones={asignaciones} />
      )}
      {anuladas.length > 0 ? (
        <div className="mt-3 border-t border-borde pt-3">
          <h3 className="text-sm font-semibold text-texto">Asignaciones anuladas</h3>
          <ol className="divide-y divide-borde text-sm">
            {anuladas.map((a) => (
              <li key={a.id} className="py-2">
                <p className="font-medium">
                  {a.aula} · {a.anio} <Insignia tono="aviso">Anulada</Insignia>
                </p>
                <p className="text-texto-suave">
                  Era del {fechaLegible(a.inicio)} al {fechaLegible(a.fin)}. Anulada el{' '}
                  {fechaDeInstanteLegible(a.anulada_en)}
                  {a.anulada_por ? ` por ${a.anulada_por}` : ''}: {a.motivo}
                </p>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </>
  )
}

function ListaAsignaciones({ asignaciones }: { asignaciones: AsignacionEstudiante[] }) {
  return (
    <ol className="divide-y divide-borde text-sm">
      {[...asignaciones].reverse().map((a) => (
        <li key={a.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
          <div>
            <p className="font-medium">
              {a.aula.nombre} · {a.aula.anio}
            </p>
            <p className="text-texto-suave">
              Del {fechaLegible(a.inicio)} al {fechaLegible(a.fin)} · {ETIQUETA_ORIGEN[a.origen]}
            </p>
            {a.causa_termino ? (
              <p className="text-xs text-texto-suave">
                Término: {a.causa_descripcion ?? a.causa_termino}
                {a.motivo_termino ? ` — ${a.motivo_termino}` : ''}
              </p>
            ) : null}
          </div>
          {a.vigente ? <Insignia tono="exito">Vigente</Insignia> : null}
        </li>
      ))}
    </ol>
  )
}

function Volver() {
  return (
    <Link
      to="/estudiantes"
      className="inline-flex items-center gap-1 text-sm text-primario hover:underline"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      Estudiantes
    </Link>
  )
}

function Seccion({
  titulo,
  accion,
  children,
  ancla,
}: {
  titulo: string
  accion?: React.ReactNode
  children: React.ReactNode
  /** Ancla del recorrido de la pantalla (N-188). */
  ancla?: string
}) {
  return (
    <section
      className="rounded-lg border border-borde bg-superficie p-4"
      aria-label={titulo}
      data-ayuda={ancla}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-texto">{titulo}</h2>
        {accion}
      </div>
      {children}
    </section>
  )
}

function Dato({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-texto-suave">{etiqueta}</dt>
      <dd>{children}</dd>
    </div>
  )
}
