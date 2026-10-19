import { useState, type FormEvent } from 'react'

import { AreaTexto } from '../../components/AreaTexto'
import { Boton } from '../../components/Boton'
import { Dialogo } from '../../components/Dialogo'
import { useComando } from '../../hooks/useComando'
import { servicioPersonal } from '../../services/personal'
import type { Personal, RolPersonal } from '../../types/acceso'
import { EstadoComandoAviso } from './EstadoComandoAviso'
import { SelectorRoles } from './SelectorRoles'

type Props = {
  persona: Personal | null
  esCuentaPropia: boolean
  alCerrar: () => void
  alCambiar: (persona: Personal) => void
}

/** El formulario se monta de nuevo para cada persona (key), con sus roles actuales. */
export function DialogoRoles({ persona, esCuentaPropia, alCerrar, alCambiar }: Props) {
  return (
    <Dialogo
      abierto={persona !== null}
      titulo={persona ? `Roles de ${persona.nombres} ${persona.apellidos}` : 'Roles'}
      alCerrar={alCerrar}
    >
      {persona ? (
        <FormularioRoles
          key={persona.id}
          persona={persona}
          esCuentaPropia={esCuentaPropia}
          alCerrar={alCerrar}
          alCambiar={alCambiar}
        />
      ) : null}
    </Dialogo>
  )
}

function FormularioRoles({
  persona,
  esCuentaPropia,
  alCerrar,
  alCambiar,
}: Props & { persona: Personal }) {
  const [roles, setRoles] = useState<RolPersonal[]>(persona.roles)
  const [motivo, setMotivo] = useState('')
  const [errores, setErrores] = useState<Record<string, string>>({})
  const comando = useComando(
    (operationId: string, datos: { roles: RolPersonal[]; motivo: string }) =>
      servicioPersonal.actualizarRoles(operationId, persona.id, datos),
  )
  const bloqueados: RolPersonal[] =
    esCuentaPropia && persona.roles.includes('ADMIN') ? ['ADMIN'] : []

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const nuevos: Record<string, string> = {}
    if (roles.length === 0) nuevos.roles = 'Elige al menos un rol.'
    if (motivo.trim().length < 3) nuevos.motivo = 'Indica el motivo (al menos 3 caracteres).'
    setErrores(nuevos)
    if (Object.keys(nuevos).length > 0) return

    const resultado = await comando.enviar({ roles, motivo: motivo.trim() })
    if (resultado) {
      alCambiar(resultado)
      alCerrar()
    }
  }

  return (
    <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
      <EstadoComandoAviso estado={comando.estado} />
      <SelectorRoles
        seleccionados={roles}
        alCambiar={setRoles}
        bloqueados={bloqueados}
        error={errores.roles}
      />
      <AreaTexto
        etiqueta="Motivo del cambio"
        ayuda="Queda registrado en la auditoría."
        value={motivo}
        onChange={(e) => setMotivo(e.target.value)}
        error={errores.motivo}
        maxLength={500}
      />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Boton variante="secundario" onClick={alCerrar} disabled={comando.ocupado}>
          Cancelar
        </Boton>
        <Boton type="submit" cargando={comando.ocupado}>
          Guardar roles
        </Boton>
      </div>
    </form>
  )
}
