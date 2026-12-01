import { Sparkles } from 'lucide-react'
import { useEffect } from 'react'

import { EncabezadoPagina } from '../../components/EncabezadoPagina'
import { useEstudianteElegido } from '../estudiantes/useEstudianteElegido'
import { ConversacionAsistente } from './ConversacionAsistente'
import { useAsistente } from './usoAsistente'

/**
 * El asistente a pantalla completa («Ampliar» desde la ventanita). Comparte la conversación con
 * la ventanita flotante (ProveedorAsistente). Con `?estudiante=<id>` empieza con ese estudiante.
 */
export function AsistentePage() {
  const { elegido } = useEstudianteElegido()
  const { elegirEstudiante, cerrar } = useAsistente()

  useEffect(() => {
    cerrar()
  }, [cerrar])
  useEffect(() => {
    if (elegido) {
      elegirEstudiante({ id: elegido.id, nombre: `${elegido.apellidos}, ${elegido.nombres}` })
    }
  }, [elegido, elegirEstudiante])

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5">
      <EncabezadoPagina
        Icono={Sparkles}
        titulo="Asistente"
        descripcion="Pregunta como lo escribirías: «¿cuántos faltaron hoy en 5to A?», «¿Ana Quispe vino hoy?». Responde con los datos del sistema y te lleva a la pantalla para actuar. También lo abres desde el botón redondo de abajo a la derecha."
      />
      <ConversacionAsistente />
    </div>
  )
}
