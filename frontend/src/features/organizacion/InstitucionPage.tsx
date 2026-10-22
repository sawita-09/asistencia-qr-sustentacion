import { Building2, Globe, Landmark, MapPin, type LucideIcon } from 'lucide-react'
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

/** Las secciones del formulario (el orden de las referencias de Figma). */
const SECCIONES: {
  titulo: string
  descripcion: string
  Icono: LucideIcon
  campos: CampoInstitucion[]
}[] = [
  {
    titulo: 'Datos de la institución',
    descripcion: 'Identifican a la I. E. en los reportes oficiales.',
    Icono: Building2,
    campos: ['nombre_ie', 'numero_ie', 'codigo_modular', 'gestion', 'nivel', 'turno'],
  },
  {
    titulo: 'DRE y UGEL',
    descripcion: 'Instancias de gestión educativa a las que pertenece.',
    Icono: Landmark,
    campos: ['dre_codigo', 'dre_nombre', 'ugel_codigo', 'ugel_nombre'],
  },
  {
    titulo: 'Ubicación',
    descripcion: 'Departamento, provincia y distrito.',
    Icono: MapPin,
    campos: ['departamento', 'provincia', 'distrito'],
  },
]
const ETIQUETA = Object.fromEntries(CAMPOS_INSTITUCION.map((c) => [c.campo, c.etiqueta])) as Record<
  CampoInstitucion,
  string
>
import { cambiosInstitucion } from './institucion'

/** Información institucional (RF-ORG-05). Solo ADMIN edita: el servidor lo exige. */
export function InstitucionPage() {
  const consulta = useConsulta('institucion', (senal) =>
    servicioOrganizacion.consultarInstitucion(senal),
  )
  const [exito, setExito] = useState<string | null>(null)

  return (
    <div className="flex flex-col gap-5">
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
      className="overflow-hidden rounded-xl border border-borde bg-superficie"
      noValidate
    >
      {comando.estado.fase === 'verificando' || comando.estado.fase === 'error' || error ? (
        <div className="flex flex-col gap-2 border-b border-borde p-5">
          <EstadoComandoAviso estado={comando.estado} />
          {error ? <Aviso tipo="error">{error}</Aviso> : null}
        </div>
      ) : null}

      {SECCIONES.map(({ titulo, descripcion, Icono, campos }) => (
        <fieldset key={titulo} className="border-b border-borde p-5">
          <legend className="sr-only">{titulo}</legend>
          <div className="mb-4 flex items-start gap-3" aria-hidden="true">
            <Icono className="mt-0.5 size-5 shrink-0 text-primario" />
            <div>
              <p className="font-semibold text-texto">{titulo}</p>
              <p className="text-xs text-texto-suave">{descripcion}</p>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {campos.map((campo) => (
              <Campo
                key={campo}
                etiqueta={ETIQUETA[campo]}
                value={valores[campo]}
                onChange={(e) => setValores({ ...valores, [campo]: e.target.value })}
                maxLength={120}
              />
            ))}
          </div>
        </fieldset>
      ))}

      <section aria-label="Preferencias regionales" className="border-b border-borde p-5">
        <div className="flex items-start gap-3">
          <Globe className="mt-0.5 size-5 shrink-0 text-primario" aria-hidden="true" />
          <div>
            <p className="font-semibold text-texto">Preferencias regionales</p>
            <p className="text-sm text-texto">
              Zona horaria: <span className="font-medium">{guardada.zona_horaria}</span>
            </p>
            <p className="text-xs text-texto-suave">
              Define la fecha oficial de cada registro; no se cambia desde la aplicación.
            </p>
          </div>
        </div>
      </section>

      <div className="flex flex-col gap-4 bg-fondo/60 p-5">
        <AreaTexto
          etiqueta="Motivo del cambio"
          ayuda="Queda registrado en la auditoría."
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          maxLength={500}
        />
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-texto-suave">
            Última actualización: {instanteLegible(guardada.actualizado_en)}
          </p>
          <Boton
            type="submit"
            cargando={comando.ocupado}
            disabled={!hayCambios && !comando.pendiente}
          >
            {comando.pendiente ? 'Reintentar' : 'Guardar cambios'}
          </Boton>
        </div>
      </div>
    </form>
  )
}
