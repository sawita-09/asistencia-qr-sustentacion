import { Building2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'

import { AreaTexto } from '../../components/AreaTexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { EstadoComandoAviso } from '../../components/EstadoComandoAviso'
import { useComando } from '../../hooks/useComando'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioOrganizacion } from '../../services/organizacion'
import {
  CAMPOS_INSTITUCION,
  type CampoInstitucion,
  type Institucion,
} from '../../types/organizacion'
import { instanteLegible } from './formato'
import { cambiosInstitucion } from './institucion'

/** Información institucional (RF-ORG-05). Solo ADMIN edita: el servidor lo exige. */
export function InstitucionPage() {
  const consulta = useConsulta('institucion', (senal) =>
    servicioOrganizacion.consultarInstitucion(senal),
  )
  const [exito, setExito] = useState<string | null>(null)

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <Building2 className="size-6" aria-hidden="true" />
          Información institucional
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Encabezado de los reportes oficiales. Cada cambio exige motivo y queda en la auditoría.
        </p>
      </div>
      {exito ? <Aviso tipo="exito">{exito}</Aviso> : null}
      {consulta.error ? (
        <Aviso tipo="error">{consulta.error}</Aviso>
      ) : !consulta.datos ? (
        <Cargando texto="Cargando la institución…" />
      ) : (
        <Formulario
          key={consulta.datos.actualizado_en}
          guardada={consulta.datos}
          alGuardar={() => {
            setExito('Información institucional actualizada.')
            consulta.recargar()
          }}
        />
      )}
    </div>
  )
}

function Formulario({ guardada, alGuardar }: { guardada: Institucion; alGuardar: () => void }) {
  const [valores, setValores] = useState<Record<CampoInstitucion, string>>(
    () =>
      Object.fromEntries(CAMPOS_INSTITUCION.map(({ campo }) => [campo, guardada[campo]])) as Record<
        CampoInstitucion,
        string
      >,
  )
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<string | null>(null)
  const comando = useComando(
    (
      operationId: string,
      datos: { cambios: Partial<Record<CampoInstitucion, string>>; motivo: string },
    ) => servicioOrganizacion.actualizarInstitucion(operationId, datos.cambios, datos.motivo),
  )
  const cambios = cambiosInstitucion(guardada, valores)
  const hayCambios = Object.keys(cambios).length > 0

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (!hayCambios) {
      setError('No hay cambios que guardar.')
      return
    }
    if (Object.values(cambios).some((v) => !v)) {
      setError('Ningún campo puede quedar vacío.')
      return
    }
    if (motivo.trim().length < 3) {
      setError('Indica el motivo (al menos 3 caracteres).')
      return
    }
    setError(null)
    const resultado = await comando.enviar({ cambios, motivo: motivo.trim() })
    if (resultado) {
      alGuardar()
    }
  }

  return (
    <form
      onSubmit={enviar}
      className="flex flex-col gap-4 rounded-lg border border-borde bg-superficie p-5"
      noValidate
    >
      <EstadoComandoAviso estado={comando.estado} />
      {error ? <Aviso tipo="error">{error}</Aviso> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        {CAMPOS_INSTITUCION.map(({ campo, etiqueta }) => (
          <Campo
            key={campo}
            etiqueta={etiqueta}
            value={valores[campo]}
            onChange={(e) => setValores({ ...valores, [campo]: e.target.value })}
            maxLength={120}
          />
        ))}
      </div>
      <p className="text-xs text-texto-suave">
        Zona horaria: {guardada.zona_horaria} (no se cambia desde la aplicación). Última
        actualización: {instanteLegible(guardada.actualizado_en)}.
      </p>
      <AreaTexto
        etiqueta="Motivo del cambio"
        ayuda="Queda registrado en la auditoría."
        value={motivo}
        onChange={(e) => setMotivo(e.target.value)}
        maxLength={500}
      />
      <div className="flex justify-end">
        <Boton
          type="submit"
          cargando={comando.ocupado}
          disabled={!hayCambios && !comando.pendiente}
        >
          {comando.pendiente ? 'Reintentar' : 'Guardar cambios'}
        </Boton>
      </div>
    </form>
  )
}
