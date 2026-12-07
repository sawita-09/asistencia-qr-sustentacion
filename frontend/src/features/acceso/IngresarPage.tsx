import { CircleHelp, LockKeyhole, LogIn, Mail } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'

import { useSesion } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { esCorreoValido, MENSAJE_CORREO_INVALIDO } from '../../lib/validaciones'
import { PantallaAcceso } from './PantallaAcceso'

/*
 * «Crear cuenta nueva» (maqueta de Figma) se agregará en E3, solo para apoderados:
 * el personal ingresa únicamente por invitación del administrador (Base Maestra §6.1, §6.13).
 */
export function IngresarPage() {
  const { sesion, ingresar } = useSesion()
  const navegar = useNavigate()
  const ubicacion = useLocation()
  const [correoEscrito, setCorreo] = useState('')
  const [contrasenaEscrita, setContrasena] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  const aviso = sesion.estado === 'anonimo' ? sesion.aviso : null
  const destino = (ubicacion.state as { desde?: string } | null)?.desde ?? '/'

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    setError(null)
    // Lo escrito en los campos, no solo el estado: el autocompletado del navegador a veces llena
    // los campos sin avisar a React y decía «Ingresa tu correo y tu contraseña» con todo lleno
    // (prueba de la responsable, 07-12-2026).
    const datos = new FormData(evento.currentTarget)
    const correo = String(datos.get('correo') ?? '') || correoEscrito
    const contrasena = String(datos.get('contrasena') ?? '') || contrasenaEscrita
    if (!correo.trim() || !contrasena) {
      setError('Ingresa tu correo y tu contraseña.')
      return
    }
    if (!esCorreoValido(correo)) {
      setError(MENSAJE_CORREO_INVALIDO)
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
    <PantallaAcceso titulo="Iniciar sesión">
      <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
        {aviso && !error ? <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso> : null}
        {error ? <Aviso tipo="error">{error}</Aviso> : null}
        <Campo
          etiqueta="Correo electrónico"
          type="email"
          icono={Mail}
          placeholder="correo@ejemplo.com"
          autoComplete="username"
          name="correo"
          value={correoEscrito}
          onChange={(e) => setCorreo(e.target.value)}
          required
        />
        <div className="flex flex-col gap-2">
          <Campo
            etiqueta="Contraseña"
            type="password"
            icono={LockKeyhole}
            placeholder="••••••••"
            autoComplete="current-password"
            name="contrasena"
            value={contrasenaEscrita}
            onChange={(e) => setContrasena(e.target.value)}
            required
          />
          <Link
            to="/recuperar"
            className="inline-flex items-center gap-1 self-end text-xs font-medium text-acento-rojo hover:underline"
          >
            <CircleHelp className="size-3.5" aria-hidden="true" />
            ¿Olvidaste tu contraseña?
          </Link>
        </div>
        <Boton type="submit" cargando={enviando} className="mt-2">
          {enviando ? null : <LogIn className="size-4" aria-hidden="true" />}
          Ingresar
        </Boton>
      </form>
      <p className="mt-6 border-t border-borde pt-4 text-center text-sm text-texto-suave">
        ¿Eres madre, padre o apoderado?{' '}
        <Link to="/registro" className="font-medium text-primario hover:underline">
          Crear cuenta nueva
        </Link>
      </p>
      <p className="mt-2 text-center text-sm">
        <Link to="/ayuda/familias" className="font-medium text-primario hover:underline">
          ¿Cómo funciona para las familias?
        </Link>
      </p>
    </PantallaAcceso>
  )
}
