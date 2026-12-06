import { marcaAula, type MisAulas } from '../hooks/useMisAulas'

type AulaBoton = { id: string; nombre: string; grado: number }

type Props = {
  aulas: readonly AulaBoton[]
  /** '' = todas · 'g:1' = un grado entero · 'a:<id>' = un aula. */
  valor: string
  alCambiar: (valor: string) => void
  /** La docente: «Todas mis aulas», sin grados enteros y con «tu tutoría» / «solo hoy». */
  misAulas?: MisAulas | null
  /** Sin «Todo N.º» donde la pantalla solo filtra por aula (Justificaciones, Alertas…). */
  conGrados?: boolean
  /** Sin el botón «todas» donde hay que elegir un aula sí o sí (Carnets). */
  sinTodas?: boolean
}

const claseBoton = (elegido: boolean) =>
  `inline-flex min-h-11 items-center rounded-lg border px-3 text-sm font-medium ${
    elegido
      ? 'border-primario bg-primario text-sobre-primario'
      : 'border-borde bg-superficie text-texto hover:bg-primario-suave'
  }`

/**
 * El aula con botones, una fila por grado, en vez de una lista desplegable (pedido de la
 * responsable, 05-12-2026: más rápido, sin abrir la lista y buscar). Mismo estilo que los
 * botones de «Estado»; el elegido queda azul (`aria-pressed`).
 */
export function BotonesAula({
  aulas,
  valor,
  alCambiar,
  misAulas = null,
  conGrados = true,
  sinTodas = false,
}: Props) {
  const grados = [...new Set(aulas.map((a) => a.grado))].sort((x, y) => x - y)
  const boton = (clave: string, texto: string) => (
    <button
      key={clave}
      type="button"
      aria-pressed={valor === clave}
      onClick={() => alCambiar(clave)}
      className={claseBoton(valor === clave)}
    >
      {texto}
    </button>
  )
  return (
    <div role="group" aria-label="Aula" className="flex flex-col gap-2">
      <p aria-hidden="true" className="text-sm font-medium text-texto">
        Aula
      </p>
      {sinTodas ? null : (
        <div className="flex flex-wrap gap-2">
          {boton('', misAulas ? 'Todas mis aulas' : 'Toda la secundaria')}
        </div>
      )}
      {grados.map((grado) => (
        <div key={grado} className="flex flex-wrap items-center gap-2">
          <span className="w-8 shrink-0 text-sm font-semibold text-texto-suave" aria-hidden="true">
            {grado}.º
          </span>
          {misAulas || !conGrados ? null : boton(`g:${grado}`, `Todo ${grado}.º`)}
          {aulas
            .filter((a) => a.grado === grado)
            .sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'))
            .map((a) => boton(`a:${a.id}`, `${a.nombre}${marcaAula(a.id, misAulas)}`))}
        </div>
      ))}
    </div>
  )
}
