import { MailCheck, UserPlus } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { CaptchaTurnstile } from '../../components/CaptchaTurnstile'
import { useConsulta } from '../../hooks/useConsulta'
import { AVISO_CORREO_GMAIL } from '../../lib/avisoCorreo'
import { config } from '../../lib/config'
import { ErrorApi, nuevoOperationId } from '../../services/api'
import { servicioFamilia } from '../../services/familia'
import type { DatosRegistro } from '../../types/familia'
import { PantallaAcceso } from '../acceso/PantallaAcceso'
import { AvisoPrivacidadCampo } from './AvisoPrivacidadCampo'
import { CamposApoderado } from './CamposApoderado'
import { CamposEstudiante } from './CamposEstudiante'
import {
  ESTUDIANTE_VACIO,
  PERFIL_VACIO,
  limpiarEstudiante,
  normalizarTelefono,
  validarEstudiante,
  validarPerfil,
} from './reglas'

/**
 * Registro público del apoderado con el primer hijo (N-98 a N-101). Si los datos del
 * estudiante no coinciden, no se crea nada. Si coinciden, llega un enlace al correo
 * para crear la contraseña (N-105) y la solicitud queda pendiente de aprobación.
 */
export function RegistroPage() {
  const [nombres, setNombres] = useState('')
  const [apellidos, setApellidos] = useState('')
  const [correo, setCorreo] = useState('')
  const [perfil, setPerfil] = useState(PERFIL_VACIO)
  const [estudiante, setEstudiante] = useState(ESTUDIANTE_VACIO)
  const [aceptado, setAceptado] = useState(false)
  const [captcha, setCaptcha] = useState<string | null>(null)
  const [captchaFallo, setCaptchaFallo] = useState(false)
  // Cada token del CAPTCHA sirve una vez: tras cada envío se pide otro.
  const [vueltaCaptcha, setVueltaCaptcha] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [enviadoA, setEnviadoA] = useState<string | null>(null)

  const aviso = useConsulta('aviso-privacidad', (senal) => servicioFamilia.avisoPrivacidad(senal))
  // Sin sesión no se puede consultar una operación incierta (useComando lo haría):
  // se reintenta con la misma clave, que el servidor resuelve sin duplicar.
  const operacion = useRef(nuevoOperationId())
  const [enviando, setEnviando] = useState(false)
  const [rechazo, setRechazo] = useState<{ mensaje: string; incierto: boolean } | null>(null)

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const problema =
      (nombres.trim() && apellidos.trim() ? null : 'Indica tus nombres y apellidos.') ??
      (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo.trim()) ? null : 'Indica un correo válido.') ??
      validarPerfil(perfil) ??
      validarEstudiante(estudiante) ??
      (aceptado && aviso.datos ? null : 'Debes leer y aceptar el aviso de privacidad.') ??
      (captcha ? null : 'Marca la casilla «No soy un robot».')
    setError(problema)
    if (problema || !aviso.datos || !captcha) return
    const datos: DatosRegistro = {
      ...perfil,
      ...limpiarEstudiante(estudiante),
      numero_documento: perfil.numero_documento.trim().toUpperCase(),
      telefono: normalizarTelefono(perfil.telefono),
      privacidad_version: aviso.datos.version,
      captcha,
      correo: correo.trim(),
      nombres: nombres.trim(),
      apellidos: apellidos.trim(),
    }
    setEnviando(true)
    setRechazo(null)
    try {
      const resultado = await servicioFamilia.registrar(operacion.current, datos)
      setEnviadoA(resultado.correo ?? datos.correo)
    } catch (e) {
      const incierto = !(e instanceof ErrorApi) || e.resultadoIncierto
      setRechazo({
        mensaje:
          e instanceof ErrorApi && !incierto
            ? e.message
            : 'No se pudo confirmar el registro. Revisa tu conexión y vuelve a intentar: no se duplicará.',
        incierto,
      })
      // Un rechazo definitivo (datos que no coinciden) no deja nada a medias: el
      // siguiente intento, con otros datos, es una operación nueva.
      if (!incierto) operacion.current = nuevoOperationId()
    } finally {
      setEnviando(false)
      setCaptcha(null)
      setVueltaCaptcha((v) => v + 1)
    }
  }

  if (enviadoA) {
    return (
      <PantallaAcceso titulo="Revisa tu correo">
        <div className="flex flex-col items-center gap-4 text-center text-sm text-texto">
          <MailCheck className="size-10 text-exito" aria-hidden="true" />
          <p>
            Te enviamos un enlace a <span className="font-semibold">{enviadoA}</span>. Ábrelo para
            crear tu contraseña. El enlace vence en un día.
          </p>
          <p>
            ¿No lo ves? Revisa «Spam» o «Correo no deseado» y que tu correo tenga espacio libre. Si
            vuelves a registrarte, usa el mismo correo. Si es de Hotmail u Outlook y no llega,
            regístrate con uno de Gmail.
          </p>
          <p className="text-texto-suave">
            La institución revisará tu solicitud. Puede tardar hasta cinco días hábiles; mientras
            tanto no verás los datos del estudiante.
          </p>
          <Link to="/ingresar" className="font-medium text-primario hover:underline">
            Volver a Ingresar
          </Link>
        </div>
      </PantallaAcceso>
    )
  }

  return (
    <PantallaAcceso titulo="Crear cuenta de apoderado" amplia>
      <form onSubmit={enviar} className="flex flex-col gap-6" noValidate>
        <p className="text-sm text-texto-suave">
          Solo para madres, padres y apoderados. Si trabajas en el colegio, ingresa con tu cuenta y
          agrega a tu hijo desde «Mi familia».
        </p>
        {rechazo ? (
          <Aviso tipo={rechazo.incierto ? 'aviso' : 'error'}>{rechazo.mensaje}</Aviso>
        ) : null}

        <fieldset className="flex flex-col gap-4">
          <legend className="mb-2 text-base font-semibold text-texto">Tus datos</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo
              etiqueta="Nombres"
              value={nombres}
              onChange={(e) => setNombres(e.target.value)}
              maxLength={100}
              autoComplete="given-name"
            />
            <Campo
              etiqueta="Apellidos"
              value={apellidos}
              onChange={(e) => setApellidos(e.target.value)}
              maxLength={100}
              autoComplete="family-name"
            />
          </div>
          <Campo
            etiqueta="Correo electrónico"
            type="email"
            value={correo}
            onChange={(e) => setCorreo(e.target.value)}
            maxLength={254}
            autoComplete="email"
            ayuda={`Te enviaremos un enlace para crear tu contraseña. ${AVISO_CORREO_GMAIL}`}
          />
          <CamposApoderado perfil={perfil} cambiar={setPerfil} />
        </fieldset>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-base font-semibold text-texto">Tu hija o hijo</legend>
          <p className="text-xs text-texto-suave">
            Si tienes más hijos en el colegio, los agregas después desde tu cuenta.
          </p>
          <CamposEstudiante datos={estudiante} cambiar={setEstudiante} />
        </fieldset>

        <AvisoPrivacidadCampo
          aviso={aviso.datos}
          error={aviso.error}
          aceptado={aceptado}
          cambiar={setAceptado}
        />

        <CaptchaTurnstile
          key={vueltaCaptcha}
          claveSitio={config.turnstileSiteKey}
          alResolver={(token) => {
            setCaptcha(token)
            setCaptchaFallo(false)
          }}
          alFallar={() => setCaptchaFallo(true)}
        />
        {captchaFallo ? (
          <Aviso tipo="aviso">
            No se pudo cargar la verificación «No soy un robot». Revisa tu conexión y recarga la
            página.
          </Aviso>
        ) : null}

        {error ? (
          <p className="text-sm text-peligro" role="alert">
            {error}
          </p>
        ) : null}

        <div className="flex flex-col-reverse items-center gap-3 sm:flex-row sm:justify-between">
          <span className="flex flex-col items-center gap-1 sm:items-start">
            <Link to="/ingresar" className="text-sm font-medium text-primario hover:underline">
              Ya tengo cuenta
            </Link>
            <Link
              to="/ayuda/familias"
              className="text-sm font-medium text-primario hover:underline"
            >
              ¿Cómo funciona para las familias?
            </Link>
          </span>
          <Boton type="submit" cargando={enviando}>
            {enviando ? null : <UserPlus className="size-4" aria-hidden="true" />}
            {rechazo?.incierto ? 'Reintentar' : 'Crear cuenta'}
          </Boton>
        </div>
      </form>
    </PantallaAcceso>
  )
}
