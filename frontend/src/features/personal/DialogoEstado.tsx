import { useState, type FormEvent } from 'react'

import { AreaTexto } from '../../components/AreaTexto'
import { Boton } from '../../components/Boton'
import { Dialogo } from '../../components/Dialogo'
import { useComando } from '../../hooks/useComando'
import { servicioPersonal } from '../../services/personal'
import type { EstadoCuenta, Personal } from '../../types/acceso'
import { EstadoComandoAviso } from '../../components/EstadoComandoAviso'

type Props = {
  persona: Personal | null
  alCerrar: () => void
  alCambiar: (persona: Personal) => void
}

export function DialogoEstado({ persona, alCerrar, alCambiar }: Props) {
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<string | null>(null)
  const comando = useComando(
    (operationId: string, datos: { id: string; estado: EstadoCuenta; motivo: string }) =>
      servicioPersonal.cambiarEstado(operationId, datos.id, {
        estado: datos.estado,
        motivo: datos.motivo,
      }),
  )
  const desactivar = persona?.estado === 'ACTIVA'

  function cerrar() {
    setMotivo('')
    setError(null)
    comando.reiniciar()
    alCerrar()
  }

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (!persona) return
    if (motivo.trim().length < 3) {
      setError('Indica el motivo (al menos 3 caracteres).')
      return
    }
    setError(null)
    const resultado = await comando.enviar({
      id: persona.id,
      estado: desactivar ? 'INACTIVA' : 'ACTIVA',
      motivo: motivo.trim(),
    })
    if (resultado) {
      alCambiar(resultado)
      cerrar()
    }
  }

  const nombre = persona ? `${persona.nombres} ${persona.apellidos}` : ''

  return (
    <Dialogo
      abierto={persona !== null}
      titulo={desactivar ? `Desactivar a ${nombre}` : `Activar a ${nombre}`}
      descripcion={
        desactivar
          ? 'No podrá ingresar ni operar desde su siguiente acción. Su historial se conserva.'
          : 'Podrá volver a ingresar con sus roles vigentes.'
      }
      alCerrar={cerrar}
      bloqueado={comando.ocupado}
    >
      <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
        <EstadoComandoAviso estado={comando.estado} />
        <AreaTexto
          etiqueta="Motivo"
          ayuda="Queda registrado en la auditoría."
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          error={error}
          maxLength={500}
        />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Boton variante="secundario" onClick={cerrar} disabled={comando.ocupado}>
            Cancelar
          </Boton>
          <Boton
            type="submit"
            variante={desactivar ? 'peligro' : 'primario'}
            cargando={comando.ocupado}
          >
            {desactivar ? 'Desactivar cuenta' : 'Activar cuenta'}
          </Boton>
        </div>
      </form>
    </Dialogo>
  )
}
