import { useState } from 'react'
import { useSearchParams } from 'react-router'

import { useConsulta } from '../../hooks/useConsulta'
import { servicioEstudiantes } from '../../services/estudiantes'
import type { EstudianteResumen } from '../../types/estudiantes'

/**
 * Estudiante elegido en una pantalla de corrección. Si se llega desde la ficha
 * o la relación diaria (`?estudiante=<id>`), empieza ya elegido (N-178); el
 * buscador lo puede cambiar.
 */
export function useEstudianteElegido() {
  const [parametros] = useSearchParams()
  const id = parametros.get('estudiante')
  const [elegido, setElegido] = useState<EstudianteResumen | null>(null)
  const [cambiado, setCambiado] = useState(false)
  const desdeDireccion = useConsulta(`estudiante-elegido:${id ?? ''}`, (senal) =>
    id ? servicioEstudiantes.obtener(id, senal) : Promise.resolve(null),
  )
  return {
    elegido: cambiado ? elegido : desdeDireccion.datos,
    error: cambiado ? null : desdeDireccion.error,
    elegir(estudiante: EstudianteResumen | null) {
      setCambiado(true)
      setElegido(estudiante)
    },
  }
}
