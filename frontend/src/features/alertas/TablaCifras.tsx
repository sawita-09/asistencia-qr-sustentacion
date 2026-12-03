import type { Alerta, CifrasAula, CifrasRacha, CifrasTasa, Periodo } from '../../types/alertas'
import { fechaLegible, listaLegible } from '../organizacion/formato'
import { porcentajeLegible } from '../reportes/formato'
import { CifrasDiaSemana, CifrasFaltanJuntos } from './CifrasPatron'
import { azarLegible, decimalLegible, fraccionLegible } from './reglas'

function periodo(p: { desde: string | null; hasta: string | null }): string {
  return p.desde && p.hasta ? `${fechaLegible(p.desde)} a ${fechaLegible(p.hasta)}` : '—'
}

const celda = 'px-2 py-1.5 text-left align-top'

/** Las cifras que sostienen la alerta, en una tabla corta (RF-ALE-03). */
export function TablaCifras({ alerta }: { alerta: Alerta }) {
  if (!alerta.cifras) return null
  if (alerta.tipo === 'FALTAS' || alerta.tipo === 'TARDANZAS') {
    const c = alerta.cifras as unknown as CifrasTasa
    const fila = (p: Periodo) => fraccionLegible(p.x, p.n)
    const ritmo =
      c.cumple_propia && c.base === 'PROPIA' ? 'con su ritmo habitual' : 'con el ritmo de su aula'
    return (
      <div className="flex flex-col gap-2 text-sm">
        <div className="overflow-x-auto">
          <table aria-label="Cifras de la alerta" className="w-full min-w-[28rem] border-collapse">
            <thead>
              <tr className="border-b border-borde text-xs text-texto-suave">
                <th scope="col" className={celda}></th>
                <th scope="col" className={celda}>
                  Reciente
                </th>
                <th scope="col" className={celda}>
                  Lo habitual en el estudiante
                </th>
                <th scope="col" className={celda}>
                  Su aula
                </th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-borde">
                <th scope="row" className={`${celda} font-medium text-texto`}>
                  {alerta.tipo === 'FALTAS' ? 'Faltas' : 'Tardanzas (sobre los días que asistió)'}
                </th>
                <td className={celda}>{fila(c.reciente)}</td>
                <td className={celda}>
                  {c.propia.usable ? fila(c.propia) : `Sin línea base propia (${c.propia.n} días)`}
                </td>
                <td className={celda}>
                  {alerta.tipo === 'FALTAS' ? fila(c.aula) : fraccionLegible(c.aula.x, c.aula.n)}{' '}
                  <span className="text-texto-suave">
                    {alerta.tipo === 'FALTAS' ? 'estudiante-días' : 'asistencias'}
                  </span>
                </td>
              </tr>
              <tr>
                <th scope="row" className={`${celda} font-medium text-texto`}>
                  Periodo
                </th>
                <td className={celda}>{periodo(c.reciente)}</td>
                <td className={celda}>{c.propia.usable ? periodo(c.propia) : '—'}</td>
                <td className={celda}>
                  {periodo(c.aula)} ({c.aula.dias} días cerrados)
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-texto">
          Por azar, {ritmo}: {azarLegible(c.cola)}.
        </p>
      </div>
    )
  }
  if (alerta.tipo === 'DIA_FALTAS' || alerta.tipo === 'DIA_TARDANZAS') {
    return <CifrasDiaSemana alerta={alerta} />
  }
  if (alerta.tipo === 'FALTAN_JUNTOS') {
    return <CifrasFaltanJuntos alerta={alerta} />
  }
  if (alerta.tipo === 'RACHA_FALTAS') {
    const c = alerta.cifras as unknown as CifrasRacha
    const fechas = [...c.fechas].sort().map(fechaLegible)
    return (
      <dl className="grid gap-2 text-sm sm:grid-cols-[auto_1fr]">
        <dt className="font-medium text-texto">Días seguidos sin asistir ni justificar</dt>
        <dd>{c.racha}</dd>
        <dt className="font-medium text-texto">Fechas</dt>
        <dd>{listaLegible(fechas)}</dd>
      </dl>
    )
  }
  const c = alerta.cifras as unknown as CifrasAula
  return (
    <div className="flex flex-col gap-2 text-sm">
      <div className="overflow-x-auto">
        <table aria-label="Faltas por día del aula" className="w-full border-collapse">
          <thead>
            <tr className="border-b border-borde text-xs text-texto-suave">
              <th scope="col" className={celda}>
                Día
              </th>
              <th scope="col" className={celda}>
                Faltaron
              </th>
              <th scope="col" className={celda}>
                Tasa
              </th>
              <th scope="col" className={celda}>
                <span className="sr-only">Observación</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {c.reciente.detalle.map((d) => (
              <tr key={d.fecha} className="border-b border-borde">
                <td className={celda}>{fechaLegible(d.fecha)}</td>
                <td className={celda}>
                  {d.faltas} de {d.n}
                </td>
                <td className={celda}>{porcentajeLegible(d.tasa)}</td>
                <td className={`${celda} text-peligro`}>{d.atipico ? 'Día atípico' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-texto">
        Promedio reciente: {porcentajeLegible(c.reciente.media)} en {c.reciente.dias} días (
        {periodo(c.reciente)}). Lo habitual en el aula: {porcentajeLegible(c.propia.media)} (±{' '}
        {decimalLegible(c.propia.desviacion)}) en los {c.propia.dias} días anteriores (
        {periodo(c.propia)}).
      </p>
    </div>
  )
}
