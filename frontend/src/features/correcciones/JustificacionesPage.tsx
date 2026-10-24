import { FileCheck } from 'lucide-react'

import { Aviso } from '../../components/Aviso'
import { BuscadorEstudiante } from '../estudiantes/BuscadorEstudiante'
import { useEstudianteElegido } from '../estudiantes/useEstudianteElegido'
import { PanelJustificaciones } from './PanelJustificaciones'

/**
 * Justificaciones ya aprobadas de forma presencial (RF-JUS-01/02): se registran
 * por estudiante con alcance y referencia, también por adelantado (N-22).
 * Convierten F en J y T en U; anularlas revierte el efecto. ADMIN y AUXILIAR.
 */
export function JustificacionesPage() {
  const { elegido, error, elegir } = useEstudianteElegido()

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <FileCheck className="size-6" aria-hidden="true" />
          Justificaciones
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Registra las justificaciones ya aprobadas en la institución. Una falta pasa a justificada
          (J) y una tardanza a tardanza justificada (U); el puntual no cambia.
        </p>
      </div>

      <BuscadorEstudiante elegido={elegido} alElegir={elegir} />
      {error ? <Aviso tipo="error">{error}</Aviso> : null}
      {elegido ? <PanelJustificaciones key={elegido.id} estudiante={elegido} /> : null}
    </div>
  )
}
