import { Ban } from 'lucide-react'

import { Aviso } from '../../components/Aviso'
import { BuscadorEstudiante } from '../estudiantes/BuscadorEstudiante'
import { useEstudianteElegido } from '../estudiantes/useEstudianteElegido'
import { PanelSuspensiones } from './PanelSuspensiones'

/**
 * Suspensiones individuales (Base §6.7). El auxiliar y el administrador las
 * registran; solo el administrador las levanta o autoriza fechas de excepción
 * (RF-SUS-04, N-24). Mientras rige, el ingreso del estudiante se rechaza.
 */
export function SuspensionesPage() {
  const { elegido, error, elegir } = useEstudianteElegido()

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <Ban className="size-6" aria-hidden="true" />
          Suspensiones
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Suspensiones autorizadas por la institución. Mientras rigen, el escáner y el registro
          manual rechazan el ingreso. Los días siguen contando: sin justificación, falta.
        </p>
      </div>

      <BuscadorEstudiante elegido={elegido} alElegir={elegir} />
      {error ? <Aviso tipo="error">{error}</Aviso> : null}
      {elegido ? <PanelSuspensiones key={elegido.id} estudiante={elegido} /> : null}
    </div>
  )
}
