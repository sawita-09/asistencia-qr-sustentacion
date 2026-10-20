import { ABREVIATURA_SOMBRA, type AulaReporte } from '../../types/reportes'
import { FONDO } from './estilos'

const COLOR_SIMBOLO: Record<string, string> = {
  F: 'font-bold text-peligro',
  T: 'font-bold text-aviso',
  J: 'font-bold text-primario',
  U: 'font-bold text-primario',
  P: 'font-bold text-aviso',
}

/** La matriz del mes en pantalla: lo mismo que el Excel (§9.4). */
export function TablaReporte({ aula }: { aula: AulaReporte }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-borde bg-superficie">
      <table
        className="min-w-full border-collapse text-xs"
        aria-label={`Asistencia de ${aula.aula}`}
      >
        <thead>
          <tr>
            <th
              scope="col"
              rowSpan={2}
              className="sticky left-0 z-10 border border-borde bg-fondo px-2 py-1"
            >
              #
            </th>
            <th
              scope="col"
              rowSpan={2}
              className="sticky left-8 z-10 min-w-56 border border-borde bg-fondo px-2 py-1 text-left"
            >
              NOMBRES
            </th>
            {aula.dias.map((d) => (
              <th
                key={d.dia}
                scope="col"
                className={`w-7 border border-borde px-0.5 py-1 text-center ${d.lectivo ? 'bg-fondo' : 'bg-sombra-no-academico'}`}
              >
                {d.dia}
              </th>
            ))}
          </tr>
          <tr>
            {aula.dias.map((d) => (
              <th
                key={d.dia}
                scope="col"
                className={`border border-borde px-0.5 py-0.5 text-center font-normal text-texto-suave ${d.lectivo ? 'bg-fondo' : 'bg-sombra-no-academico'}`}
              >
                {d.inicial}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {aula.filas.map((f) => (
            <tr key={f.estudiante_id}>
              <td className="sticky left-0 border border-borde bg-superficie px-2 py-1 text-center">
                {f.orden}
              </td>
              <th
                scope="row"
                className="sticky left-8 border border-borde bg-superficie px-2 py-1 text-left font-normal whitespace-nowrap"
              >
                {`${f.apellidos}, ${f.nombres}`.toUpperCase()}
              </th>
              {f.celdas.map((c, i) => {
                const z = c.z ?? null
                const inicioTramo = z && ABREVIATURA_SOMBRA[z] && f.celdas[i - 1]?.z !== z
                return (
                  <td
                    key={i}
                    className={`border border-borde px-0.5 py-1 text-center ${z ? FONDO[z] : ''} ${COLOR_SIMBOLO[c.s] ?? ''}`}
                  >
                    {inicioTramo ? (
                      <span className="text-[9px]">{ABREVIATURA_SOMBRA[z]}</span>
                    ) : (
                      c.s
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
