import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'

import { useCuenta } from '../../auth/contexto'
import { ErrorApi } from '../../services/api'
import { servicioAsistente } from '../../services/asistente'
import { guardar, leer } from './memoria'
import {
  ContextoAsistente,
  type EstudianteElegido,
  type Turno,
  type ValorAsistente,
} from './usoAsistente'

/**
 * Estado del asistente para todo el sistema (F17): la conversación sigue al cambiar de
 * pantalla, la ventanita flotante y la pantalla completa comparten la misma, y se guarda solo
 * en esta pestaña (memoria.ts).
 */
export function ProveedorAsistente({ children }: { children: ReactNode }) {
  const cuenta = useCuenta()
  const [abierto, setAbierto] = useState(false)
  const [turnos, setTurnos] = useState<Turno[]>(() =>
    leer<Turno>(cuenta.id).filter((t) => t.estado !== 'cargando'),
  )
  const [estudiante, setEstudiante] = useState<EstudianteElegido | null>(null)
  const siguiente = useRef(turnos.reduce((mayor, t) => Math.max(mayor, t.id), 0) + 1)
  const ocupado = turnos.some((t) => t.estado === 'cargando')

  useEffect(() => {
    guardar(
      cuenta.id,
      turnos.filter((t) => t.estado !== 'cargando'),
    )
  }, [cuenta.id, turnos])

  const preguntar = useCallback(
    async (frase: string, elegido?: EstudianteElegido | null) => {
      const limpia = frase.trim()
      if (!limpia) return
      const sobre = elegido ?? estudiante
      // La última pregunta entendida, para continuar la conversación (sin frase ni estudiante).
      const previa = [...turnos]
        .reverse()
        .find((t) => t.estado === 'listo' && t.respuesta?.intencion)?.respuesta
      const anterior = previa?.intencion
        ? { intencion: previa.intencion, ...previa.parametros }
        : null
      const id = siguiente.current++
      setTurnos((previos) => [
        ...previos,
        { id, frase: limpia, sobre: sobre?.nombre ?? null, estado: 'cargando' },
      ])
      try {
        const respuesta = await servicioAsistente.preguntar(limpia, sobre?.id ?? null, anterior)
        setTurnos((previos) =>
          previos.map((t) => (t.id === id ? { ...t, estado: 'listo', respuesta } : t)),
        )
      } catch (error) {
        const mensaje =
          error instanceof ErrorApi
            ? error.message
            : 'No se pudo hacer la pregunta. Intenta nuevamente.'
        setTurnos((previos) =>
          previos.map((t) => (t.id === id ? { ...t, estado: 'error', error: mensaje } : t)),
        )
      }
    },
    [estudiante, turnos],
  )

  const valorar = useCallback(async (turno: Turno, util: boolean) => {
    const usoId = turno.respuesta?.uso_id
    if (!usoId) return
    setTurnos((previos) => previos.map((t) => (t.id === turno.id ? { ...t, valoracion: util } : t)))
    try {
      await servicioAsistente.valorar(usoId, util)
    } catch {
      // La valoración es opcional: si no se guarda, no se interrumpe a la persona.
    }
  }, [])

  const abrir = useCallback((elegido?: EstudianteElegido | null) => {
    if (elegido !== undefined) setEstudiante(elegido)
    setAbierto(true)
  }, [])
  const cerrar = useCallback(() => setAbierto(false), [])
  const alternar = useCallback(() => setAbierto((a) => !a), [])

  const valor: ValorAsistente = {
    abierto,
    abrir,
    cerrar,
    alternar,
    turnos,
    ocupado,
    estudiante,
    elegirEstudiante: setEstudiante,
    preguntar,
    valorar,
    nuevaConversacion: () => {
      setTurnos([])
      setEstudiante(null)
    },
  }
  return <ContextoAsistente.Provider value={valor}>{children}</ContextoAsistente.Provider>
}
