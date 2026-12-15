import { useState, type FormEvent, type ReactNode } from 'react'

import { AreaTexto } from '../../components/AreaTexto'
import { Boton } from '../../components/Boton'
import { Dialogo } from '../../components/Dialogo'
import { EstadoComandoAviso } from '../../components/EstadoComandoAviso'
import { useComando } from '../../hooks/useComando'

type Props<TResultado> = {
  abierto: boolean
  titulo: string
  descripcion?: string
  textoBoton: string
  peligro?: boolean
  /** false para comandos que la Base no exige motivar (por ejemplo, activar un año). */
  requiereMotivo?: boolean
  /** Etiqueta del texto obligatorio (por defecto «Motivo»; p. ej. «Resolución»). */
  etiquetaMotivo?: string
  /** Largo máximo del texto (por defecto 500, el del motivo). */
  largoMaximo?: number
  /** Campos adicionales (controlados por el contenedor). */
  children?: ReactNode
  /** Validación de los campos adicionales; devuelve el mensaje de error o null. */
  validar?: () => string | null
  ejecutar: (operationId: string, motivo: string) => Promise<TResultado>
  alCerrar: () => void
  alCompletar: (resultado: TResultado) => void
}

/**
 * Diálogo genérico para un comando que exige motivo (invariante 10): activar,
 * inhabilitar, eliminar, terminar… Queda bloqueado mientras se escribe.
 */
export function DialogoMotivo<TResultado>({
  abierto,
  titulo,
  descripcion,
  textoBoton,
  peligro = false,
  requiereMotivo = true,
  etiquetaMotivo = 'Motivo',
  largoMaximo = 500,
  children,
  validar,
  ejecutar,
  alCerrar,
  alCompletar,
}: Props<TResultado>) {
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<string | null>(null)
  const comando = useComando((operationId: string, datos: { motivo: string }) =>
    ejecutar(operationId, datos.motivo),
  )

  function cerrar() {
    if (comando.ocupado) return
    setMotivo('')
    setError(null)
    comando.reiniciar()
    alCerrar()
  }

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const problema = validar?.() ?? null
    if (problema) {
      setError(problema)
      return
    }
    if (requiereMotivo && motivo.trim().length < 3) {
      // Sin artículo para las otras etiquetas: «Resultado» es masculino y «Resolución» femenino.
      setError(
        etiquetaMotivo === 'Motivo'
          ? 'Indica el motivo (al menos 3 caracteres).'
          : `Completa el campo «${etiquetaMotivo}» (al menos 3 caracteres).`,
      )
      return
    }
    setError(null)
    const resultado = await comando.enviar({ motivo: motivo.trim() })
    if (resultado !== null) {
      alCompletar(resultado)
      cerrar()
    }
  }

  return (
    <Dialogo
      abierto={abierto}
      titulo={titulo}
      descripcion={descripcion}
      alCerrar={cerrar}
      bloqueado={comando.ocupado}
    >
      <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
        <EstadoComandoAviso estado={comando.estado} />
        {children}
        {requiereMotivo ? (
          <AreaTexto
            etiqueta={etiquetaMotivo}
            ayuda="Queda registrado en la auditoría."
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            error={error}
            maxLength={largoMaximo}
          />
        ) : error ? (
          <p className="text-xs text-peligro" role="alert">
            {error}
          </p>
        ) : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Boton variante="secundario" onClick={cerrar} disabled={comando.ocupado}>
            Cancelar
          </Boton>
          <Boton
            type="submit"
            variante={peligro ? 'peligro' : 'primario'}
            cargando={comando.ocupado}
          >
            {comando.pendiente ? 'Reintentar' : textoBoton}
          </Boton>
        </div>
      </form>
    </Dialogo>
  )
}
