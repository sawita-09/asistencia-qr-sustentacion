/** Reglas puras del formulario institucional. */
import {
  CAMPOS_INSTITUCION,
  type CampoInstitucion,
  type Institucion,
} from '../../types/organizacion'

/** Solo los campos distintos de los guardados (el servidor conserva el resto). */
export function cambiosInstitucion(
  guardada: Institucion,
  formulario: Record<CampoInstitucion, string>,
): Partial<Record<CampoInstitucion, string>> {
  const cambios: Partial<Record<CampoInstitucion, string>> = {}
  for (const { campo } of CAMPOS_INSTITUCION) {
    const valor = formulario[campo].trim()
    if (valor !== guardada[campo]) cambios[campo] = valor
  }
  return cambios
}
