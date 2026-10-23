import { Plus, Users } from 'lucide-react'
import { useState } from 'react'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioFamilia } from '../../services/familia'
import {
  ETIQUETA_ESTADO_VINCULO,
  ETIQUETA_PARENTESCO,
  type EstadoVinculo,
} from '../../types/familia'
import { instanteLegible } from '../organizacion/formato'
import { DialogoAgregarEstudiante } from './DialogoAgregarEstudiante'

const TONO: Record<EstadoVinculo, 'aviso' | 'exito' | 'peligro' | 'neutro'> = {
  PENDIENTE: 'aviso',
  APROBADO: 'exito',
  RECHAZADO: 'peligro',
  REVOCADO: 'neutro',
}

/**
 * «Mi familia»: las solicitudes del apoderado (N-114). El nombre del estudiante solo
 * aparece cuando la institución aprueba el vínculo. La usan la cuenta de familia y
 * el personal que también es apoderado (ADR-14).
 */
export function MiFamiliaPage() {
  const resumen = useConsulta('familia-resumen', (senal) => servicioFamilia.resumen(senal))
  const [agregando, setAgregando] = useState(false)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const solicitudes = resumen.datos?.solicitudes ?? []

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
            <Users className="size-6" aria-hidden="true" />
            Mi familia
          </h1>
          <p className="mt-1 text-sm text-texto-suave">
            Tus hijas e hijos en el colegio. La institución revisa cada solicitud; puede tardar
            hasta cinco días hábiles.
          </p>
        </div>
        <Boton onClick={() => setAgregando(true)} className="shrink-0" disabled={!resumen.datos}>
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

      {solicitudes.length > 0 ? (
        <ul className="flex flex-col gap-3" aria-label="Solicitudes">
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
              {s.motivo ? <p className="text-texto">Motivo: {s.motivo}</p> : null}
            </li>
          ))}
        </ul>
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
