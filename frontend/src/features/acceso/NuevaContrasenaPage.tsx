import { LockKeyhole } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'

import { useSesion } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { supabase } from '../../lib/supabase'
import {
  datosDelEnlace,
  errorDeVerificacion,
  errorDelEnlace,
  validarContrasenaNueva,
} from './contrasena'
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
 * Marca, solo en esta pestaña, de que aquí se canjeó un enlace de este tipo. Sin ella la
 * sesión guardada no basta: si no, cualquiera frente a una sesión abierta podría escribir
 * `/restablecer` y cambiar la contraseña sin enlace ni contraseña actual.
 */
const MARCA_CANJE = 'acceso.enlace-canjeado:'

function recordarCanje(variante: Variante) {
  try {
    sessionStorage.setItem(MARCA_CANJE + variante, '1')
  } catch {
    // Sin almacenamiento: al recargar habrá que pedir un enlace nuevo.
  }
}

function huboCanje(variante: Variante): boolean {
  try {
    return sessionStorage.getItem(MARCA_CANJE + variante) === '1'
  } catch {
    return false
  }
}

function olvidarCanje(variante: Variante) {
  try {
    sessionStorage.removeItem(MARCA_CANJE + variante)
  } catch {
    // Nada que olvidar.
  }
}

/** Canjea el código del enlace por una sesión; null si se canjeó, 'sin-enlace' si no había código. */
async function canjearEnlace(variante: Variante): Promise<string | null | 'sin-enlace'> {
  const enlace = datosDelEnlace(
    window.location.search,
    variante === 'activar' ? 'invite' : 'recovery',
  )
  if (!enlace) {
    return 'sin-enlace'
  }
  // El código sale de la barra de direcciones y del historial antes de usarlo.
  window.history.replaceState(null, '', window.location.pathname)
  const { data, error } = await supabase.auth.verifyOtp({
    token_hash: enlace.tokenHash,
    type: enlace.tipo,
  })
  if (error || !data.session) {
    return errorDeVerificacion(error)
  }
  recordarCanje(variante)
  return null
}

/**
 * Activación (enlace de invitación) y restablecimiento (enlace de recuperación).
 * El enlace trae un código de un solo uso (nunca la sesión en la URL, §11.2): se
 * canjea por una sesión, se fija la contraseña y se registra el ingreso.
 */
export function NuevaContrasenaPage({ variante }: { variante: Variante }) {
  const textos = TEXTOS[variante]
  const { completarIngreso } = useSesion()
  const navegar = useNavigate()
  const [errorFragmento] = useState(() => errorDelEnlace(window.location.hash))
  const [errorCanje, setErrorCanje] = useState<string | null>(null)
  const errorEnlace = errorFragmento ?? errorCanje
  const [hayEnlace, setHayEnlace] = useState<boolean | null>(null)
  // Un solo canje aunque el efecto se ejecute dos veces (StrictMode): el código es de un uso.
  const canje = useRef<Promise<string | null | 'sin-enlace'> | null>(null)
  const [contrasena, setContrasena] = useState('')
  const [confirmacion, setConfirmacion] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    let vigente = true
    canje.current ??= canjearEnlace(variante)
    void canje.current.then(async (resultado) => {
      if (resultado !== 'sin-enlace' && resultado !== null) {
        if (vigente) {
          setErrorCanje(resultado)
          setHayEnlace(false)
        }
        return
      }
      // Canjeado ahora, o antes en esta misma pestaña (recarga de la página): vale la sesión
      // guardada. Una sesión abierta sin haber canjeado un enlace aquí no da paso.
      if (!huboCanje(variante)) {
        if (vigente) {
          setHayEnlace(false)
        }
        return
      }
      const { data } = await supabase.auth.getSession()
      if (vigente) {
        setHayEnlace(Boolean(data.session))
      }
    })
    return () => {
      vigente = false
    }
  }, [variante])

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
    olvidarCanje(variante)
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
