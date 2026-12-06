import { ArrowLeft } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioVinculos } from '../../services/vinculos'
import { ETIQUETA_PARENTESCO } from '../../types/familia'
import {
  ETIQUETA_ESTADO_SOLICITUD,
  ETIQUETA_VERIFICACION,
  type DetalleVinculo,
  type Verificacion,
} from '../../types/vinculos'
import { DialogoMotivo } from '../organizacion/DialogoMotivo'
import { fechaLegible, instanteLegible } from '../organizacion/formato'

type Accion = 'aprobar' | 'rechazar' | 'revocar' | 'corregir'

const IDENTIFICADO_CON: Record<string, string> = {
  DNI: 'DNI',
  CE: 'carné de extranjería',
  CODIGO_ESTUDIANTE: 'código de estudiante',
  PASAPORTE: 'pasaporte',
  ID_ESTUDIANTE: 'ID del carnet',
}

/** Datos para decidir una solicitud (N-126, N-127) y sus acciones (N-120, N-121, N-131). */
export function DetalleSolicitudPage() {
  const { id = '' } = useParams()
  const detalle = useConsulta(`vinculo:${id}`, (senal) => servicioVinculos.detalle(id, senal))
  const [accion, setAccion] = useState<Accion | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const v = detalle.datos

  function hecho(texto: string) {
    setMensaje(texto)
    detalle.recargar()
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <Link
        to="/apoderados/solicitudes"
        className="inline-flex items-center gap-1 self-start text-sm font-medium text-primario hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Solicitudes de apoderados
      </Link>
      {detalle.error ? <Aviso tipo="error">{detalle.error}</Aviso> : null}
      {!v && !detalle.error ? <Cargando texto="Cargando la solicitud…" /> : null}
      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}

      {v ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold text-texto">
              {v.solicitante.nombres} {v.solicitante.apellidos}
            </h1>
            <Insignia tono={v.estado === 'PENDIENTE' ? 'aviso' : 'neutro'}>
              {ETIQUETA_ESTADO_SOLICITUD[v.estado]}
            </Insignia>
          </div>

          {v.propia ? (
            <Aviso tipo="info">Es tu propia solicitud: debe aprobarla otra persona (N-118).</Aviso>
          ) : null}
          {v.posible_duplicado ? (
            <Aviso tipo="aviso">
              <span className="font-semibold">Posible duplicado.</span> Otra cuenta con el mismo
              documento tiene una solicitud{' '}
              {v.posible_duplicado.estado === 'APROBADO' ? 'ya aprobada' : 'pendiente'} de este
              estudiante. Compara el correo de las dos, aprueba la de la cuenta que confirmó su
              correo y rechaza la otra.{' '}
              <Link
                to={`/apoderados/solicitudes/${v.posible_duplicado.id}`}
                className="font-medium underline"
              >
                Ver la otra solicitud
              </Link>
            </Aviso>
          ) : null}
          {v.estado === 'PENDIENTE' && !v.propia ? (
            <Aviso tipo="aviso">
              Si no reconoces al solicitante, llama a su celular registrado o pide que se acerque a
              la institución antes de aprobar.
            </Aviso>
          ) : null}
          {v.estado === 'PENDIENTE' && v.requiere_autorizacion ? (
            <Aviso tipo="error">
              <span className="font-semibold">
                Atención: no es la madre, el padre ni el tutor legal.
              </span>{' '}
              Antes de aprobar, confirma que tienes la autorización escrita de uno de ellos (N-223)
              y guárdala en la institución. Sin ella, no apruebes.
            </Aviso>
          ) : null}
          {!v.solicitante.correo_confirmado ? (
            <Aviso tipo="aviso">
              Todavía no confirmó su correo. Podrás aprobarla cuando lo haga.
            </Aviso>
          ) : null}
          {v.estudiante_detalle.cambio_de_aula ? (
            <Aviso tipo="aviso">
              Indicó {v.grado}.º {v.seccion}, pero el estudiante ahora está en{' '}
              {v.estudiante_detalle.aula_actual}. Confírmalo antes de aprobar.
            </Aviso>
          ) : null}
          {v.estado === 'PENDIENTE' && !v.estudiante_detalle.aula_actual ? (
            <Aviso tipo="aviso">
              El estudiante ya no tiene un aula vigente: no se puede aprobar.
            </Aviso>
          ) : null}

          <div className="flex flex-wrap gap-2">
            {v.acciones.aprobar ? (
              <Boton onClick={() => setAccion('aprobar')}>Aprobar</Boton>
            ) : null}
            {v.acciones.rechazar ? (
              <Boton variante="peligro" onClick={() => setAccion('rechazar')}>
                Rechazar
              </Boton>
            ) : null}
            {v.acciones.revocar ? (
              <Boton variante="peligro" onClick={() => setAccion('revocar')}>
                Quitar acceso al apoderado
              </Boton>
            ) : null}
            {!v.propia ? (
              <Boton variante="secundario" onClick={() => setAccion('corregir')}>
                Corregir datos del apoderado
              </Boton>
            ) : null}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Bloque titulo="Solicitante">
              <Dato etiqueta="Parentesco">
                {v.parentesco === 'OTRO' ? v.parentesco_otro : ETIQUETA_PARENTESCO[v.parentesco]}
              </Dato>
              <Dato etiqueta="Documento">
                {v.solicitante.tipo_documento} {v.solicitante.numero_documento}
              </Dato>
              <Dato etiqueta="Celular">{v.solicitante.telefono}</Dato>
              <Dato etiqueta="Correo">{v.solicitante.correo ?? '—'}</Dato>
              <Dato etiqueta="Enviada">{instanteLegible(v.solicitado_en)}</Dato>
              {v.solicitante.es_personal ? (
                <Dato etiqueta="Nota">Trabaja en la institución</Dato>
              ) : null}
            </Bloque>
            <Bloque titulo="Estudiante">
              <Dato etiqueta="Nombre">
                <Link
                  to={`/estudiantes/${v.estudiante.id}`}
                  className="text-primario hover:underline"
                >
                  {v.estudiante.apellidos}, {v.estudiante.nombres}
                </Link>{' '}
                ({v.estudiante.codigo})
              </Dato>
              <Dato etiqueta="Aula actual">
                {v.estudiante_detalle.aula_actual ?? 'Sin aula vigente'}
              </Dato>
              <Dato etiqueta="Documento">
                {v.estudiante_detalle.documento
                  ? `${v.estudiante_detalle.documento.tipo} ${v.estudiante_detalle.documento.numero}`
                  : '—'}
              </Dato>
              <Dato etiqueta="Fecha de nacimiento">
                {fechaLegible(v.estudiante_detalle.fecha_nacimiento)}
              </Dato>
              <Dato etiqueta="Lo identificó con">
                {IDENTIFICADO_CON[v.identificado_con] ?? v.identificado_con}
              </Dato>
            </Bloque>
          </div>

          {v.aprobado_en ? (
            <Bloque titulo="Aprobación">
              <Dato etiqueta="Aprobó">
                {v.aprobado_por} el {instanteLegible(v.aprobado_en)}
              </Dato>
              <Dato etiqueta="Cómo se verificó">
                {v.verificacion ? ETIQUETA_VERIFICACION[v.verificacion] : '—'}
                {v.verificacion_otro ? `: ${v.verificacion_otro}` : ''}
              </Dato>
              {v.requiere_autorizacion ? (
                <Dato etiqueta="Autorización escrita del padre, madre o tutor">
                  {v.autorizacion_escrita
                    ? 'Sí, recibida'
                    : 'No consta (aprobado antes de la regla)'}
                </Dato>
              ) : null}
            </Bloque>
          ) : null}
          {v.motivo ? (
            <Bloque titulo="Motivo (interno)">
              <p className="text-sm text-texto">{v.motivo}</p>
            </Bloque>
          ) : null}

          <Listas detalle={v} />
          <Dialogos detalle={v} accion={accion} cerrar={() => setAccion(null)} hecho={hecho} />
        </>
      ) : null}
    </div>
  )
}

function Listas({ detalle }: { detalle: DetalleVinculo }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Bloque titulo="Otros apoderados del estudiante">
        {detalle.otros_apoderados.length === 0 ? (
          <p className="text-sm text-texto-suave">Ninguno.</p>
        ) : (
          <ul className="text-sm">
            {detalle.otros_apoderados.map((o, n) => (
              <li key={n}>
                {o.nombre} ·{' '}
                {o.parentesco === 'OTRO' ? o.parentesco_otro : ETIQUETA_PARENTESCO[o.parentesco]} ·{' '}
                {ETIQUETA_ESTADO_SOLICITUD[o.estado]}
              </li>
            ))}
          </ul>
        )}
      </Bloque>
      <Bloque titulo="Antecedentes y otras solicitudes">
        {detalle.antecedentes.length === 0 && detalle.otras_solicitudes.length === 0 ? (
          <p className="text-sm text-texto-suave">Ninguno.</p>
        ) : (
          <ul className="text-sm">
            {detalle.antecedentes.map((a, n) => (
              <li key={`a${n}`}>
                Con este estudiante: {ETIQUETA_ESTADO_SOLICITUD[a.estado].toLowerCase()}
                {a.resuelto_en ? ` el ${instanteLegible(a.resuelto_en)}` : ''}
                {a.motivo ? ` (${a.motivo})` : ''}
              </li>
            ))}
            {detalle.otras_solicitudes.map((o, n) => (
              <li key={`o${n}`}>
                {o.estudiante} ({o.codigo}) · {ETIQUETA_ESTADO_SOLICITUD[o.estado]}
              </li>
            ))}
          </ul>
        )}
      </Bloque>
    </div>
  )
}

function Dialogos({
  detalle,
  accion,
  cerrar,
  hecho,
}: {
  detalle: DetalleVinculo
  accion: Accion | null
  cerrar: () => void
  hecho: (texto: string) => void
}) {
  const [verificacion, setVerificacion] = useState<Verificacion | ''>('')
  const [otro, setOtro] = useState('')
  const [autorizacion, setAutorizacion] = useState(false)
  const nombre = `${detalle.estudiante.apellidos}, ${detalle.estudiante.nombres}`
  if (accion === 'corregir') {
    return <DialogoCorregirApoderado detalle={detalle} cerrar={cerrar} hecho={hecho} />
  }

  if (accion === 'aprobar') {
    return (
      <DialogoMotivo
        abierto
        titulo="Aprobar solicitud"
        descripcion={`${detalle.solicitante.nombres} ${detalle.solicitante.apellidos} podrá ver la asistencia de ${nombre}.`}
        textoBoton="Aprobar"
        requiereMotivo={false}
        validar={() => {
          if (!verificacion) return 'Indica cómo confirmaste que es el apoderado.'
          if (verificacion === 'OTRO' && otro.trim().length < 3)
            return 'Describe cómo lo confirmaste (al menos 3 caracteres).'
          if (detalle.requiere_autorizacion && !autorizacion)
            return 'Marca que tienes la autorización escrita del padre, la madre o el tutor legal.'
          return null
        }}
        ejecutar={(op) =>
          servicioVinculos.aprobar(
            op,
            detalle.id,
            verificacion as Verificacion,
            verificacion === 'OTRO' ? otro.trim() : null,
            detalle.requiere_autorizacion && autorizacion,
          )
        }
        alCerrar={() => {
          setVerificacion('')
          setOtro('')
          setAutorizacion(false)
          cerrar()
        }}
        alCompletar={() => hecho('Solicitud aprobada.')}
      >
        <Selector
          etiqueta="¿Cómo confirmaste que es el apoderado?"
          value={verificacion}
          onChange={(e) => setVerificacion(e.target.value as Verificacion | '')}
        >
          <option value="">Elige una opción</option>
          {(Object.keys(ETIQUETA_VERIFICACION) as Verificacion[]).map((k) => (
            <option key={k} value={k}>
              {ETIQUETA_VERIFICACION[k]}
            </option>
          ))}
        </Selector>
        {verificacion === 'OTRO' ? (
          <Campo
            etiqueta="Describe cómo"
            value={otro}
            onChange={(e) => setOtro(e.target.value)}
            maxLength={200}
          />
        ) : null}
        {detalle.requiere_autorizacion ? (
          <label className="flex items-start gap-2 text-sm text-texto">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-primario"
              checked={autorizacion}
              onChange={(e) => setAutorizacion(e.target.checked)}
            />
            <span>
              Tengo la autorización escrita del padre, la madre o el tutor legal de este estudiante.
            </span>
          </label>
        ) : null}
      </DialogoMotivo>
    )
  }
  if (accion === 'rechazar' || accion === 'revocar') {
    const rechazo = accion === 'rechazar'
    return (
      <DialogoMotivo
        abierto
        peligro
        titulo={rechazo ? 'Rechazar solicitud' : 'Quitar acceso al apoderado'}
        descripcion={
          rechazo
            ? 'El motivo es interno: el apoderado solo verá que se acerque a la institución.'
            : `Dejará de ver a ${nombre} desde ya. El motivo es interno.`
        }
        textoBoton={rechazo ? 'Rechazar' : 'Quitar acceso'}
        ejecutar={(op, motivo) =>
          rechazo
            ? servicioVinculos.rechazar(op, detalle.id, motivo)
            : servicioVinculos.revocar(op, detalle.id, motivo)
        }
        alCerrar={cerrar}
        alCompletar={() => hecho(rechazo ? 'Solicitud rechazada.' : 'Vínculo revocado.')}
      />
    )
  }
  return null
}

/**
 * N-213: nombres, apellidos y documento del apoderado los corrige la institución a su
 * pedido (él solo cambia su celular y su correo). Quién puede lo decide SQL.
 */
function DialogoCorregirApoderado({
  detalle,
  cerrar,
  hecho,
}: {
  detalle: DetalleVinculo
  cerrar: () => void
  hecho: (texto: string) => void
}) {
  const s = detalle.solicitante
  const [nombres, setNombres] = useState(s.nombres)
  const [apellidos, setApellidos] = useState(s.apellidos)
  const [tipo, setTipo] = useState<'DNI' | 'CE'>(s.tipo_documento === 'CE' ? 'CE' : 'DNI')
  const [numero, setNumero] = useState(s.numero_documento)

  return (
    <DialogoMotivo
      abierto
      titulo="Corregir datos del apoderado"
      descripcion="Corrige solo lo que el apoderado pidió y comprobaste con su documento. El celular y el correo los cambia él desde «Mis datos»."
      textoBoton="Guardar corrección"
      validar={() => {
        if (!nombres.trim() || !apellidos.trim()) return 'Indica los nombres y los apellidos.'
        const n = numero.replace(/\s/g, '')
        if (tipo === 'DNI' && !/^\d{8}$/.test(n)) return 'El DNI debe tener 8 dígitos.'
        if (tipo === 'CE' && !/^[0-9A-Za-z]{9,12}$/.test(n))
          return 'El carné de extranjería debe tener de 9 a 12 letras o dígitos.'
        return null
      }}
      ejecutar={(op, motivo) =>
        servicioVinculos.corregirApoderado(op, detalle.id, {
          nombres: nombres.trim(),
          apellidos: apellidos.trim(),
          tipo_documento: tipo,
          numero_documento: numero.replace(/\s/g, ''),
          motivo,
        })
      }
      alCerrar={cerrar}
      alCompletar={() => hecho('Datos del apoderado corregidos.')}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo
          etiqueta="Nombres"
          value={nombres}
          onChange={(e) => setNombres(e.target.value)}
          maxLength={100}
        />
        <Campo
          etiqueta="Apellidos"
          value={apellidos}
          onChange={(e) => setApellidos(e.target.value)}
          maxLength={100}
        />
        <Selector
          etiqueta="Documento"
          value={tipo}
          onChange={(e) => setTipo(e.target.value as 'DNI' | 'CE')}
        >
          <option value="DNI">DNI</option>
          <option value="CE">Carné de extranjería</option>
        </Selector>
        <Campo
          etiqueta="Número de documento"
          value={numero}
          onChange={(e) => setNumero(e.target.value)}
          maxLength={20}
        />
      </div>
    </DialogoMotivo>
  )
}

function Bloque({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section
      className="flex flex-col gap-2 rounded-lg border border-borde bg-superficie p-4"
      aria-label={titulo}
    >
      <h2 className="text-base font-semibold text-texto">{titulo}</h2>
      {children}
    </section>
  )
}

function Dato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <p className="text-sm">
      <span className="text-texto-suave">{etiqueta}: </span>
      <span className="text-texto">{children}</span>
    </p>
  )
}
