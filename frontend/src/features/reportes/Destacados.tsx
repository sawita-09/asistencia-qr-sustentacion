/** Cuadros de estudiantes destacados: mejor asistencia, más tardanzas y más faltas. */
import type { LucideIcon } from 'lucide-react'
import { Clock, TriangleAlert, Trophy } from 'lucide-react'
import { Link } from 'react-router'

import { plural } from '../../lib/plural'
import type { Conteo } from '../../types/reportes'
import {
  type ConRegistro,
  type Grupo,
  masFaltas,
  masTardanzas,
  mejorAsistencia,
  tardanzas,
} from './destacados'
import { porcentajeLegible } from './formato'

type Fila = { id: string; nombre: string; dato: string }
type Tono = 'exito' | 'aviso' | 'peligro'

const COLOR: Record<Tono, string> = {
  exito: 'bg-exito-suave text-exito',
  aviso: 'bg-aviso-suave text-aviso',
  peligro: 'bg-peligro-suave text-peligro',
}

/** Tres cuadros (mejor asistencia, más tardanzas, más faltas) con N por grupo. */
export function DestacadosPorGrupo({
  grupos,
  porGrupo,
  de,
  consulta,
}: {
  grupos: Grupo[]
  porGrupo: number
  /** «?desde=…&hasta=…»: la ficha abre con el mismo periodo. */
  consulta: string
  /** «sección» o «grado», para los subtítulos. */
  de: string
}) {
  const cuadros: {
    titulo: string
    subtitulo: string
    Icono: LucideIcon
    tono: Tono
    elegir: (l: ConRegistro[]) => ConRegistro[]
    dato: (c: Conteo) => string
    vacio: string
  }[] = [
    {
      titulo: 'Mejor asistencia',
      subtitulo: `${porGrupo} por ${de}, con el % más alto`,
      Icono: Trophy,
      tono: 'exito',
      elegir: mejorAsistencia,
      dato: (c) => porcentajeLegible(c.porcentaje),
      vacio: 'Sin registros',
    },
    {
      titulo: 'Más tardanzas',
      subtitulo: `${porGrupo} por ${de} · tardanzas (T + U)`,
      Icono: Clock,
      tono: 'aviso',
      elegir: masTardanzas,
      dato: (c) => plural(tardanzas(c), 'tardanza', 'tardanzas'),
      vacio: 'Nadie con tardanzas',
    },
    {
      titulo: 'Más faltas',
      subtitulo: `${porGrupo} por ${de} · faltas (F)`,
      Icono: TriangleAlert,
      tono: 'peligro',
      elegir: masFaltas,
      dato: (c) => plural(c.faltas, 'falta', 'faltas'),
      vacio: 'Nadie con faltas',
    },
  ]

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {cuadros.map((c) => (
        <section
          key={c.titulo}
          aria-label={c.titulo}
          className="flex flex-col gap-3 rounded-xl border border-borde bg-superficie p-4"
        >
          <Encabezado
            titulo={c.titulo}
            subtitulo={c.subtitulo}
            Icono={c.Icono}
            color={COLOR[c.tono]}
          />
          {grupos.map((g) => {
            const filas = c
              .elegir(g.estudiantes)
              .slice(0, porGrupo)
              .map((r) => ({ id: r.id, nombre: r.nombre, dato: c.dato(r.conteo) }))
            return (
              <div key={g.clave} role="group" aria-label={g.titulo}>
                <h3 className="text-xs font-semibold tracking-wide text-texto-suave uppercase">
                  {g.titulo}
                </h3>
                {filas.length === 0 ? (
                  <p className="py-1.5 text-sm text-texto-suave">{c.vacio}</p>
                ) : (
                  <ListaPuestos filas={filas} color={COLOR[c.tono]} consulta={consulta} />
                )}
              </div>
            )
          })}
        </section>
      ))}
    </div>
  )
}

function Encabezado({
  titulo,
  subtitulo,
  Icono,
  color,
}: {
  titulo: string
  subtitulo: string
  Icono: LucideIcon
  color: string
}) {
  return (
    <div className="flex items-center gap-3">
      <span
        aria-hidden="true"
        className={`inline-flex size-9 shrink-0 items-center justify-center rounded-lg ${color}`}
      >
        <Icono className="size-5" />
      </span>
      <div>
        <h2 className="text-base font-semibold text-texto">{titulo}</h2>
        <p className="text-xs text-texto-suave">{subtitulo}</p>
      </div>
    </div>
  )
}

function ListaPuestos({
  filas,
  color,
  consulta,
}: {
  filas: Fila[]
  color: string
  consulta: string
}) {
  return (
    <ol className="flex flex-col divide-y divide-borde">
      {filas.map((f, i) => (
        <li key={f.id} className="flex items-center gap-3 py-2 text-sm">
          <span className="w-4 text-center font-semibold text-texto-suave">{i + 1}</span>
          <Link
            to={`/estudiantes/${f.id}${consulta}`}
            className="min-w-0 flex-1 truncate font-medium text-texto hover:text-primario hover:underline"
          >
            {f.nombre}
          </Link>
          <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold ${color}`}>
            {f.dato}
          </span>
        </li>
      ))}
    </ol>
  )
}

export function CuadroEstudiantes({
  titulo,
  subtitulo,
  Icono,
  tono,
  filas,
  resto,
  vacio,
  consulta,
}: {
  titulo: string
  subtitulo: string
  Icono: LucideIcon
  tono: Tono
  filas: { id: string; nombre: string; dato: string }[]
  resto: number
  vacio: string
  consulta: string
}) {
  const color = COLOR[tono]
  return (
    <section
      aria-label={titulo}
      className="flex flex-col gap-3 rounded-xl border border-borde bg-superficie p-4"
    >
      <Encabezado titulo={titulo} subtitulo={subtitulo} Icono={Icono} color={color} />
      {filas.length === 0 ? (
        <p className="text-sm text-texto-suave">{vacio}</p>
      ) : (
        <ListaPuestos filas={filas} color={color} consulta={consulta} />
      )}
      {resto > 0 ? <p className="text-xs text-texto-suave">y {resto} más sin faltas.</p> : null}
    </section>
  )
}
