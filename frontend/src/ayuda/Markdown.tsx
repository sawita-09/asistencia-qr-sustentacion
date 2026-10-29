import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router'

type Props = {
  texto: string
  /** Cargar las imágenes de inmediato (el manual para imprimir): las perezosas salen en blanco. */
  imagenesInmediatas?: boolean
}

type Bloque =
  | { tipo: 'titulo'; nivel: 1 | 2 | 3; texto: string }
  | { tipo: 'parrafo'; texto: string }
  | { tipo: 'lista'; ordenada: boolean; elementos: string[] }
  | { tipo: 'cita'; texto: string }
  | { tipo: 'imagen'; alt: string; src: string }

const INICIO_ELEMENTO = /^(?:[-*]|\d+\.)\s+/
const IMAGEN_SOLA = /^!\[([^\]]*)\]\(([^)\s]+)\)$/

/**
 * Divide el Markdown en bloques. Solo lo que usan los capítulos (N-187): títulos,
 * párrafos, listas, citas e imágenes. Las líneas seguidas sin línea en blanco
 * continúan el párrafo o el elemento de lista anterior.
 */
function bloques(texto: string): Bloque[] {
  const resultado: Bloque[] = []
  let actual: Bloque | null = null
  const cerrar = () => {
    if (actual) resultado.push(actual)
    actual = null
  }
  for (const linea of texto.split('\n')) {
    const limpia = linea.trim()
    if (limpia === '') {
      cerrar()
      continue
    }
    const titulo = /^(#{1,3})\s+(.*)$/.exec(limpia)
    if (titulo) {
      cerrar()
      resultado.push({ tipo: 'titulo', nivel: titulo[1]!.length as 1 | 2 | 3, texto: titulo[2]! })
      continue
    }
    const imagen = IMAGEN_SOLA.exec(limpia)
    if (imagen) {
      cerrar()
      resultado.push({ tipo: 'imagen', alt: imagen[1]!, src: imagen[2]! })
      continue
    }
    if (INICIO_ELEMENTO.test(limpia)) {
      const ordenada = /^\d/.test(limpia)
      const contenido = limpia.replace(INICIO_ELEMENTO, '')
      if (actual?.tipo === 'lista' && actual.ordenada === ordenada) {
        actual.elementos.push(contenido)
      } else {
        cerrar()
        actual = { tipo: 'lista', ordenada, elementos: [contenido] }
      }
      continue
    }
    if (limpia.startsWith('>')) {
      const contenido = limpia.replace(/^>\s?/, '')
      if (actual?.tipo === 'cita') actual.texto += ` ${contenido}`
      else {
        cerrar()
        actual = { tipo: 'cita', texto: contenido }
      }
      continue
    }
    // Continuación (línea sangrada o seguida) del bloque anterior, o párrafo nuevo.
    if (actual?.tipo === 'lista') {
      actual.elementos[actual.elementos.length - 1] += ` ${limpia}`
    } else if (actual?.tipo === 'parrafo' || actual?.tipo === 'cita') {
      actual.texto += ` ${limpia}`
    } else {
      cerrar()
      actual = { tipo: 'parrafo', texto: limpia }
    }
  }
  cerrar()
  return resultado
}

const ENLINEA = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g

/** Negrita, código y enlaces dentro de una línea. Todo lo demás es texto literal. */
function enLinea(texto: string): ReactNode[] {
  return texto.split(ENLINEA).map((parte, i) => {
    if (parte.startsWith('**') && parte.endsWith('**')) {
      return <strong key={i}>{parte.slice(2, -2)}</strong>
    }
    if (parte.startsWith('`') && parte.endsWith('`')) {
      return (
        <code key={i} className="rounded bg-fondo px-1 py-0.5 text-[0.9em]">
          {parte.slice(1, -1)}
        </code>
      )
    }
    const enlace = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(parte)
    if (enlace) {
      const [, rotulo, destino] = enlace as unknown as [string, string, string]
      const clase = 'font-medium text-primario underline'
      return destino.startsWith('/') ? (
        <Link key={i} to={destino} className={clase}>
          {rotulo}
        </Link>
      ) : (
        <a key={i} href={destino} target="_blank" rel="noopener noreferrer" className={clase}>
          {rotulo}
        </a>
      )
    }
    return <Fragment key={i}>{parte}</Fragment>
  })
}

/** Muestra un capítulo de la ayuda escrito en Markdown, sin HTML embebido. */
export function Markdown({ texto, imagenesInmediatas = false }: Props) {
  return (
    <div className="flex flex-col gap-3 text-sm leading-relaxed text-texto">
      {bloques(texto).map((b, i) => {
        switch (b.tipo) {
          case 'titulo': {
            if (b.nivel === 1) {
              return (
                <h1 key={i} className="text-2xl font-semibold">
                  {enLinea(b.texto)}
                </h1>
              )
            }
            if (b.nivel === 2) {
              return (
                <h2 key={i} className="mt-2 text-lg font-semibold">
                  {enLinea(b.texto)}
                </h2>
              )
            }
            return (
              <h3 key={i} className="mt-1 font-semibold">
                {enLinea(b.texto)}
              </h3>
            )
          }
          case 'parrafo':
            return <p key={i}>{enLinea(b.texto)}</p>
          case 'lista': {
            const elementos = b.elementos.map((e, j) => <li key={j}>{enLinea(e)}</li>)
            return b.ordenada ? (
              <ol key={i} className="list-decimal space-y-1 pl-5">
                {elementos}
              </ol>
            ) : (
              <ul key={i} className="list-disc space-y-1 pl-5">
                {elementos}
              </ul>
            )
          }
          case 'cita':
            return (
              <blockquote key={i} className="border-l-4 border-primario/40 pl-3 text-texto-suave">
                {enLinea(b.texto)}
              </blockquote>
            )
          case 'imagen':
            return (
              <img
                key={i}
                src={b.src}
                alt={b.alt}
                loading={imagenesInmediatas ? 'eager' : 'lazy'}
                className="max-w-full rounded-lg border border-borde"
              />
            )
        }
      })}
    </div>
  )
}
