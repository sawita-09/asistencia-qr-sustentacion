import { ArrowRight, CalendarCheck, CircleDashed, Plus, UserRound, Users } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation } from 'react-router'

import { useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { TarjetaDato } from '../../components/TarjetaDato'
import { REFRESCO_AUTOMATICO_MS, useConsulta } from '../../hooks/useConsulta'
import { DialogoMotivo } from '../organizacion/DialogoMotivo'
import { servicioFamilia } from '../../services/familia'
import {
  ETIQUETA_ESTADO_VINCULO,
  ETIQUETA_PARENTESCO,
  type EstadoVinculo,
  type HijoFamilia,
  type Solicitud,
} from '../../types/familia'
import { hoyIso, instanteLegible } from '../organizacion/formato'
import { AvisosDispositivo } from './AvisosDispositivo'
import { DialogoAgregarEstudiante } from './DialogoAgregarEstudiante'
import {
  CLASES_TONO,
  ESTADO_DIA,
  cifrasHoy,
  fechaCorta,
  fechaLarga,
  iniciales,
  resumenDia,
} from './presentacion'

const TONO: Record<EstadoVinculo, 'aviso' | 'exito' | 'peligro' | 'neutro'> = {
  PENDIENTE: 'aviso',
  APROBADO: 'exito',
  RECHAZADO: 'peligro',
  REVOCADO: 'neutro',
  RETIRADO: 'neutro',
}

/** N-121: el motivo es interno; la familia ve siempre este texto. */
const TEXTO_CERRADA: Partial<Record<EstadoVinculo, string>> = {
  RECHAZADO: 'No se pudo aprobar. Acércate a la institución.',
  REVOCADO: 'El vínculo ya no está vigente. Acércate a la institución.',
}

/**
 * «Mi familia»: la portada del apoderado (N-114, N-141). Arriba, las cifras de hoy; luego
 * una tarjeta por hija o hijo con vínculo aprobado (estado, ingreso y salida de hoy) que
 * lleva a su asistencia; abajo, las solicitudes de vinculación y los avisos al celular. El
 * nombre del estudiante solo aparece cuando la institución aprueba el vínculo. La usan la
 * cuenta de familia y el personal que también es apoderado (ADR-14).
 */
export function MiFamiliaPage() {
  const cuenta = useCuenta()
  const resumen = useConsulta('familia-resumen', (senal) => servicioFamilia.resumen(senal), {
    refrescarCadaMs: REFRESCO_AUTOMATICO_MS,
  })
  // N-141: cada hijo aprobado con su estado de hoy.
  const hijos = useConsulta('familia-hijos', (senal) => servicioFamilia.estudiantes(senal), {
    refrescarCadaMs: REFRESCO_AUTOMATICO_MS,
  })
  const base = useLocation().pathname.startsWith('/mi-familia') ? '/mi-familia' : '/familia'
  const [agregando, setAgregando] = useState(false)
  const [retirando, setRetirando] = useState<Solicitud | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const solicitudes = resumen.datos?.solicitudes ?? []
  const hoy = hoyIso()
  const cifras = hijos.datos && hijos.datos.length > 0 ? cifrasHoy(hijos.datos) : null

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div data-ayuda="pantalla:mi-familia:titulo">
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
            <Users className="size-6" aria-hidden="true" />
            Mi familia
          </h1>
          <p className="mt-1 text-sm text-texto-suave">
            Hola, {cuenta.nombres}. Aquí sigues la asistencia de tus hijas e hijos en el colegio.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Link
            to={`${base}/mis-datos`}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-borde bg-superficie px-4 text-sm font-medium text-texto hover:bg-fondo"
          >
            <UserRound className="size-4" aria-hidden="true" />
            Mis datos
          </Link>
          <Boton
            onClick={() => setAgregando(true)}
            disabled={!resumen.datos}
            data-ayuda="pantalla:mi-familia:agregar"
          >
            <Plus className="size-4" aria-hidden="true" />
            Agregar estudiante
          </Boton>
        </div>
      </div>

      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}
      {resumen.error ? <Aviso tipo="error">{resumen.error}</Aviso> : null}
      {hijos.error ? <Aviso tipo="error">{hijos.error}</Aviso> : null}
      {!resumen.datos && !resumen.error ? <Cargando texto="Cargando tus solicitudes…" /> : null}

      {cifras ? (
        <div className="grid gap-3 sm:grid-cols-3" aria-label="Resumen de hoy">
          <TarjetaDato
            titulo="Estudiantes vinculados"
            valor={cifras.vinculados}
            detalle="Con vínculo aprobado por el colegio"
            Icono={Users}
          />
          <TarjetaDato
            titulo="Con asistencia hoy"
            valor={`${cifras.presentes} de ${cifras.vinculados}`}
            detalle="Ingreso registrado en el día"
            Icono={CalendarCheck}
          />
          <TarjetaDato
            titulo="Sin registro hoy"
            valor={cifras.sinRegistro}
            detalle="No significa falta: el colegio lo confirma al cerrar el día"
            Icono={CircleDashed}
          />
        </div>
      ) : null}

      {hijos.datos && hijos.datos.length > 0 ? (
        <section aria-labelledby="titulo-hijos" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="titulo-hijos" className="text-lg font-semibold text-texto">
              Mis hijos
            </h2>
            <p className="text-sm text-texto-suave">{fechaLarga(hoy)}</p>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Mis hijos">
            {hijos.datos.map((h) => (
              <li key={h.id} className="flex">
                <TarjetaHijo hijo={h} ruta={`${base}/estudiantes/${h.id}`} hoy={hoy} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <section
          aria-labelledby="titulo-solicitudes"
          className="flex flex-col gap-3 rounded-lg border border-borde bg-superficie p-4"
          data-ayuda="pantalla:mi-familia:solicitudes"
        >
          <h2 id="titulo-solicitudes" className="text-base font-semibold text-texto">
            Solicitudes de vinculación
          </h2>
          {resumen.datos && solicitudes.length === 0 ? (
            <p className="text-sm text-texto-suave">Todavía no agregaste a ningún estudiante.</p>
          ) : null}
          {solicitudes.length > 0 ? (
            <ul className="flex flex-col divide-y divide-borde" aria-label="Solicitudes">
              {solicitudes.map((s) => (
                <li key={s.id} className="flex flex-col gap-1 py-3 text-sm first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-texto">
                      {s.estudiante
                        ? `${s.estudiante.apellidos}, ${s.estudiante.nombres}`
                        : `Estudiante de ${s.grado}.º ${s.seccion}`}
                    </span>
                    <Insignia tono={TONO[s.estado]}>{ETIQUETA_ESTADO_VINCULO[s.estado]}</Insignia>
                  </div>
                  <p className="text-texto-suave">
                    {s.grado}.º {s.seccion} ·{' '}
                    {s.parentesco === 'OTRO'
                      ? s.parentesco_otro
                      : ETIQUETA_PARENTESCO[s.parentesco]}{' '}
                    · enviada {instanteLegible(s.solicitado_en)}
                  </p>
                  {TEXTO_CERRADA[s.estado] ? (
                    <p className="text-texto">{TEXTO_CERRADA[s.estado]}</p>
                  ) : null}
                  {s.estado === 'PENDIENTE' || s.estado === 'APROBADO' ? (
                    <div className="flex justify-end">
                      <Boton variante="texto" onClick={() => setRetirando(s)}>
                        {s.estado === 'PENDIENTE' ? 'Retirar solicitud' : 'Dejar de ser apoderado'}
                      </Boton>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          <p className="rounded-lg bg-fondo px-3 py-2 text-xs text-texto-suave">
            El colegio revisa cada solicitud; la aprobación puede tardar hasta cinco días hábiles.
          </p>
        </section>

        {/* Avisos al celular (F11e): solo para quien ya es apoderado (N-163). */}
        {resumen.datos?.apoderado ? <AvisosDispositivo /> : null}
      </div>

      {retirando ? (
        <DialogoMotivo
          abierto
          peligro
          titulo={retirando.estado === 'PENDIENTE' ? 'Retirar solicitud' : 'Dejar de ser apoderado'}
          descripcion={
            retirando.estado === 'PENDIENTE'
              ? 'La institución ya no la revisará. Podrás volver a solicitarlo más adelante.'
              : 'Dejarás de ver la información de este estudiante. Podrás volver a solicitarlo más adelante.'
          }
          textoBoton={retirando.estado === 'PENDIENTE' ? 'Retirar' : 'Dejar de ser apoderado'}
          requiereMotivo={false}
          ejecutar={(operationId) => servicioFamilia.retirar(operationId, retirando.id)}
          alCerrar={() => setRetirando(null)}
          alCompletar={() => {
            setMensaje('Listo.')
            resumen.recargar()
          }}
        />
      ) : null}

      {agregando && resumen.datos ? (
        <DialogoAgregarEstudiante
          esApoderado={resumen.datos.apoderado !== null}
          alCerrar={() => setAgregando(false)}
          alCompletar={() => {
            setMensaje('Solicitud enviada. Te avisaremos aquí cuando la institución la revise.')
            resumen.recargar()
          }}
        />
      ) : null}
    </div>
  )
}

/** Tarjeta de una hija o un hijo: estado de hoy, ingreso y salida; toda ella lleva a su asistencia. */
function TarjetaHijo({ hijo, ruta, hoy }: { hijo: HijoFamilia; ruta: string; hoy: string }) {
  const estado = ESTADO_DIA[hijo.hoy.estado]
  const parentesco =
    hijo.parentesco === 'OTRO' ? hijo.parentesco_otro : ETIQUETA_PARENTESCO[hijo.parentesco]
  return (
    <Link
      to={ruta}
      className="flex w-full flex-col rounded-lg border border-borde bg-superficie transition-shadow hover:shadow-md focus-visible:ring-2 focus-visible:ring-primario motion-reduce:transition-none"
    >
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <span
            aria-hidden="true"
            className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primario-suave text-sm font-bold text-primario"
          >
            {iniciales(hijo.nombres, hijo.apellidos)}
          </span>
          <span className="text-xs text-texto-suave">{hijo.codigo}</span>
        </div>
        <div className="min-w-0">
          <p className="text-lg leading-tight font-semibold text-texto">
            {hijo.apellidos}, {hijo.nombres}
          </p>
          <p className="mt-1 text-xs text-texto-suave">
            {hijo.aula ?? 'Sin aula vigente'}
            {parentesco ? ` · ${parentesco}` : ''}
          </p>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-borde pt-3">
          <span className="text-xs text-texto-suave">Hoy, {fechaCorta(hoy)}</span>
          <span className={`rounded px-2 py-0.5 text-xs font-medium ${CLASES_TONO[estado.tono]}`}>
            {resumenDia(hijo.hoy)}
          </span>
        </div>
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <div>
            <dt className="text-xs text-texto-suave">Ingreso</dt>
            <dd className="font-medium text-texto">{hijo.hoy.hora_ingreso ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-texto-suave">Salida</dt>
            <dd className="font-medium text-texto">{hijo.hoy.hora_salida ?? 'Sin registro'}</dd>
          </div>
        </dl>
      </div>
      <span className="flex items-center justify-between rounded-b-lg border-t border-borde bg-fondo px-4 py-2 text-sm font-medium text-primario">
        Ver asistencia
        <ArrowRight className="size-4" aria-hidden="true" />
      </span>
    </Link>
  )
}
