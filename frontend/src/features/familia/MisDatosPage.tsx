import { ArrowLeft, Mail, Phone, UserRound } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { useConsulta } from '../../hooks/useConsulta'
import { AVISO_CORREO_GMAIL } from '../../lib/avisoCorreo'
import { supabase } from '../../lib/supabase'
import { nuevoOperationId } from '../../services/api'
import { servicioFamilia } from '../../services/familia'
import type { MisDatos } from '../../types/familia'
import { mensajeCambioCorreo, validarCorreoNuevo } from './misDatos'
import { normalizarTelefono } from './reglas'

const DOCUMENTO: Record<MisDatos['tipo_documento'], string> = {
  DNI: 'DNI',
  CE: 'Carné de extranjería',
}

/**
 * Datos del apoderado (N-213): el celular y el correo los cambia él; nombres,
 * apellidos y documento los corrige la institución, porque son lo que se verificó
 * al aprobar sus solicitudes.
 */
export function MisDatosPage() {
  const datos = useConsulta('familia-mis-datos', (senal) => servicioFamilia.misDatos(senal))
  const base = useLocation().pathname.startsWith('/mi-familia') ? '/mi-familia' : '/familia'
  const d = datos.datos

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <Link
        to={base}
        className="inline-flex items-center gap-1 self-start text-sm font-medium text-primario hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Mi familia
      </Link>
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <UserRound className="size-6" aria-hidden="true" />
          Mis datos
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Con estos datos el colegio te reconoce como apoderado y se comunica contigo.
        </p>
      </div>
      {datos.error ? <Aviso tipo="error">{datos.error}</Aviso> : null}
      {!d && !datos.error ? <Cargando texto="Cargando tus datos…" /> : null}
      {d ? (
        <>
          <Tarjeta titulo="Tus datos" Icono={UserRound}>
            <dl className="grid gap-3 sm:grid-cols-2">
              <Dato etiqueta="Nombres">{d.nombres}</Dato>
              <Dato etiqueta="Apellidos">{d.apellidos}</Dato>
              <Dato etiqueta={DOCUMENTO[d.tipo_documento]}>{d.numero_documento}</Dato>
            </dl>
            <p className="text-sm text-texto-suave">
              ¿Alguno está mal? Pide a la tutora o al auxiliar que lo corrija: son los datos con los
              que el colegio verificó que eres el apoderado.
            </p>
          </Tarjeta>
          <SeccionCelular datos={d} alCambiar={datos.recargar} />
          <SeccionCorreo datos={d} alCambiar={datos.recargar} />
        </>
      ) : null}
    </div>
  )
}

function SeccionCelular({ datos, alCambiar }: { datos: MisDatos; alCambiar: () => void }) {
  const [telefono, setTelefono] = useState(datos.telefono)
  const [error, setError] = useState<string | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  // Un solo identificador por intento: si la red falla y se reintenta, no se repite el cambio.
  const [operacion, setOperacion] = useState(nuevoOperationId)

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    setMensaje(null)
    const normalizado = normalizarTelefono(telefono)
    if (!/^9\d{8}$/.test(normalizado)) {
      setError('Tu celular debe tener 9 dígitos y empezar con 9.')
      return
    }
    if (normalizado === datos.telefono) {
      setError('Es el mismo celular que ya tienes.')
      return
    }
    setError(null)
    setGuardando(true)
    try {
      const nuevo = await servicioFamilia.cambiarTelefono(operacion, normalizado)
      setTelefono(nuevo.telefono)
      setOperacion(nuevoOperationId())
      setMensaje('Celular actualizado.')
      alCambiar()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar. Inténtalo de nuevo.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Tarjeta titulo="Celular" Icono={Phone}>
      <form onSubmit={guardar} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <Campo
            etiqueta="Tu celular"
            inputMode="tel"
            autoComplete="tel"
            value={telefono}
            onChange={(e) => {
              setTelefono(e.target.value)
              setError(null)
            }}
            error={error}
            ayuda="9 dígitos, empieza con 9. El colegio lo usa para llamarte si hace falta."
          />
        </div>
        <Boton type="submit" cargando={guardando} className="sm:mb-6">
          Guardar celular
        </Boton>
      </form>
      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}
    </Tarjeta>
  )
}

function SeccionCorreo({ datos, alCambiar }: { datos: MisDatos; alCambiar: () => void }) {
  const [correo, setCorreo] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  async function cambiar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    setMensaje(null)
    const problema = validarCorreoNuevo(correo, datos.correo)
    if (problema) {
      setError(problema)
      return
    }
    setError(null)
    setEnviando(true)
    try {
      // Auth envía un enlace al correo actual y otro al nuevo; el cambio se hace al
      // confirmar ambos (double_confirm_changes). El enlace abre /confirmar-correo.
      const { error: errorAuth } = await supabase.auth.updateUser(
        { email: correo.trim() },
        { emailRedirectTo: `${window.location.origin}/confirmar-correo` },
      )
      if (errorAuth) {
        setError(mensajeCambioCorreo(errorAuth))
        return
      }
      setMensaje(
        `Te enviamos un enlace a tu correo actual y otro a ${correo.trim()}. El cambio se hace cuando abras los dos.`,
      )
      setCorreo('')
      alCambiar()
    } catch {
      setError('No se pudo enviar el enlace. Revisa tu conexión e inténtalo de nuevo.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Tarjeta titulo="Correo" Icono={Mail}>
      <dl>
        <Dato etiqueta="Tu correo">{datos.correo ?? '—'}</Dato>
      </dl>
      {datos.correo_pendiente ? (
        <Aviso tipo="aviso">
          Falta confirmar el cambio a {datos.correo_pendiente}: abre los enlaces que llegaron a tu
          correo actual y al nuevo. Mientras tanto, sigues ingresando con el actual.
        </Aviso>
      ) : null}
      {datos.correo_editable ? (
        <form onSubmit={cambiar} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Campo
              etiqueta="Correo nuevo"
              type="email"
              autoComplete="email"
              value={correo}
              onChange={(e) => {
                setCorreo(e.target.value)
                setError(null)
              }}
              error={error}
              ayuda={`Te enviaremos un enlace a cada correo para confirmar que son tuyos. ${AVISO_CORREO_GMAIL}`}
            />
          </div>
          <Boton type="submit" variante="secundario" cargando={enviando} className="sm:mb-6">
            Cambiar correo
          </Boton>
        </form>
      ) : (
        <p className="text-sm text-texto-suave">
          Es el correo de tu cuenta del colegio: lo cambia el administrador.
        </p>
      )}
      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}
    </Tarjeta>
  )
}

function Tarjeta({
  titulo,
  Icono,
  children,
}: {
  titulo: string
  Icono: typeof Mail
  children: ReactNode
}) {
  return (
    <section
      aria-label={titulo}
      className="flex flex-col gap-3 rounded-xl border border-borde bg-superficie p-4 md:p-5"
    >
      <h2 className="flex items-center gap-2 text-base font-semibold text-texto">
        <Icono className="size-4 text-primario" aria-hidden="true" />
        {titulo}
      </h2>
      {children}
    </section>
  )
}

function Dato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium tracking-wide text-texto-suave uppercase">{etiqueta}</dt>
      <dd className="text-sm text-texto">{children}</dd>
    </div>
  )
}
