import { ETIQUETA_ROL, type RolPersonal } from '../../types/acceso'
import { CLASES_ROL } from './roles'

export function RolInsignia({ rol }: { rol: RolPersonal }) {
  return (
    <span
      className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ${CLASES_ROL[rol]}`}
    >
      {ETIQUETA_ROL[rol]}
    </span>
  )
}
