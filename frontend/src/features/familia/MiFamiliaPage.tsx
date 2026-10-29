import { ChevronRight, Plus, Users } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { useConsulta } from '../../hooks/useConsulta'
import { DialogoMotivo } from '../organizacion/DialogoMotivo'
import { servicioFamilia } from '../../services/familia'
import {
  ETIQUETA_ESTADO_VINCULO,
  ETIQUETA_PARENTESCO,
  type EstadoVinculo,
  type Solicitud,
} from '../../types/familia'
import { instanteLegible } from '../organizacion/formato'
import { AvisosDispositivo } from './AvisosDispositivo'
import { DialogoAgregarEstudiante } from './DialogoAgregarEstudiante'
import { CLASES_TONO, ESTADO_DIA, resumenDia } from './presentacion'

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
 * «Mi familia»: las solicitudes del apoderado (N-114). El nombre del estudiante solo
 * aparece cuando la institución aprueba el vínculo. La usan la cuenta de familia y
 * el personal que también es apoderado (ADR-14).
 */
export function MiFamiliaPage() {
  const resumen = useConsulta('familia-resumen', (senal) => servicioFamilia.resumen(senal))
  // N-141: cada hijo aprobado con su estado de hoy.
  const hijos = useConsulta('familia-hijos', (senal) => servicioFamilia.estudiantes(senal))
  const base = useLocation().pathname.startsWith('/mi-familia') ? '/mi-familia' : '/familia'
  const [agregando, setAgregando] = useState(false)
  const [retirando, setRetirando] = useState<Solicitud | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const solicitudes = resumen.datos?.solicitudes ?? []

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div data-ayuda="pantalla:mi-familia:titulo">
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
            <Users className="size-6" aria-hidden="true" />
            Mi familia
          </h1>
          <p className="mt-1 text-sm text-texto-suave">
            Tus hijas e hijos en el colegio. La institución revisa cada solicitud; puede tardar
            hasta cinco días hábiles.
          </p>
        </div>
        <Boton
          onClick={() => setAgregando(true)}
          className="shrink-0"
          disabled={!resumen.datos}
          data-ayuda="pantalla:mi-familia:agregar"
        >
          <Plus className="size-4" aria-hidden="true" />
          Agregar estudiante
        </Boton>
      </div>

      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}
      {resumen.error ? <Aviso tipo="error">{resumen.error}</Aviso> : null}
      {!resumen.datos && !resumen.error ? <Cargando texto="Cargando tus solicitudes…" /> : null}
      {resumen.datos && solicitudes.length === 0 ? (
        <p className="rounded-lg border border-borde bg-superficie p-4 text-sm text-texto-suave">
          Todavía no agregaste a ningún estudiante.
        </p>
      ) : null}

      {/* Avisos al celular (F11e): solo para quien ya es apoderado (N-163). */}
      {resumen.datos?.apoderado ? <AvisosDispositivo /> : null}

      {hijos.error ? <Aviso tipo="error">{hijos.error}</Aviso> : null}
      {hijos.datos && hijos.datos.length > 0 ? (
        <section aria-labelledby="titulo-hijos" className="flex flex-col gap-2">
          <h2 id="titulo-hijos" className="text-base font-semibold text-texto">
            Hoy
          </h2>
          <ul className="flex flex-col gap-2" aria-label="Mis hijos">
            {hijos.datos.map((h) => (
              <li key={h.id}>
                <Link
                  to={`${base}/estudiantes/${h.id}`}
                  className="flex items-center gap-3 rounded-lg border border-borde bg-superficie p-4 hover:bg-fondo"
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="font-semibold text-texto">
                      {h.apellidos}, {h.nombres}
                    </span>
                    <span className="text-xs text-texto-suave">{h.aula ?? 'Sin aula vigente'}</span>
                    <span
                      className={`self-start rounded px-2 py-0.5 text-sm font-medium ${CLASES_TONO[ESTADO_DIA[h.hoy.estado].tono]}`}
                    >
                      {resumenDia(h.hoy)}
                    </span>
                  </span>
                  <ChevronRight className="size-5 shrink-0 text-texto-suave" aria-hidden="true" />
                  <span className="sr-only">Ver asistencia</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {solicitudes.length > 0 ? (
        <ul
          className="flex flex-col gap-3"
          aria-label="Solicitudes"
          data-ayuda="pantalla:mi-familia:solicitudes"
        >
          {solicitudes.map((s) => (
            <li
              key={s.id}
              className="flex flex-col gap-1 rounded-lg border border-borde bg-superficie p-4 text-sm"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Insignia tono={TONO[s.estado]}>{ETIQUETA_ESTADO_VINCULO[s.estado]}</Insignia>
                <span className="font-semibold text-texto">
                  {s.estudiante
                    ? `${s.estudiante.apellidos}, ${s.estudiante.nombres}`
                    : `Estudiante de ${s.grado}.º ${s.seccion}`}
                </span>
              </div>
              <p className="text-texto-suave">
                {s.grado}.º {s.seccion} ·{' '}
                {s.parentesco === 'OTRO' ? s.parentesco_otro : ETIQUETA_PARENTESCO[s.parentesco]} ·
                enviada {instanteLegible(s.solicitado_en)}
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
