import { AtSign, Send } from 'lucide-react'
import { useState, type FormEvent } from 'react'

import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Dialogo } from '../../components/Dialogo'
import { useComando } from '../../hooks/useComando'
import { AVISO_CORREO_GMAIL } from '../../lib/avisoCorreo'
import { esCorreoValido, MENSAJE_CORREO_INVALIDO } from '../../lib/validaciones'
import { servicioPersonal, type DatosInvitacion } from '../../services/personal'
import type { Personal, RolPersonal } from '../../types/acceso'
import { EstadoComandoAviso } from '../../components/EstadoComandoAviso'
import { SelectorRoles } from './SelectorRoles'

type Props = { abierto: boolean; alCerrar: () => void; alInvitar: (persona: Personal) => void }

export function DialogoInvitar({ abierto, alCerrar, alInvitar }: Props) {
  const [correo, setCorreo] = useState('')
  const [nombres, setNombres] = useState('')
  const [apellidos, setApellidos] = useState('')
  const [roles, setRoles] = useState<RolPersonal[]>([])
  const [errores, setErrores] = useState<Record<string, string>>({})
  const comando = useComando((operationId: string, datos: DatosInvitacion) =>
    servicioPersonal.invitar(operationId, datos),
  )

  function cerrar() {
    setCorreo('')
    setNombres('')
    setApellidos('')
    setRoles([])
    setErrores({})
    comando.reiniciar()
    alCerrar()
  }

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const nuevos: Record<string, string> = {}
    if (!esCorreoValido(correo)) nuevos.correo = MENSAJE_CORREO_INVALIDO
    if (!nombres.trim()) nuevos.nombres = 'Escribe los nombres.'
    if (!apellidos.trim()) nuevos.apellidos = 'Escribe los apellidos.'
    if (roles.length === 0) nuevos.roles = 'Elige al menos un rol.'
    setErrores(nuevos)
    if (Object.keys(nuevos).length > 0) return

    const persona = await comando.enviar({
      correo: correo.trim(),
      nombres: nombres.trim(),
      apellidos: apellidos.trim(),
      roles,
    })
    if (persona) {
      alInvitar(persona)
      cerrar()
    }
  }

  return (
    <Dialogo
      abierto={abierto}
      titulo="Invitar personal"
      descripcion="La persona recibirá un correo para activar su cuenta y crear su contraseña."
      alCerrar={cerrar}
      bloqueado={comando.ocupado}
    >
      <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
        <EstadoComandoAviso estado={comando.estado} />
        <Campo
          etiqueta="Correo electrónico"
          type="email"
          icono={AtSign}
          autoComplete="off"
          value={correo}
          onChange={(e) => setCorreo(e.target.value)}
          error={errores.correo}
          maxLength={254}
          ayuda={AVISO_CORREO_GMAIL}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo
            etiqueta="Nombres"
            value={nombres}
            onChange={(e) => setNombres(e.target.value)}
            error={errores.nombres}
            maxLength={100}
          />
          <Campo
            etiqueta="Apellidos"
            value={apellidos}
            onChange={(e) => setApellidos(e.target.value)}
            error={errores.apellidos}
            maxLength={100}
          />
        </div>
        <SelectorRoles seleccionados={roles} alCambiar={setRoles} error={errores.roles} />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Boton variante="secundario" onClick={cerrar} disabled={comando.ocupado}>
            Cancelar
          </Boton>
          <Boton type="submit" cargando={comando.ocupado}>
            {comando.ocupado ? null : <Send className="size-4" aria-hidden="true" />}
            {comando.estado.fase === 'error' && comando.estado.incierto
              ? 'Reintentar'
              : 'Enviar invitación'}
          </Boton>
        </div>
      </form>
    </Dialogo>
  )
}
