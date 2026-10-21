import { Selector } from '../../components/Selector'
import { ETIQUETA_ALCANCE, type Alcance, type Aula } from '../../types/organizacion'
import type { ValorAlcance } from './alcance'

type Props = {
  valor: ValorAlcance
  alCambiar: (valor: ValorAlcance) => void
  aulas: Aula[]
  error?: string | null
}

/** Alcance de una excepción (institución, grado o aula) con su objetivo. */
export function CamposAlcance({ valor, alCambiar, aulas, error }: Props) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Selector
        etiqueta="Alcance"
        value={valor.alcance}
        onChange={(e) => alCambiar({ ...valor, alcance: e.target.value as Alcance })}
      >
        {(Object.keys(ETIQUETA_ALCANCE) as Alcance[]).map((a) => (
          <option key={a} value={a}>
            {ETIQUETA_ALCANCE[a]}
          </option>
        ))}
      </Selector>
      {valor.alcance === 'GRADO' ? (
        <Selector
          etiqueta="Grado"
          value={valor.grado}
          onChange={(e) => alCambiar({ ...valor, grado: e.target.value })}
        >
          {[1, 2, 3, 4, 5].map((g) => (
            <option key={g} value={g}>
              {g}.º
            </option>
          ))}
        </Selector>
      ) : null}
      {valor.alcance === 'AULA' ? (
        <Selector
          etiqueta="Aula"
          value={valor.aula_id}
          onChange={(e) => alCambiar({ ...valor, aula_id: e.target.value })}
          error={error}
        >
          <option value="">Elige un aula</option>
          {aulas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.nombre}
            </option>
          ))}
        </Selector>
      ) : null}
    </div>
  )
}
