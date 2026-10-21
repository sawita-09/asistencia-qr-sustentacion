import { useState, type FormEvent } from 'react'

import { AreaTexto } from '../../components/AreaTexto'
import { Boton } from '../../components/Boton'
import { Dialogo } from '../../components/Dialogo'
import { useComando } from '../../hooks/useComando'
import { servicioPersonal } from '../../services/personal'
import { ROLES_PERSONAL, type Personal, type RolPersonal } from '../../types/acceso'
import { EstadoComandoAviso } from '../../components/EstadoComandoAviso'
import { SelectorRoles } from './SelectorRoles'

type Props = {
  persona: Personal | null
  esCuentaPropia: boolean
  alCerrar: () => void
  alCambiar: (persona: Personal) => void
}

type Entrada = { id: string; roles: RolPersonal[]; motivo: string }

/**
 * El comando vive en el contenedor para que el diálogo quede bloqueado
 * mientras se guarda; el formulario se monta de nuevo para cada persona (key).
 */
export function DialogoRoles({ persona, esCuentaPropia, alCerrar, alCambiar }: Props) {
  const comando = useComando((operationId: string, datos: Entrada) =>
    servicioPersonal.actualizarRoles(operationId, datos.id, {
      roles: datos.roles,
      motivo: datos.motivo,
    }),
  )

  function cerrar() {
    if (comando.ocupado) return
    comando.reiniciar()
    alCerrar()
  }

  return (
    <Dialogo
      abierto={persona !== null}
      titulo={persona ? `Roles de ${persona.nombres} ${persona.apellidos}` : 'Roles'}
      alCerrar={cerrar}
      bloqueado={comando.ocupado}
    >
      {persona ? (
        <FormularioRoles
          key={persona.id}
          persona={persona}
          esCuentaPropia={esCuentaPropia}
          comando={comando}
          alCerrar={cerrar}
          alCambiar={alCambiar}
        />
      ) : null}
    </Dialogo>
  )
}

function FormularioRoles({
  persona,
  esCuentaPropia,
  comando,
  alCerrar,
  alCambiar,
}: Omit<Props, 'persona'> & {
  persona: Personal
  comando: ReturnType<typeof useComando<Entrada, Personal>>
}) {
  const [roles, setRoles] = useState<RolPersonal[]>(persona.roles)
  const [motivo, setMotivo] = useState('')
  const [errores, setErrores] = useState<Record<string, string>>({})
  // Sobre la cuenta propia no se añaden roles (RF-ACC-02) ni se quita ADMIN.
  const bloqueados: RolPersonal[] = esCuentaPropia
    ? ROLES_PERSONAL.filter((rol) => rol === 'ADMIN' || !persona.roles.includes(rol))
    : []

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const nuevos: Record<string, string> = {}
    if (roles.length === 0) nuevos.roles = 'Elige al menos un rol.'
    if (motivo.trim().length < 3) nuevos.motivo = 'Indica el motivo (al menos 3 caracteres).'
    setErrores(nuevos)
    if (Object.keys(nuevos).length > 0) return

    const resultado = await comando.enviar({ id: persona.id, roles, motivo: motivo.trim() })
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
          {comando.pendiente ? 'Reintentar' : 'Guardar roles'}
        </Boton>
      </div>
    </form>
  )
}
