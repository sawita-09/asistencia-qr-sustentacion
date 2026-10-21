import { useState, type FormEvent } from 'react'

import { AreaTexto } from '../../components/AreaTexto'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Dialogo } from '../../components/Dialogo'
import { useComando } from '../../hooks/useComando'
import { servicioPersonal } from '../../services/personal'
import type { Personal } from '../../types/acceso'
import { EstadoComandoAviso } from '../../components/EstadoComandoAviso'

type Props = {
  persona: Personal | null
  alCerrar: () => void
  alCambiar: (persona: Personal) => void
}

type Entrada = { id: string; nombres: string; apellidos: string; motivo: string }

/**
 * El comando vive en el contenedor para que el diálogo quede bloqueado
 * mientras se guarda; el formulario se monta de nuevo para cada persona (key).
 */
export function DialogoDatos({ persona, alCerrar, alCambiar }: Props) {
  const comando = useComando((operationId: string, datos: Entrada) =>
    servicioPersonal.actualizarDatos(operationId, datos.id, {
      nombres: datos.nombres,
      apellidos: datos.apellidos,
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
      titulo="Corregir nombres y apellidos"
      alCerrar={cerrar}
      bloqueado={comando.ocupado}
    >
      {persona ? (
        <FormularioDatos
          key={persona.id}
          persona={persona}
          comando={comando}
          alCerrar={cerrar}
          alCambiar={alCambiar}
        />
      ) : null}
    </Dialogo>
  )
}

function FormularioDatos({
  persona,
  comando,
  alCerrar,
  alCambiar,
}: Omit<Props, 'persona'> & {
  persona: Personal
  comando: ReturnType<typeof useComando<Entrada, Personal>>
}) {
  const [nombres, setNombres] = useState(persona.nombres)
  const [apellidos, setApellidos] = useState(persona.apellidos)
  const [motivo, setMotivo] = useState('')
  const [errores, setErrores] = useState<Record<string, string>>({})

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const nuevos: Record<string, string> = {}
    if (!nombres.trim()) nuevos.nombres = 'Escribe los nombres.'
    if (!apellidos.trim()) nuevos.apellidos = 'Escribe los apellidos.'
    if (motivo.trim().length < 3) nuevos.motivo = 'Indica el motivo (al menos 3 caracteres).'
    setErrores(nuevos)
    if (Object.keys(nuevos).length > 0) return

    const resultado = await comando.enviar({
      id: persona.id,
      nombres: nombres.trim(),
      apellidos: apellidos.trim(),
      motivo: motivo.trim(),
    })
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
      <AreaTexto
        etiqueta="Motivo de la corrección"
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
          {comando.pendiente ? 'Reintentar' : 'Guardar'}
        </Boton>
      </div>
    </form>
  )
}
