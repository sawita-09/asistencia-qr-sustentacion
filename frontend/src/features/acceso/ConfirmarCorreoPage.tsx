import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Cargando } from '../../components/Cargando'
import { supabase } from '../../lib/supabase'
import { datosDelEnlace } from './contrasena'
import { PantallaAcceso } from './PantallaAcceso'

type Resultado =
  { estado: 'sin-enlace' } | { estado: 'error' } | { estado: 'falta-el-otro' } | { estado: 'listo' }

/**
 * Confirmación del cambio de correo del apoderado (N-213). Auth envía un enlace al
 * correo actual y otro al nuevo; cada uno trae un código de un solo uso que esta
 * página canjea (nunca la sesión en la URL, §11.2). Con el segundo, el cambio se
 * completa: Auth abre una sesión nueva que el sistema no registró, así que se cierra
 * en este navegador y se pide ingresar con el correo nuevo.
 */
async function confirmar(): Promise<Resultado> {
  const enlace = datosDelEnlace(window.location.search, 'email_change')
  if (!enlace) {
    return { estado: 'sin-enlace' }
  }
  // El código sale de la barra de direcciones y del historial antes de usarlo.
  window.history.replaceState(null, '', window.location.pathname)
  const { data, error } = await supabase.auth.verifyOtp({
    token_hash: enlace.tokenHash,
    type: 'email_change',
  })
  if (error) {
    return { estado: 'error' }
  }
  if (!data.session) {
    return { estado: 'falta-el-otro' }
  }
  await supabase.auth.signOut({ scope: 'local' })
  return { estado: 'listo' }
}

export function ConfirmarCorreoPage() {
  // Un solo canje aunque el efecto se ejecute dos veces (StrictMode): el código es de un uso.
  const canje = useRef<Promise<Resultado> | null>(null)
  const [resultado, setResultado] = useState<Resultado | null>(null)

  useEffect(() => {
    let vigente = true
    canje.current ??= confirmar()
    void canje.current.then((r) => {
      if (vigente) setResultado(r)
    })
    return () => {
      vigente = false
    }
  }, [])

  if (!resultado) {
    return <Cargando texto="Confirmando tu correo…" />
  }

  return (
    <PantallaAcceso titulo="Cambio de correo">
      <div className="flex flex-col gap-4">
        {resultado.estado === 'listo' ? (
          <Aviso tipo="exito">
            Listo: tu correo cambió. Desde ahora ingresa con tu correo nuevo y tu misma contraseña.
          </Aviso>
        ) : resultado.estado === 'falta-el-otro' ? (
          <Aviso tipo="info">
            Confirmaste este correo. Para terminar el cambio, abre también el enlace que llegó al
            otro correo (el actual o el nuevo). Hasta entonces sigues ingresando con el actual.
          </Aviso>
        ) : resultado.estado === 'error' ? (
          <Aviso tipo="error">
            El enlace venció, ya se usó o no es válido. Si todavía quieres cambiar tu correo, pídelo
            de nuevo desde «Mis datos» en tu cuenta.
          </Aviso>
        ) : (
          <Aviso tipo="error">Abre esta página desde el enlace que te enviamos por correo.</Aviso>
        )}
        <Link to="/ingresar" className="text-center text-sm text-primario hover:underline">
          Ir a ingresar
        </Link>
      </div>
    </PantallaAcceso>
  )
}
