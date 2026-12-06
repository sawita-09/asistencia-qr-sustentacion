import { ThumbsDown, ThumbsUp, X } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioAsistente } from '../../services/asistente'
import type { RespuestaAsistente } from '../../types/asistente'
import { type EstudianteElegido, useAsistente } from './usoAsistente'

/** Una línea que es un paso numerado de la ayuda. */
const PASO = /^\d+\.\s+/

const MAXIMO = 300
// Si las frecuentes no cargan, igual hay botones (RF-ASE-08).
const FRECUENTES_BASE = [
  '¿Cuántos faltaron hoy?',
  '¿Quiénes llegaron tarde hoy?',
  '¿Quiénes no han marcado todavía?',
  '¿Hay alertas nuevas?',
  '¿Cómo justifico una falta?',
]

/**
 * La conversación con el asistente (F17), igual en la ventanita flotante (compacta) y en la
 * pantalla completa: preguntas frecuentes, mensajes, respuesta con atajos y la caja de texto.
 */
export function ConversacionAsistente({
  compacta = false,
  alSeguirAtajo,
}: {
  compacta?: boolean
  /** Al tocar un atajo (la ventanita se cierra en el celular para dejar ver la pantalla). */
  alSeguirAtajo?: () => void
}) {
  const { turnos, ocupado, estudiante, elegirEstudiante, preguntar, valorar } = useAsistente()
  const frecuentes = useConsulta('asistente-frecuentes', (senal) =>
    servicioAsistente.frecuentes(senal),
  )
  const [texto, setTexto] = useState('')
  const final = useRef<HTMLDivElement>(null)
  const botones = frecuentes.datos?.length ? frecuentes.datos : FRECUENTES_BASE

  useEffect(() => {
    final.current?.scrollIntoView?.({ block: 'end' })
  }, [turnos])

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    if (!texto.trim() || ocupado) return
    void preguntar(texto)
    setTexto('')
  }

  return (
    <div className={`flex min-h-0 flex-1 flex-col ${compacta ? 'gap-3' : 'gap-5'}`}>
      <div
        className={`flex min-h-0 flex-1 flex-col gap-3 ${compacta ? 'overflow-y-auto pr-1' : ''}`}
      >
        <p className="text-xs text-texto-suave">
          Escribe como te salga, también el nombre del estudiante: el sistema lo reconoce y lo tapa.
          No escribas DNI ni teléfonos. Tu pregunta se guarda 90 días para mejorar el asistente y
          solo la ve la administración; nada sale del sistema ni se cambia nada.
        </p>

        {estudiante ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-texto-suave">Preguntas sobre:</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-primario-suave px-3 py-1 font-medium text-primario">
              {estudiante.nombre}
              <button
                type="button"
                aria-label="Dejar de preguntar sobre este estudiante"
                className="rounded-full p-0.5 hover:bg-primario/10"
                onClick={() => elegirEstudiante(null)}
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </span>
          </div>
        ) : null}

        {!compacta || turnos.length === 0 ? (
          <section aria-labelledby="titulo-frecuentes" className="flex flex-col gap-2">
            <h2 id="titulo-frecuentes" className="text-sm font-semibold text-texto">
              Tus preguntas frecuentes
            </h2>
            <div className="flex flex-wrap gap-2">
              {botones.map((frase) => (
                <Boton
                  key={frase}
                  variante="secundario"
                  className={compacta ? 'min-h-0 px-3 py-1.5 text-xs' : ''}
                  disabled={ocupado}
                  onClick={() => void preguntar(frase)}
                >
                  {frase}
                </Boton>
              ))}
            </div>
          </section>
        ) : null}

        <section
          aria-label="Conversación con el asistente"
          aria-live="polite"
          className="flex flex-col gap-4"
        >
          {turnos.map((turno) => (
            <article key={turno.id} className="flex flex-col gap-2">
              <p className="max-w-[85%] self-end rounded-2xl rounded-br-sm bg-primario px-4 py-2 text-sm text-sobre-primario">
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
                  alSeguirAtajo={alSeguirAtajo}
                />
              ) : null}
            </article>
          ))}
          <div ref={final} />
        </section>
      </div>

      <form onSubmit={enviar} className="flex items-end gap-2">
        <label className="flex flex-1 flex-col gap-1 text-sm font-medium text-texto">
          Tu pregunta
          <input
            type="text"
            value={texto}
            maxLength={MAXIMO}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Escribe tu pregunta…"
            className="min-h-11 rounded-lg border border-borde bg-campo px-3 text-base font-normal"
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
  alSeguirAtajo,
}: {
  respuesta: RespuestaAsistente
  valoracion: boolean | undefined
  alElegir: (candidato: EstudianteElegido) => void
  alSugerir: (frase: string) => void
  alValorar: (util: boolean) => void
  alSeguirAtajo?: () => void
}) {
  const sinEntender = respuesta.tipo === 'no_entendida' || respuesta.tipo === 'sin_servicio'
  return (
    <div className="flex max-w-[95%] flex-col gap-3 rounded-2xl rounded-bl-sm border border-borde bg-superficie px-4 py-3 text-sm text-texto">
      <p>{respuesta.texto}</p>
      {respuesta.lineas.length && respuesta.lineas.every((l) => PASO.test(l)) ? (
        // Los pasos de una pantalla («1. Elige la fecha…»): lista numerada.
        <ol className="list-decimal space-y-1 pl-5">
          {respuesta.lineas.map((linea) => (
            <li key={linea}>{linea.replace(PASO, '')}</li>
          ))}
        </ol>
      ) : respuesta.lineas.length ? (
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
        <Link
          to="/estudiantes"
          onClick={alSeguirAtajo}
          className="font-medium text-primario underline"
        >
          Buscar al estudiante
        </Link>
      ) : null}
      {respuesta.atajos.length ? (
        <div className="flex flex-wrap gap-2">
          {respuesta.atajos.map((atajo) => (
            <Link
              key={atajo.ruta + atajo.texto}
              to={atajo.ruta}
              onClick={alSeguirAtajo}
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
