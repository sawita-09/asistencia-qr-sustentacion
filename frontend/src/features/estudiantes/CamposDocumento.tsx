import { Campo } from '../../components/Campo'
import { Selector } from '../../components/Selector'
import {
  ETIQUETA_TIPO_DOCUMENTO,
  FORMATO_DOCUMENTO,
  type TipoDocumento,
} from '../../types/estudiantes'

type Props = {
  tipo: TipoDocumento
  numero: string
  error?: string | null
  alCambiarTipo: (tipo: TipoDocumento) => void
  alCambiarNumero: (numero: string) => void
}

/** Tipo y número de documento. El número es texto: conserva los ceros iniciales (E-06). */
export function CamposDocumento({ tipo, numero, error, alCambiarTipo, alCambiarNumero }: Props) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Selector
        etiqueta="Tipo de documento"
        value={tipo}
        onChange={(e) => alCambiarTipo(e.target.value as TipoDocumento)}
      >
        {(Object.keys(ETIQUETA_TIPO_DOCUMENTO) as TipoDocumento[]).map((t) => (
          <option key={t} value={t}>
            {ETIQUETA_TIPO_DOCUMENTO[t]}
          </option>
        ))}
      </Selector>
      <Campo
        etiqueta="Número de documento"
        value={numero}
        onChange={(e) => alCambiarNumero(e.target.value)}
        error={error}
        ayuda={FORMATO_DOCUMENTO[tipo]}
        inputMode={tipo === 'DNI' || tipo === 'CODIGO_ESTUDIANTE' ? 'numeric' : 'text'}
        maxLength={20}
        autoComplete="off"
      />
    </div>
  )
}
