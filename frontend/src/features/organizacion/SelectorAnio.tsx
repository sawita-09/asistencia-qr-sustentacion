import { Selector } from '../../components/Selector'
import { ETIQUETA_ESTADO_ANIO, type Anio } from '../../types/organizacion'

type Props = {
  anios: Anio[]
  elegido: Anio | null
  alElegir: (id: string) => void
  className?: string
}

export function SelectorAnio({ anios, elegido, alElegir, className }: Props) {
  return (
    <Selector
      etiqueta="Año escolar"
      value={elegido?.id ?? ''}
      onChange={(e) => alElegir(e.target.value)}
      className={className}
    >
      {anios.length === 0 ? <option value="">Sin años registrados</option> : null}
      {anios.map((a) => (
        <option key={a.id} value={a.id}>
          {a.anio} · {ETIQUETA_ESTADO_ANIO[a.estado]}
        </option>
      ))}
    </Selector>
  )
}
