import { Sparkles, ThumbsDown, ThumbsUp, X } from 'lucide-react'
import { type FormEvent, useRef, useState } from 'react'
import { Link } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { EncabezadoPagina } from '../../components/EncabezadoPagina'
import { useConsulta } from '../../hooks/useConsulta'
import { ErrorApi } from '../../services/api'
import { servicioAsistente } from '../../services/asistente'
import type { RespuestaAsistente } from '../../types/asistente'
import { useEstudianteElegido } from '../estudiantes/useEstudianteElegido'

const MAXIMO = 300
// Si las frecuentes no cargan, igual hay botones (RF-ASE-08).
const FRECUENTES_BASE = [
  '¿Cuántos faltaron hoy?',
  '¿Quiénes llegaron tarde hoy?',
  '¿Quiénes no han marcado todavía?',
  '¿Hay alertas nuevas?',
  '¿Cómo justifico una falta?',
]

type Turno = {
  id: number
  frase: string
  /** Sobre quién se preguntó, si se eligió (buscador, ficha o lista de candidatos). */
  sobre: string | null
  estado: 'cargando' | 'listo' | 'error'
  respuesta?: RespuestaAsistente
  error?: string
  valoracion?: boolean
}

/**
 * Asistente de consultas del personal (F17, Base §6.17, ADR-18). La persona escribe como le
 * sale; el sistema tapa los nombres antes de enviar la frase al modelo, que solo la clasifica.
 * Los datos y los permisos los pone el servidor. Los atajos llevan a la pantalla: aquí no se
 * guarda nada.
 */
export function AsistentePage() {
  const { elegido, elegir } = useEstudianteElegido()
  const frecuentes = useConsulta('asistente-frecuentes', (senal) =>
    servicioAsistente.frecuentes(senal),
  )
  const [texto, setTexto] = useState('')
  const [turnos, setTurnos] = useState<Turno[]>([])
  const siguiente = useRef(1)
  const ocupado = turnos.some((t) => t.estado === 'cargando')

  async function preguntar(frase: string, estudiante?: { id: string; nombre: string } | null) {
    const limpia = frase.trim()
    if (!limpia || ocupado) return
    const sobre =
      estudiante ??
      (elegido ? { id: elegido.id, nombre: `${elegido.apellidos}, ${elegido.nombres}` } : null)
    const id = siguiente.current++
    setTurnos((previos) => [
      ...previos,
      { id, frase: limpia, sobre: sobre?.nombre ?? null, estado: 'cargando' },
    ])
    setTexto('')
    try {
      const respuesta = await servicioAsistente.preguntar(limpia, sobre?.id ?? null)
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
  }

  async function valorar(turno: Turno, util: boolean) {
    if (!turno.respuesta?.uso_id) return
    setTurnos((previos) => previos.map((t) => (t.id === turno.id ? { ...t, valoracion: util } : t)))
    try {
      await servicioAsistente.valorar(turno.respuesta.uso_id, util)
    } catch {
      // La valoración es opcional: si no se guarda, no se interrumpe a la persona.
    }
  }

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    void preguntar(texto)
  }

  const botones = frecuentes.datos?.length ? frecuentes.datos : FRECUENTES_BASE

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5">
      <EncabezadoPagina
        Icono={Sparkles}
        titulo="Asistente"
        descripcion="Pregunta como lo escribirías: «¿cuántos faltaron hoy en 5to A?», «¿Ana Quispe vino hoy?». Responde con los datos del sistema y te lleva a la pantalla para actuar."
      />

      <Aviso tipo="info">
        Puedes escribir el nombre del estudiante: el sistema lo reconoce sin enviarlo fuera. No
        escribas DNI, teléfonos ni otros datos personales. El asistente no guarda tu pregunta ni
        cambia nada: lo hace siempre una persona en su pantalla.
      </Aviso>

      {elegido ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-texto-suave">Preguntas sobre:</span>
          <span className="inline-flex items-center gap-1 rounded-full bg-primario-suave px-3 py-1 font-medium text-primario">
            {elegido.apellidos}, {elegido.nombres}
            <button
              type="button"
              aria-label="Dejar de preguntar sobre este estudiante"
              className="rounded-full p-0.5 hover:bg-primario/10"
              onClick={() => elegir(null)}
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </span>
        </div>
      ) : null}

      <section aria-labelledby="titulo-frecuentes" className="flex flex-col gap-2">
        <h2 id="titulo-frecuentes" className="text-sm font-semibold text-texto">
          Tus preguntas frecuentes
        </h2>
        <div className="flex flex-wrap gap-2">
          {botones.map((frase) => (
            <Boton
              key={frase}
              variante="secundario"
              disabled={ocupado}
              onClick={() => void preguntar(frase)}
            >
              {frase}
            </Boton>
          ))}
        </div>
      </section>

      <section
        aria-label="Conversación con el asistente"
        aria-live="polite"
        className="flex flex-col gap-4"
      >
        {turnos.map((turno) => (
          <article key={turno.id} className="flex flex-col gap-2">
            <p className="self-end rounded-2xl rounded-br-sm bg-primario px-4 py-2 text-sm text-sobre-primario">
              {turno.frase}
              {turno.sobre ? (
                <span className="block text-xs opacity-80">Sobre: {turno.sobre}</span>
              ) : null}
            </p>
            {turno.estado === 'cargando' ? (
              <p className="text-sm text-texto-suave">Buscando la respuesta…</p>
            ) : turno.estado === 'error' ? (
              <Aviso tipo="error">{turno.error}</Aviso>
            ) : turno.respuesta ? (
              <RespuestaTarjeta
                respuesta={turno.respuesta}
                valoracion={turno.valoracion}
                alElegir={(candidato) => void preguntar(turno.frase, candidato)}
                alSugerir={(frase) => void preguntar(frase)}
                alValorar={(util) => void valorar(turno, util)}
              />
            ) : null}
          </article>
        ))}
      </section>

      <form onSubmit={enviar} className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="flex flex-1 flex-col gap-1 text-sm font-medium text-texto">
          Tu pregunta
          <input
            type="text"
            value={texto}
            maxLength={MAXIMO}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Escribe tu pregunta…"
            className="rounded-md border border-borde bg-campo px-3 py-2 text-base font-normal"
          />
        </label>
        <Boton type="submit" cargando={ocupado} disabled={!texto.trim()}>
          Preguntar
        </Boton>
      </form>
    </div>
  )
}

function RespuestaTarjeta({
  respuesta,
  valoracion,
  alElegir,
  alSugerir,
  alValorar,
}: {
  respuesta: RespuestaAsistente
  valoracion: boolean | undefined
  alElegir: (candidato: { id: string; nombre: string }) => void
  alSugerir: (frase: string) => void
  alValorar: (util: boolean) => void
}) {
  const sinEntender = respuesta.tipo === 'no_entendida' || respuesta.tipo === 'sin_servicio'
  return (
    <div className="flex flex-col gap-3 rounded-2xl rounded-bl-sm border border-borde bg-superficie px-4 py-3 text-sm text-texto">
      <p>{respuesta.texto}</p>
      {respuesta.lineas.length ? (
        <ul className="list-disc space-y-0.5 pl-5">
          {respuesta.lineas.map((linea) => (
            <li key={linea}>{linea}</li>
          ))}
        </ul>
      ) : null}
      {respuesta.candidatos.length ? (
        <div className="flex flex-col gap-1">
          {respuesta.candidatos.map((candidato) => (
            <Boton
              key={candidato.id}
              variante="secundario"
              className="justify-start"
              onClick={() => alElegir(candidato)}
            >
              {candidato.nombre}
            </Boton>
          ))}
        </div>
      ) : null}
      {respuesta.tipo === 'elegir_estudiante' && !respuesta.candidatos.length ? (
        <Link to="/estudiantes" className="font-medium text-primario underline">
          Buscar al estudiante
        </Link>
      ) : null}
      {respuesta.atajos.length ? (
        <div className="flex flex-wrap gap-2">
          {respuesta.atajos.map((atajo) => (
            <Link
              key={atajo.ruta + atajo.texto}
              to={atajo.ruta}
              className="rounded-md border border-primario px-3 py-1.5 font-medium text-primario hover:bg-primario-suave"
            >
              {atajo.texto}
            </Link>
          ))}
        </div>
      ) : null}
      {sinEntender ? (
        <div className="flex flex-wrap gap-2">
          {respuesta.sugerencias.map((frase) => (
            <Boton key={frase} variante="texto" onClick={() => alSugerir(frase)}>
              {frase}
            </Boton>
          ))}
        </div>
      ) : null}
      {respuesta.uso_id && !sinEntender ? (
        <div className="flex items-center gap-2 border-t border-borde pt-2 text-xs text-texto-suave">
          {valoracion === undefined ? (
            <>
              <span>¿Te sirvió?</span>
              <Boton variante="texto" aria-label="Me sirvió" onClick={() => alValorar(true)}>
                <ThumbsUp className="size-4" aria-hidden="true" />
              </Boton>
              <Boton variante="texto" aria-label="No me sirvió" onClick={() => alValorar(false)}>
                <ThumbsDown className="size-4" aria-hidden="true" />
              </Boton>
            </>
          ) : (
            <span>Gracias, lo tendremos en cuenta.</span>
          )}
        </div>
      ) : null}
    </div>
  )
}
