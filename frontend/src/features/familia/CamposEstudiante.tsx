import { Aviso } from '../../components/Aviso'
import { Campo } from '../../components/Campo'
import { Selector } from '../../components/Selector'
import {
  ETIQUETA_PARENTESCO,
  requiereAutorizacion,
  type DatosEstudiante,
  type Parentesco,
} from '../../types/familia'

/** Datos con que se identifica al estudiante (N-99) y el parentesco (N-111). */
export function CamposEstudiante({
  datos,
  cambiar,
}: {
  datos: DatosEstudiante
  cambiar: (datos: DatosEstudiante) => void
}) {
  const poner = (cambios: Partial<DatosEstudiante>) => cambiar({ ...datos, ...cambios })
  return (
    <div className="flex flex-col gap-4">
      <Campo
        etiqueta="DNI, carné de extranjería, código o N.º de carnet"
        value={datos.estudiante}
        onChange={(e) => poner({ estudiante: e.target.value })}
        maxLength={40}
        autoComplete="off"
        ayuda="El N.º de carnet está impreso en el carnet del estudiante, por ejemplo EST-000123."
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <Campo
          etiqueta="Fecha de nacimiento"
          type="date"
          value={datos.fecha_nacimiento}
          onChange={(e) => poner({ fecha_nacimiento: e.target.value })}
        />
        <Selector
          etiqueta="Grado"
          value={datos.grado || ''}
          onChange={(e) => poner({ grado: Number(e.target.value) })}
        >
          <option value="">Elige</option>
          {[1, 2, 3, 4, 5].map((g) => (
            <option key={g} value={g}>
              {g}.º de secundaria
            </option>
          ))}
        </Selector>
        <Campo
          etiqueta="Sección"
          value={datos.seccion}
          onChange={(e) => poner({ seccion: e.target.value.toUpperCase() })}
          maxLength={3}
          placeholder="A"
          autoComplete="off"
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Selector
          etiqueta="Parentesco"
          value={datos.parentesco}
          onChange={(e) => poner({ parentesco: e.target.value as Parentesco })}
        >
          {(Object.keys(ETIQUETA_PARENTESCO) as Parentesco[]).map((p) => (
            <option key={p} value={p}>
              {ETIQUETA_PARENTESCO[p]}
            </option>
          ))}
        </Selector>
        {datos.parentesco === 'OTRO' ? (
          <Campo
            etiqueta="¿Cuál?"
            value={datos.parentesco_otro ?? ''}
            onChange={(e) => poner({ parentesco_otro: e.target.value })}
            maxLength={60}
            placeholder="Por ejemplo, madrina"
          />
        ) : null}
      </div>
      {requiereAutorizacion(datos.parentesco) ? (
        <Aviso tipo="info">
          Si no eres la madre, el padre ni el tutor legal, la institución te pedirá la autorización
          escrita de uno de ellos antes de aprobar tu solicitud. Entrégala en la institución.
        </Aviso>
      ) : null}
    </div>
  )
}
