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

/**
 * Marca, solo en esta pestaña, de que la contraseña nueva ya se guardó pero el ingreso no llegó
 * a completarse (sin red, API dormida). Al recargar se dice que la contraseña ya sirve, en vez
 * de pedir un enlace que ya no hace falta.
 */
const MARCA_GUARDADA = 'acceso.contrasena-guardada:'

export const MENSAJE_CONTRASENA_GUARDADA = 'Tu contraseña ya se guardó. Ingresa con ella.'

function recordarCanje(variante: Variante) {
  try {
    sessionStorage.setItem(MARCA_CANJE + variante, '1')
    sessionStorage.removeItem(MARCA_GUARDADA + variante)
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

/** La contraseña quedó guardada: el enlace ya no da paso al formulario, pero sí a este aviso. */
function recordarGuardada(variante: Variante) {
  olvidarCanje(variante)
  try {
    sessionStorage.setItem(MARCA_GUARDADA + variante, '1')
  } catch {
    // Sin almacenamiento: al recargar se verá el aviso de abrir el enlace.
  }
}

function huboGuardada(variante: Variante): boolean {
  try {
    return sessionStorage.getItem(MARCA_GUARDADA + variante) === '1'
  } catch {
    return false
  }
}

function olvidarGuardada(variante: Variante) {
  try {
    sessionStorage.removeItem(MARCA_GUARDADA + variante)
  } catch {
    // Nada que olvidar.
  }
}

/** Errores de Auth con los que la sesión del enlace ya no sirve: hace falta un enlace nuevo. */
const SESION_DEL_ENLACE_VENCIDA = new Set([
  'session_not_found',
  'session_expired',
  'refresh_token_not_found',
  'refresh_token_already_used',
])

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
  // La contraseña ya se guardó (ahora o antes en esta pestaña) pero el ingreso no se completó.
  const [guardada, setGuardada] = useState(() => huboGuardada(variante))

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
      // Un enlace nuevo recién canjeado vuelve a dar paso al formulario.
      if (resultado === null && vigente) {
        setGuardada(false)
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
      // El enlace solo «venció» si Auth lo dice: un corte de red no gasta la marca del canje y
      // el formulario sigue sirviendo.
      const enlaceVencido =
        (errorAuth.code !== undefined && SESION_DEL_ENLACE_VENCIDA.has(errorAuth.code)) ||
        !huboCanje(variante)
      setError(
        errorAuth.code === 'weak_password'
          ? 'La contraseña es muy débil: usa al menos 8 caracteres con letras y números.'
          : errorAuth.code === 'same_password'
            ? 'La contraseña nueva debe ser distinta de la anterior.'
            : enlaceVencido
              ? 'No se pudo guardar la contraseña. Solicita un enlace nuevo.'
              : 'No se pudo guardar la contraseña. Revisa tu conexión e inténtalo de nuevo.',
      )
      return
    }
    // La contraseña ya está guardada: el enlace no vuelve a dar paso al formulario, y si lo que
    // sigue falla, al menos se sabe que la contraseña nueva sirve.
    recordarGuardada(variante)
    try {
      await completarIngreso()
      olvidarGuardada(variante)
      navegar('/', { replace: true })
    } catch {
      setEnviando(false)
      setGuardada(true)
    }
  }

  if (guardada) {
    return (
      <PantallaAcceso titulo={textos.titulo}>
        <div className="flex flex-col gap-4">
          <Aviso tipo="exito">{MENSAJE_CONTRASENA_GUARDADA}</Aviso>
          <Boton
            onClick={() => {
              olvidarGuardada(variante)
              navegar('/ingresar', { replace: true })
            }}
          >
            Ir a ingresar
          </Boton>
        </div>
      </PantallaAcceso>
    )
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
