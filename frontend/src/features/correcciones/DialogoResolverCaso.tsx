import { useState } from 'react'

import { servicioCorrecciones } from '../../services/correcciones'
import { ETIQUETA_TIPO_CASO, type CasoRevision } from '../../types/correcciones'
import { DialogoMotivo } from '../organizacion/DialogoMotivo'
import { fechaLegible } from '../organizacion/formato'
import { describirCaso } from './reglas'

/** Cerrar un caso en revisión con una resolución auditada (RF-REV-01). Bandeja y ficha. */
export function DialogoResolverCaso({
  caso,
  alCerrar,
  alCompletar,
}: {
  caso: CasoRevision
  alCerrar: () => void
  alCompletar: (caso: CasoRevision) => void
}) {
  const [decision, setDecision] = useState<'RESUELTO' | 'DESCARTADO' | ''>('')
  return (
    <DialogoMotivo
      abierto
      titulo="Cerrar el caso"
      descripcion={`${ETIQUETA_TIPO_CASO[caso.tipo]}. ${describirCaso(caso, fechaLegible)}`}
      textoBoton="Cerrar caso"
      etiquetaMotivo="Resolución"
      validar={() => (decision ? null : 'Elige si quedó resuelto o se descarta.')}
      ejecutar={(operationId, resolucion) =>
        servicioCorrecciones.resolverCaso(
          operationId,
          caso.id,
          decision as 'RESUELTO' | 'DESCARTADO',
          resolucion,
        )
      }
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium text-texto">El caso queda</legend>
        <div className="flex flex-wrap gap-2">
          {(['RESUELTO', 'DESCARTADO'] as const).map((d) => (
            <label
              key={d}
              className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                decision === d ? 'border-primario bg-primario-suave' : 'border-borde'
              }`}
            >
              <input
                type="radio"
                name="decision-caso"
                value={d}
                checked={decision === d}
                onChange={() => setDecision(d)}
                className="accent-primario"
              />
              {d === 'RESUELTO' ? 'Resuelto (se corrigió)' : 'Descartado (no requería cambios)'}
            </label>
          ))}
        </div>
      </fieldset>
    </DialogoMotivo>
  )
}
