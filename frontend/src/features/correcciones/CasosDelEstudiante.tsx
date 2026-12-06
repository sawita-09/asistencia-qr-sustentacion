import { useState } from 'react'
import { Link } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioCorrecciones } from '../../services/correcciones'
import {
  ETIQUETA_ESTADO_CASO,
  ETIQUETA_TIPO_CASO,
  type CasoRevision,
} from '../../types/correcciones'
import { fechaLegible, instanteLegible } from '../organizacion/formato'
import { DialogoResolverCaso } from './DialogoResolverCaso'
import { describirCaso } from './reglas'

/**
 * Casos en revisión abiertos de un estudiante, en su ficha (N-178): se ven y se
 * cierran ahí mismo. Sin casos abiertos, la sección no aparece.
 */
export function CasosDelEstudiante({
  estudianteId,
  alCambiar,
}: {
  estudianteId: string
  alCambiar?: () => void
}) {
  const [resolviendo, setResolviendo] = useState<CasoRevision | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const casos = useConsulta(`casos-estudiante:${estudianteId}`, (senal) =>
    servicioCorrecciones.casos(
      { estado: 'ABIERTO', estudiante_id: estudianteId, limite: 20, desplazamiento: 0 },
      senal,
    ),
  )
  const filas = casos.datos?.filas ?? []
  if (casos.error) return <Aviso tipo="error">{casos.error}</Aviso>
  if (filas.length === 0 && !mensaje) return null

  return (
    <section
      aria-label="Registros por revisar"
      className="flex flex-col gap-3 rounded-lg border border-aviso bg-aviso-suave p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-texto">Registros por revisar</h2>
        <Link to="/asistencia/casos" className="text-sm font-medium text-primario hover:underline">
          Ver la bandeja
        </Link>
      </div>
      <p className="text-sm text-texto-suave">
        Situaciones que el sistema no corrige solo. Revisa la asistencia (por ejemplo, en «Corregir
        asistencia») y cierra cada caso explicando qué se hizo.
      </p>
      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}
      {filas.length === 0 ? (
        <p className="text-sm text-texto-suave">Ya no tiene casos abiertos.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {filas.map((c) => (
            <li
              key={c.id}
              className="flex flex-col gap-2 rounded-lg border border-borde bg-superficie p-3 text-sm sm:flex-row sm:items-start sm:justify-between"
            >
              <div className="flex flex-col gap-1">
                <span className="font-semibold text-texto">{ETIQUETA_TIPO_CASO[c.tipo]}</span>
                <span className="text-texto">{describirCaso(c, fechaLegible)}</span>
                <span className="text-xs text-texto-suave">
                  abierto {instanteLegible(c.creado_en)}
                  {c.creado_por ? ` · ${c.creado_por}` : ''}
                </span>
              </div>
              <Boton variante="secundario" onClick={() => setResolviendo(c)}>
                Cerrar caso
              </Boton>
            </li>
          ))}
        </ul>
      )}
      {resolviendo ? (
        <DialogoResolverCaso
          caso={resolviendo}
          alCerrar={() => setResolviendo(null)}
          alCompletar={(c) => {
            setMensaje(`Caso ${ETIQUETA_ESTADO_CASO[c.estado].toLowerCase()}.`)
            casos.recargar()
            alCambiar?.()
          }}
        />
      ) : null}
    </section>
  )
}
