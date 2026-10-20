import { Mail } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { supabase } from '../../lib/supabase'
import { esCorreoValido, MENSAJE_CORREO_INVALIDO } from '../../lib/validaciones'
import { PantallaAcceso } from './PantallaAcceso'
import {
  clasificarRespuesta,
  MENSAJE_DEMASIADAS_SOLICITUDES,
  MENSAJE_SERVICIO_NO_DISPONIBLE,
  type ResultadoSolicitud,
} from './recuperacion'

/**
 * Solicitud de enlace para restablecer la contraseña. La respuesta es la misma
 * exista o no la cuenta (no se revela qué correos están registrados). Un fallo
 * de red o del servicio se informa como tal (invariante 12).
 */
export function RecuperarPage() {
  const [correo, setCorreo] = useState('')
  const [enviado, setEnviado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    setError(null)
    if (!correo.trim()) {
      setError('Ingresa tu correo.')
      return
    }
    if (!esCorreoValido(correo)) {
      setError(MENSAJE_CORREO_INVALIDO)
      return
    }
    setEnviando(true)
    let resultado: ResultadoSolicitud
    try {
      const { error: errorAuth } = await supabase.auth.resetPasswordForEmail(correo.trim(), {
        redirectTo: `${window.location.origin}/restablecer`,
      })
      resultado = clasificarRespuesta(errorAuth)
    } catch {
      resultado = 'no_disponible'
    } finally {
      setEnviando(false)
    }
    if (resultado === 'limite') {
      setError(MENSAJE_DEMASIADAS_SOLICITUDES)
    } else if (resultado === 'no_disponible') {
      setError(MENSAJE_SERVICIO_NO_DISPONIBLE)
    } else {
      setEnviado(true)
    }
  }

  return (
    <PantallaAcceso titulo="Recuperar contraseña">
      {enviado ? (
        <div className="flex flex-col gap-4">
          <Aviso tipo="info">
            Si el correo pertenece a una cuenta del sistema, recibirás un enlace para crear una
            contraseña nueva. Revisa también la carpeta de spam.
          </Aviso>
          <p className="text-sm text-texto-suave">
            Si ya no tienes acceso a tu correo, comunícate con el administrador o con el área de
            Innovación y Soporte Técnico (CIST).
          </p>
          <Link to="/ingresar" className="text-center text-sm text-primario hover:underline">
            Volver al ingreso
          </Link>
        </div>
      ) : (
        <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
          {error ? <Aviso tipo="error">{error}</Aviso> : null}
          <Campo
            etiqueta="Correo electrónico"
            type="email"
            icono={Mail}
            placeholder="correo@ejemplo.com"
            autoComplete="email"
            value={correo}
            onChange={(e) => setCorreo(e.target.value)}
            required
          />
          <Boton type="submit" cargando={enviando}>
            Enviar enlace
          </Boton>
          <Link to="/ingresar" className="text-center text-sm text-primario hover:underline">
            Volver al ingreso
          </Link>
        </form>
      )}
    </PantallaAcceso>
  )
}
