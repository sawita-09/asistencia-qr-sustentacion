import { useState, type FormEvent } from 'react'

import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Dialogo } from '../../components/Dialogo'
import { useComando } from '../../hooks/useComando'
import { servicioPersonal } from '../../services/personal'
import type { Personal } from '../../types/acceso'
import { EstadoComandoAviso } from './EstadoComandoAviso'

type Props = {
  persona: Personal | null
  alCerrar: () => void
  alCambiar: (persona: Personal) => void
}

export function DialogoDatos({ persona, alCerrar, alCambiar }: Props) {
  return (
    <Dialogo abierto={persona !== null} titulo="Corregir nombres y apellidos" alCerrar={alCerrar}>
      {persona ? (
        <FormularioDatos
          key={persona.id}
          persona={persona}
          alCerrar={alCerrar}
          alCambiar={alCambiar}
        />
      ) : null}
    </Dialogo>
  )
}

function FormularioDatos({ persona, alCerrar, alCambiar }: Props & { persona: Personal }) {
  const [nombres, setNombres] = useState(persona.nombres)
  const [apellidos, setApellidos] = useState(persona.apellidos)
  const [errores, setErrores] = useState<Record<string, string>>({})
  const comando = useComando((operationId: string, datos: { nombres: string; apellidos: string }) =>
    servicioPersonal.actualizarDatos(operationId, persona.id, datos),
  )

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const nuevos: Record<string, string> = {}
    if (!nombres.trim()) nuevos.nombres = 'Escribe los nombres.'
    if (!apellidos.trim()) nuevos.apellidos = 'Escribe los apellidos.'
    setErrores(nuevos)
    if (Object.keys(nuevos).length > 0) return

    const resultado = await comando.enviar({ nombres: nombres.trim(), apellidos: apellidos.trim() })
    if (resultado) {
      alCambiar(resultado)
      alCerrar()
    }
  }

  return (
    <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
      <EstadoComandoAviso estado={comando.estado} />
      <p className="text-sm text-texto-suave">
        Correo: {persona.correo ?? '—'} (no se puede cambiar).
      </p>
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
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Boton variante="secundario" onClick={alCerrar} disabled={comando.ocupado}>
          Cancelar
        </Boton>
        <Boton type="submit" cargando={comando.ocupado}>
          Guardar
        </Boton>
      </div>
    </form>
  )
}
