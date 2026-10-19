import { LockKeyhole } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'

import { useSesion } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { supabase } from '../../lib/supabase'
import { errorDelEnlace, validarContrasenaNueva } from './contrasena'
import { PantallaAcceso } from './PantallaAcceso'

type Variante = 'activar' | 'restablecer'

const TEXTOS: Record<
  Variante,
  { titulo: string; intro: string; boton: string; sinEnlace: string }
> = {
  activar: {
    titulo: 'Activar tu cuenta',
    intro: 'Crea la contraseña con la que ingresarás al sistema.',
    boton: 'Activar cuenta',
    sinEnlace: 'Abre esta página desde el enlace de invitación que recibiste por correo.',
  },
  restablecer: {
    titulo: 'Nueva contraseña',
    intro: 'Escribe tu nueva contraseña.',
    boton: 'Guardar contraseña',
    sinEnlace: 'Abre esta página desde el enlace de recuperación que recibiste por correo.',
  },
}

/**
 * Activación (enlace de invitación) y restablecimiento (enlace de recuperación).
 * Supabase convierte el enlace en una sesión; aquí se fija la contraseña y se
 * registra el ingreso en el sistema.
 */
export function NuevaContrasenaPage({ variante }: { variante: Variante }) {
  const textos = TEXTOS[variante]
  const { completarIngreso } = useSesion()
  const navegar = useNavigate()
  const [errorEnlace] = useState(() => errorDelEnlace(window.location.hash))
  const [hayEnlace, setHayEnlace] = useState<boolean | null>(null)
  const [contrasena, setContrasena] = useState('')
  const [confirmacion, setConfirmacion] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    let vigente = true
    void supabase.auth.getSession().then(({ data }) => {
      if (vigente) {
        setHayEnlace(Boolean(data.session))
      }
    })
    return () => {
      vigente = false
    }
  }, [])

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const problema = validarContrasenaNueva(contrasena, confirmacion)
    setError(problema)
    if (problema) {
      return
    }
    setEnviando(true)
    const { error: errorAuth } = await supabase.auth.updateUser({ password: contrasena })
    if (errorAuth) {
      setEnviando(false)
      setError(
        errorAuth.code === 'weak_password'
          ? 'La contraseña es muy débil: usa al menos 8 caracteres con letras y números.'
          : errorAuth.code === 'same_password'
            ? 'La contraseña nueva debe ser distinta de la anterior.'
            : 'No se pudo guardar la contraseña. Solicita un enlace nuevo.',
      )
      return
    }
    try {
      await completarIngreso()
      navegar('/', { replace: true })
    } catch (e) {
      setEnviando(false)
      setError(e instanceof Error ? e.message : 'No se pudo completar el ingreso.')
    }
  }

  if (hayEnlace === null) {
    return <Cargando />
  }

  return (
    <PantallaAcceso titulo={textos.titulo}>
      {errorEnlace || !hayEnlace ? (
        <div className="flex flex-col gap-4">
          <Aviso tipo="error">{errorEnlace ?? textos.sinEnlace}</Aviso>
          <Link
            to={variante === 'restablecer' ? '/recuperar' : '/ingresar'}
            className="text-center text-sm text-primario hover:underline"
          >
            {variante === 'restablecer' ? 'Solicitar un enlace nuevo' : 'Ir al ingreso'}
          </Link>
        </div>
      ) : (
        <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
          <p className="text-sm text-texto-suave">{textos.intro}</p>
          {error ? <Aviso tipo="error">{error}</Aviso> : null}
          <Campo
            etiqueta="Contraseña nueva"
            type="password"
            icono={LockKeyhole}
            autoComplete="new-password"
            ayuda="Mínimo 8 caracteres, con letras y números."
            value={contrasena}
            onChange={(e) => setContrasena(e.target.value)}
            required
          />
          <Campo
            etiqueta="Repite la contraseña"
            type="password"
            icono={LockKeyhole}
            autoComplete="new-password"
            value={confirmacion}
            onChange={(e) => setConfirmacion(e.target.value)}
            required
          />
          <Boton type="submit" cargando={enviando}>
            {textos.boton}
          </Boton>
        </form>
      )}
    </PantallaAcceso>
  )
}
