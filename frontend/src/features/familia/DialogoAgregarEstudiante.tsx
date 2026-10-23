import { useState, type FormEvent } from 'react'

import { Boton } from '../../components/Boton'
import { Dialogo } from '../../components/Dialogo'
import { EstadoComandoAviso } from '../../components/EstadoComandoAviso'
import { useComando } from '../../hooks/useComando'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioFamilia } from '../../services/familia'
import type { DatosEstudiante, PerfilApoderado } from '../../types/familia'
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

type Entrada = DatosEstudiante & Partial<PerfilApoderado>

/**
 * Agregar un estudiante desde la sesión (N-102). Quien todavía no es apoderado (el
 * personal que es padre o madre, N-117) completa la primera vez sus datos y acepta
 * el aviso de privacidad. Se monta al abrirse.
 */
export function DialogoAgregarEstudiante({
  esApoderado,
  alCerrar,
  alCompletar,
}: {
  esApoderado: boolean
  alCerrar: () => void
  alCompletar: () => void
}) {
  const [estudiante, setEstudiante] = useState(ESTUDIANTE_VACIO)
  const [perfil, setPerfil] = useState(PERFIL_VACIO)
  const [aceptado, setAceptado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const aviso = useConsulta(`aviso-privacidad:${esApoderado}`, (senal) =>
    esApoderado ? Promise.resolve(null) : servicioFamilia.avisoPrivacidad(senal),
  )
  const comando = useComando((operationId: string, datos: Entrada) =>
    servicioFamilia.solicitarVinculo(operationId, datos),
  )

  function cerrar() {
    if (comando.ocupado) return
    alCerrar()
  }

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const problema =
      (esApoderado ? null : validarPerfil(perfil)) ??
      validarEstudiante(estudiante) ??
      (esApoderado || (aceptado && aviso.datos)
        ? null
        : 'Debes leer y aceptar el aviso de privacidad.')
    setError(problema)
    if (problema) return
    // Tras un rechazo definitivo (datos que no coinciden), el nuevo intento es otra operación.
    if (comando.estado.fase === 'error' && !comando.estado.incierto) comando.reiniciar()
    const resultado = await comando.enviar({
      ...limpiarEstudiante(estudiante),
      ...(esApoderado || !aviso.datos
        ? {}
        : {
            tipo_documento: perfil.tipo_documento,
            numero_documento: perfil.numero_documento.trim().toUpperCase(),
            telefono: normalizarTelefono(perfil.telefono),
            privacidad_version: aviso.datos.version,
          }),
    })
    if (resultado !== null) {
      alCompletar()
      alCerrar()
    }
  }

  return (
    <Dialogo
      abierto
      titulo="Agregar estudiante"
      descripcion="La institución revisará tu solicitud. Puede tardar hasta cinco días hábiles."
      alCerrar={cerrar}
      bloqueado={comando.ocupado}
    >
      <form onSubmit={enviar} className="flex flex-col gap-5" noValidate>
        <EstadoComandoAviso estado={comando.estado} />
        {esApoderado ? null : (
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-sm font-semibold text-texto">
              Tus datos de apoderado
            </legend>
            <p className="text-xs text-texto-suave">Solo se piden la primera vez.</p>
            <CamposApoderado perfil={perfil} cambiar={setPerfil} />
          </fieldset>
        )}
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-sm font-semibold text-texto">Estudiante</legend>
          <CamposEstudiante datos={estudiante} cambiar={setEstudiante} />
        </fieldset>
        {esApoderado ? null : (
          <AvisoPrivacidadCampo
            aviso={aviso.datos}
            error={aviso.error}
            aceptado={aceptado}
            cambiar={setAceptado}
          />
        )}
        {error ? (
          <p className="text-sm text-peligro" role="alert">
            {error}
          </p>
        ) : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Boton variante="secundario" onClick={cerrar} disabled={comando.ocupado}>
            Cancelar
          </Boton>
          <Boton type="submit" cargando={comando.ocupado}>
            {comando.pendiente ? 'Reintentar' : 'Enviar solicitud'}
          </Boton>
        </div>
      </form>
    </Dialogo>
  )
}
