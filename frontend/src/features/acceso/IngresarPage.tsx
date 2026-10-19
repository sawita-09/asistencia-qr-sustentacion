import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'

import { useSesion } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { PantallaAcceso } from './PantallaAcceso'

export function IngresarPage() {
  const { sesion, ingresar } = useSesion()
  const navegar = useNavigate()
  const ubicacion = useLocation()
  const [correo, setCorreo] = useState('')
  const [contrasena, setContrasena] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  const aviso = sesion.estado === 'anonimo' ? sesion.aviso : null
  const destino = (ubicacion.state as { desde?: string } | null)?.desde ?? '/'

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    setError(null)
    if (!correo.trim() || !contrasena) {
      setError('Ingresa tu correo y tu contraseña.')
      return
    }
    setEnviando(true)
    try {
      await ingresar(correo, contrasena)
      navegar(destino, { replace: true })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo iniciar sesión.')
      setContrasena('')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <PantallaAcceso titulo="Sistema de asistencia">
      <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
        {aviso && !error ? <Aviso tipo="aviso">{aviso}</Aviso> : null}
        {error ? <Aviso tipo="error">{error}</Aviso> : null}
        <Campo
          etiqueta="Correo electrónico"
          type="email"
          autoComplete="username"
          value={correo}
          onChange={(e) => setCorreo(e.target.value)}
          required
        />
        <Campo
          etiqueta="Contraseña"
          type="password"
          autoComplete="current-password"
          value={contrasena}
          onChange={(e) => setContrasena(e.target.value)}
          required
        />
        <Boton type="submit" cargando={enviando}>
          Ingresar
        </Boton>
        <Link to="/recuperar" className="text-center text-sm text-primario hover:underline">
          ¿Olvidaste tu contraseña?
        </Link>
      </form>
    </PantallaAcceso>
  )
}
