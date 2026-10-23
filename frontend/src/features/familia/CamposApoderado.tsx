import { Campo } from '../../components/Campo'
import { Selector } from '../../components/Selector'
import type { PerfilApoderado } from '../../types/familia'

type Perfil = Omit<PerfilApoderado, 'privacidad_version'>

/** Documento y celular del apoderado (N-109, N-110). */
export function CamposApoderado({
  perfil,
  cambiar,
}: {
  perfil: Perfil
  cambiar: (p: Perfil) => void
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Selector
        etiqueta="Tu documento"
        value={perfil.tipo_documento}
        onChange={(e) => cambiar({ ...perfil, tipo_documento: e.target.value as 'DNI' | 'CE' })}
      >
        <option value="DNI">DNI</option>
        <option value="CE">Carné de extranjería</option>
      </Selector>
      <Campo
        etiqueta="Número"
        value={perfil.numero_documento}
        onChange={(e) => cambiar({ ...perfil, numero_documento: e.target.value })}
        maxLength={12}
        inputMode={perfil.tipo_documento === 'DNI' ? 'numeric' : 'text'}
        autoComplete="off"
      />
      <Campo
        etiqueta="Celular"
        type="tel"
        value={perfil.telefono}
        onChange={(e) => cambiar({ ...perfil, telefono: e.target.value })}
        maxLength={15}
        placeholder="987654321"
        autoComplete="tel"
      />
    </div>
  )
}
