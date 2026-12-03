import { Link } from 'react-router'

import { Insignia } from '../../components/Insignia'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioRiesgo } from '../../services/riesgo'
import { ETIQUETA_NIVEL_RIESGO } from '../../types/riesgo'
import { fechaLegible } from '../organizacion/formato'
import { avisoModelo, factorLegible, probabilidadLegible, TONO_RIESGO } from './reglas'

/**
 * Riesgo estimado del estudiante en su ficha (F19, RF-PRE-04): probabilidad, nivel y sus 3
 * factores. Lo ven quienes ven las alertas; el servidor decide. Sin 40 días evaluables o con la
 * predicción apagada, la sección no aparece.
 */
export function RiesgoDelEstudiante({ estudianteId }: { estudianteId: string }) {
  const consulta = useConsulta(`riesgo-estudiante:${estudianteId}`, (senal) =>
    servicioRiesgo.deEstudiante(estudianteId, senal),
  )
  const datos = consulta.datos
  if (!datos || !datos.activa || !datos.prediccion) return null
  const p = datos.prediccion
  return (
    <section
      aria-label="Riesgo estimado de inasistencia"
      className="flex flex-col gap-3 rounded-lg border border-borde bg-superficie p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-texto">Riesgo estimado de inasistencia</h2>
        <Link to="/asistencia/riesgo" className="text-sm font-medium text-primario hover:underline">
          Ver la lista
        </Link>
      </div>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Insignia tono={TONO_RIESGO[p.nivel]}>{ETIQUETA_NIVEL_RIESGO[p.nivel]}</Insignia>
        <span className="text-base font-semibold text-texto">
          {probabilidadLegible(p.probabilidad)}
        </span>
        <span className="text-texto-suave">
          de acumular 3 o más faltas sin justificar en sus próximos 20 días (al{' '}
          {fechaLegible(p.fecha)}, con {p.dias} días evaluables)
        </span>
      </p>
      <ul className="list-disc pl-5 text-sm text-texto" aria-label="Factores que más pesan">
        {p.factores.map((f) => (
          <li key={f.nombre}>{factorLegible(f)}</li>
        ))}
      </ul>
      <p className="text-xs text-texto-suave">
        {avisoModelo(datos.modelo)} Es una estimación para decidir a quién mirar primero; no es un
        diagnóstico ni una sanción y la familia no la ve.
      </p>
    </section>
  )
}
