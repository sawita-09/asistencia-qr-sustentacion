import { createContext, useContext } from 'react'

import type { RespuestaAsistente } from '../../types/asistente'

export type EstudianteElegido = { id: string; nombre: string }

export type Turno = {
  id: number
  frase: string
  /** Sobre quién se preguntó, si se eligió (ficha, lista de candidatos). */
  sobre: string | null
  estado: 'cargando' | 'listo' | 'error'
  respuesta?: RespuestaAsistente
  error?: string
  valoracion?: boolean
}

export type ValorAsistente = {
  abierto: boolean
  /** Abre la ventanita; con un estudiante, las preguntas serán sobre él. */
  abrir: (estudiante?: EstudianteElegido | null) => void
  cerrar: () => void
  alternar: () => void
  turnos: Turno[]
  ocupado: boolean
  estudiante: EstudianteElegido | null
  elegirEstudiante: (estudiante: EstudianteElegido | null) => void
  preguntar: (frase: string, estudiante?: EstudianteElegido | null) => Promise<void>
  valorar: (turno: Turno, util: boolean) => Promise<void>
  nuevaConversacion: () => void
}

export const ContextoAsistente = createContext<ValorAsistente | null>(null)

export function useAsistente(): ValorAsistente {
  const valor = useContext(ContextoAsistente)
  if (!valor) throw new Error('useAsistente se usa dentro de ProveedorAsistente')
  return valor
}

/** Para pantallas que pueden estar fuera del proveedor (por ejemplo, en pruebas aisladas). */
export function useAsistenteOpcional(): ValorAsistente | null {
  return useContext(ContextoAsistente)
}
