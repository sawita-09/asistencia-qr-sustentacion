import { ETIQUETA_ROL, ROLES_PERSONAL, type RolPersonal } from '../../types/acceso'

const DESCRIPCION_ROL: Record<RolPersonal, string> = {
  ADMIN: 'Cuentas, configuración institucional y operaciones excepcionales.',
  AUXILIAR: 'Registro y control diario de la asistencia.',
  DOCENTE: 'Consulta del ingreso de sus aulas e incidencias.',
}

type Props = {
  seleccionados: RolPersonal[]
  alCambiar: (roles: RolPersonal[]) => void
  /**
   * Roles que no se pueden cambiar. Si está marcado, no se puede quitar (el
   * ADMIN propio); si no lo está, no se puede añadir (autoasignación, RF-ACC-02).
   */
  bloqueados?: RolPersonal[]
  error?: string | null
}

export function SelectorRoles({ seleccionados, alCambiar, bloqueados = [], error }: Props) {
  function alternar(rol: RolPersonal) {
    alCambiar(
      seleccionados.includes(rol)
        ? seleccionados.filter((r) => r !== rol)
        : ROLES_PERSONAL.filter((r) => r === rol || seleccionados.includes(r)),
    )
  }

  return (
    <fieldset className="flex flex-col gap-2" aria-describedby={error ? 'roles-error' : undefined}>
      <legend className="mb-1 text-sm font-medium text-texto">Roles</legend>
      {ROLES_PERSONAL.map((rol) => {
        const bloqueado = bloqueados.includes(rol)
        const marcado = seleccionados.includes(rol)
        return (
          <label
            key={rol}
            className={`flex items-start gap-3 rounded-lg border border-borde p-3 ${
              bloqueado ? 'opacity-70' : 'cursor-pointer hover:bg-fondo'
            }`}
          >
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-primario"
              checked={marcado}
              disabled={bloqueado}
              onChange={() => alternar(rol)}
            />
            <span>
              <span className="block text-sm font-medium">{ETIQUETA_ROL[rol]}</span>
              <span className="block text-xs text-texto-suave">
                {!bloqueado
                  ? DESCRIPCION_ROL[rol]
                  : marcado
                    ? 'No puedes quitarte este rol a ti misma o a ti mismo.'
                    : 'No puedes asignarte este rol: debe hacerlo otra persona administradora.'}
              </span>
            </span>
          </label>
        )
      })}
      {error ? (
        <p id="roles-error" className="text-xs text-peligro">
          {error}
        </p>
      ) : null}
    </fieldset>
  )
}
