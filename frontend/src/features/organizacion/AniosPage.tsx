import { Archive, CalendarPlus, DoorOpen, Lock, LockOpen, Pencil, Play } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioOrganizacion } from '../../services/organizacion'
import {
  ETIQUETA_ESTADO_ANIO,
  type Anio,
  type Aula,
  type EstadoAnio,
} from '../../types/organizacion'
import { nombreMes } from '../mensual/meses'
import { DialogoMotivo } from './DialogoMotivo'
import { fechaLegible } from './formato'
import { useAnioElegido } from './useAnioElegido'

const TONO_ESTADO: Record<EstadoAnio, 'exito' | 'primario' | 'aviso' | 'neutro'> = {
  ACTIVO: 'exito',
  PREPARACION: 'primario',
  EN_CIERRE: 'aviso',
  CERRADO: 'neutro',
  REABIERTO: 'aviso',
}

type Dialogo =
  | { tipo: 'nuevo_anio' }
  | { tipo: 'activar'; anio: Anio }
  | { tipo: 'cerrar'; anio: Anio }
  | { tipo: 'reabrir'; anio: Anio }
  | { tipo: 'fechas'; anio: Anio }
  | { tipo: 'nueva_aula'; anio: Anio }
  | { tipo: 'estado_aula'; aula: Aula }
  | null

/** Años escolares y aulas (RF-ORG-01, RF-ORG-02). Solo ADMIN: el servidor lo exige. */
export function AniosPage() {
  const anios = useAnioElegido()
  const [dialogo, setDialogo] = useState<Dialogo>(null)
  const [exito, setExito] = useState<string | null>(null)
  const elegido = anios.elegido

  const aulas = useConsulta(`aulas:${elegido?.id ?? ''}`, (senal) =>
    elegido ? servicioOrganizacion.listarAulas(elegido.id, senal) : Promise.resolve([]),
  )

  function completado(mensaje: string) {
    setExito(mensaje)
    anios.recargar()
    aulas.recargar()
  }

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-texto">Años escolares y aulas</h1>
          <p className="mt-1 text-sm text-texto-suave">
            Un solo año activo a la vez. Al activar el siguiente, el anterior pasa a «en cierre».
          </p>
        </div>
        <Boton onClick={() => setDialogo({ tipo: 'nuevo_anio' })}>
          <CalendarPlus className="size-4" aria-hidden="true" />
          Nuevo año escolar
        </Boton>
      </div>

      {exito ? <Aviso tipo="exito">{exito}</Aviso> : null}
      {anios.error ? <Aviso tipo="error">{anios.error}</Aviso> : null}

      {anios.cargando ? (
        <Cargando texto="Cargando años escolares…" />
      ) : anios.anios.length === 0 ? (
        <p className="rounded-lg border border-dashed border-borde bg-superficie p-8 text-center text-sm text-texto-suave">
          Todavía no hay años escolares. Crea el primero para registrar aulas.
        </p>
      ) : (
        <section aria-label="Años escolares" className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {anios.anios.map((anio) => (
            <article
              key={anio.id}
              className={`flex flex-col gap-3 rounded-lg border bg-superficie p-4 ${
                anio.id === elegido?.id ? 'border-primario' : 'border-borde'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-semibold text-texto">Año {anio.anio}</h2>
                  <p className="text-xs text-texto-suave">
                    {fechaLegible(anio.inicio)} – {fechaLegible(anio.fin)} · {anio.aulas}{' '}
                    {anio.aulas === 1 ? 'aula activa' : 'aulas activas'}
                  </p>
                </div>
                <Insignia tono={TONO_ESTADO[anio.estado]}>
                  {ETIQUETA_ESTADO_ANIO[anio.estado]}
                </Insignia>
              </div>
              <div className="flex flex-wrap gap-2">
                <Boton
                  variante="secundario"
                  className="min-h-11 px-3 text-xs"
                  onClick={() => anios.elegir(anio.id)}
                  aria-pressed={anio.id === elegido?.id}
                >
                  <DoorOpen className="size-3.5" aria-hidden="true" />
                  Ver aulas
                </Boton>
                {anio.estado === 'PREPARACION' ? (
                  <Boton
                    className="min-h-11 px-3 text-xs"
                    onClick={() => setDialogo({ tipo: 'activar', anio })}
                  >
                    <Play className="size-3.5" aria-hidden="true" />
                    Activar
                  </Boton>
                ) : null}
                {['ACTIVO', 'EN_CIERRE', 'REABIERTO'].includes(anio.estado) ? (
                  <Boton
                    variante="secundario"
                    className="min-h-11 px-3 text-xs"
                    onClick={() => setDialogo({ tipo: 'cerrar', anio })}
                  >
                    <Lock className="size-3.5" aria-hidden="true" />
                    Cerrar año
                  </Boton>
                ) : null}
                {anio.estado === 'CERRADO' && !anio.limpiado_en ? (
                  <Boton
                    variante="secundario"
                    className="min-h-11 px-3 text-xs"
                    onClick={() => setDialogo({ tipo: 'reabrir', anio })}
                  >
                    <LockOpen className="size-3.5" aria-hidden="true" />
                    Reabrir año
                  </Boton>
                ) : null}
                {anio.estado === 'CERRADO' ? (
                  // Exportación verificada y limpieza (RF-DAT-01, N-191): pantalla propia.
                  <Link
                    to={`/organizacion/anios/${anio.id}/limpieza`}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-borde bg-superficie px-3 text-xs font-medium text-texto hover:bg-fondo"
                  >
                    <Archive className="size-3.5" aria-hidden="true" />
                    Exportar y limpiar
                  </Link>
                ) : null}
                {anio.estado !== 'CERRADO' ? (
                  <Boton
                    variante="texto"
                    className="min-h-11 px-2 text-xs"
                    onClick={() => setDialogo({ tipo: 'fechas', anio })}
                  >
                    <Pencil className="size-3.5" aria-hidden="true" />
                    Corregir fechas
                  </Boton>
                ) : null}
              </div>
            </article>
          ))}
        </section>
      )}

      {elegido ? (
        <section
          aria-labelledby="titulo-aulas"
          className="flex flex-col gap-3 rounded-lg border border-borde bg-superficie p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="titulo-aulas" className="text-base font-semibold text-texto">
              Aulas del año {elegido.anio}
            </h2>
            {elegido.estado !== 'CERRADO' ? (
              <Boton
                variante="secundario"
                onClick={() => setDialogo({ tipo: 'nueva_aula', anio: elegido })}
              >
                Nueva aula
              </Boton>
            ) : null}
          </div>
          {aulas.error ? (
            <Aviso tipo="error">{aulas.error}</Aviso>
          ) : aulas.cargando && !aulas.datos ? (
            <Cargando texto="Cargando aulas…" />
          ) : (aulas.datos ?? []).length === 0 ? (
            <p className="text-sm text-texto-suave">Este año todavía no tiene aulas.</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {(aulas.datos ?? []).map((aula) => (
                <li
                  key={aula.id}
                  className="flex items-center justify-between gap-2 rounded-md border border-borde px-3 py-2"
                >
                  <div>
                    <p className="font-medium text-texto">{aula.nombre}</p>
                    <p className="text-xs text-texto-suave">{aula.grado_nombre}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Insignia tono={aula.estado === 'ACTIVA' ? 'exito' : 'neutro'}>
                      {aula.estado === 'ACTIVA' ? 'Activa' : 'Inhabilitada'}
                    </Insignia>
                    {elegido.estado !== 'CERRADO' ? (
                      <button
                        type="button"
                        className="rounded-md px-2 py-1 text-xs font-medium text-primario hover:bg-primario-suave"
                        onClick={() => setDialogo({ tipo: 'estado_aula', aula })}
                        aria-label={`${aula.estado === 'ACTIVA' ? 'Inhabilitar' : 'Reactivar'} ${aula.nombre}`}
                      >
                        {aula.estado === 'ACTIVA' ? 'Inhabilitar' : 'Reactivar'}
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      <DialogoNuevoAnio
        abierto={dialogo?.tipo === 'nuevo_anio'}
        alCerrar={() => setDialogo(null)}
        alCompletar={(anio) => completado(`Año ${anio.anio} creado en preparación.`)}
      />
      <DialogoMotivo
        abierto={dialogo?.tipo === 'activar'}
        titulo={dialogo?.tipo === 'activar' ? `Activar el año ${dialogo.anio.anio}` : ''}
        descripcion="Desde ese momento se registra la asistencia en este año. Si hay otro año activo, pasará a «en cierre»."
        textoBoton="Activar año"
        requiereMotivo={false}
        ejecutar={(operationId) =>
          servicioOrganizacion.activarAnio(
            operationId,
            dialogo?.tipo === 'activar' ? dialogo.anio.id : '',
          )
        }
        alCerrar={() => setDialogo(null)}
        alCompletar={(anio) => completado(`Año ${anio.anio} activado.`)}
      />
      {dialogo?.tipo === 'cerrar' ? (
        <DialogoCerrarAnio
          anio={dialogo.anio}
          alCerrar={() => setDialogo(null)}
          alCompletar={(anio) => completado(`Año ${anio.anio} cerrado.`)}
        />
      ) : null}
      {dialogo?.tipo === 'reabrir' ? (
        <DialogoMotivo
          abierto
          titulo={`Reabrir el año ${dialogo.anio.anio}`}
          descripcion="El año queda «reabierto», pero sus meses siguen cerrados: después reabre en «Cerrar el mes» solo el mes que haya que corregir, y vuelve a cerrar el año cuando termines."
          textoBoton="Reabrir año"
          peligro
          ejecutar={(operationId, motivo) =>
            servicioOrganizacion.reabrirAnio(operationId, dialogo.anio.id, motivo)
          }
          alCerrar={() => setDialogo(null)}
          alCompletar={(anio) => completado(`Año ${anio.anio} reabierto.`)}
        />
      ) : null}
      <DialogoFechas
        anio={dialogo?.tipo === 'fechas' ? dialogo.anio : null}
        alCerrar={() => setDialogo(null)}
        alCompletar={(anio) => completado(`Fechas del año ${anio.anio} corregidas.`)}
      />
      <DialogoNuevaAula
        anio={dialogo?.tipo === 'nueva_aula' ? dialogo.anio : null}
        alCerrar={() => setDialogo(null)}
        alCompletar={(aula) => completado(`Aula ${aula.nombre} creada.`)}
      />
      <DialogoMotivo
        abierto={dialogo?.tipo === 'estado_aula'}
        titulo={
          dialogo?.tipo === 'estado_aula'
            ? `${dialogo.aula.estado === 'ACTIVA' ? 'Inhabilitar' : 'Reactivar'} el aula ${dialogo.aula.nombre}`
            : ''
        }
        descripcion={
          dialogo?.tipo === 'estado_aula' && dialogo.aula.estado === 'ACTIVA'
            ? 'Antes hay que terminar sus asignaciones vigentes. El aula no se borra: conserva su historial.'
            : undefined
        }
        textoBoton={
          dialogo?.tipo === 'estado_aula' && dialogo.aula.estado === 'ACTIVA'
            ? 'Inhabilitar aula'
            : 'Reactivar aula'
        }
        peligro={dialogo?.tipo === 'estado_aula' && dialogo.aula.estado === 'ACTIVA'}
        ejecutar={(operationId, motivo) =>
          servicioOrganizacion.cambiarEstadoAula(
            operationId,
            dialogo?.tipo === 'estado_aula' ? dialogo.aula.id : '',
            {
              estado:
                dialogo?.tipo === 'estado_aula' && dialogo.aula.estado === 'ACTIVA'
                  ? 'INHABILITADA'
                  : 'ACTIVA',
              motivo,
            },
          )
        }
        alCerrar={() => setDialogo(null)}
        alCompletar={(aula) =>
          completado(
            `Aula ${aula.nombre} ${aula.estado === 'ACTIVA' ? 'reactivada' : 'inhabilitada'}.`,
          )
        }
      />
    </div>
  )
}

function DialogoNuevoAnio({
  abierto,
  alCerrar,
  alCompletar,
}: {
  abierto: boolean
  alCerrar: () => void
  alCompletar: (anio: Anio) => void
}) {
  const [anio, setAnio] = useState(() => String(new Date().getFullYear()))
  const [inicio, setInicio] = useState('')
  const [fin, setFin] = useState('')
  return (
    <DialogoMotivo
      abierto={abierto}
      titulo="Nuevo año escolar"
      descripcion="Las fechas son las del periodo lectivo oficial (por ejemplo, las de la nómina SIAGIE)."
      textoBoton="Crear año"
      requiereMotivo={false}
      validar={() =>
        !/^\d{4}$/.test(anio) || !inicio || !fin
          ? 'Indica el año y las fechas de inicio y fin.'
          : inicio >= fin
            ? 'La fecha de inicio debe ser anterior a la de fin.'
            : null
      }
      ejecutar={(operationId) =>
        servicioOrganizacion.crearAnio(operationId, { anio: Number(anio), inicio, fin })
      }
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Campo
          etiqueta="Año"
          type="number"
          min={2020}
          max={2100}
          value={anio}
          onChange={(e) => setAnio(e.target.value)}
        />
        <Campo
          etiqueta="Inicio"
          type="date"
          value={inicio}
          onChange={(e) => setInicio(e.target.value)}
        />
        <Campo etiqueta="Fin" type="date" value={fin} onChange={(e) => setFin(e.target.value)} />
      </div>
    </DialogoMotivo>
  )
}

function DialogoFechas({
  anio,
  alCerrar,
  alCompletar,
}: {
  anio: Anio | null
  alCerrar: () => void
  alCompletar: (anio: Anio) => void
}) {
  return anio ? (
    <FormularioFechas key={anio.id} anio={anio} alCerrar={alCerrar} alCompletar={alCompletar} />
  ) : null
}

function FormularioFechas({
  anio,
  alCerrar,
  alCompletar,
}: {
  anio: Anio
  alCerrar: () => void
  alCompletar: (anio: Anio) => void
}) {
  const [inicio, setInicio] = useState(anio.inicio)
  const [fin, setFin] = useState(anio.fin)
  return (
    <DialogoMotivo
      abierto
      titulo={`Corregir fechas del año ${anio.anio}`}
      descripcion="Cambiar las fechas no cambia lo ya registrado."
      textoBoton="Guardar fechas"
      validar={() =>
        !inicio || !fin
          ? 'Indica ambas fechas.'
          : inicio >= fin
            ? 'La fecha de inicio debe ser anterior a la de fin.'
            : null
      }
      ejecutar={(operationId, motivo) =>
        servicioOrganizacion.corregirFechasAnio(operationId, anio.id, { inicio, fin, motivo })
      }
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo
          etiqueta="Inicio"
          type="date"
          value={inicio}
          onChange={(e) => setInicio(e.target.value)}
        />
        <Campo etiqueta="Fin" type="date" value={fin} onChange={(e) => setFin(e.target.value)} />
      </div>
    </DialogoMotivo>
  )
}

function DialogoNuevaAula({
  anio,
  alCerrar,
  alCompletar,
}: {
  anio: Anio | null
  alCerrar: () => void
  alCompletar: (aula: Aula) => void
}) {
  const [grado, setGrado] = useState('1')
  const [seccion, setSeccion] = useState('')
  return (
    <DialogoMotivo
      abierto={anio !== null}
      titulo={anio ? `Nueva aula del año ${anio.anio}` : ''}
      textoBoton="Crear aula"
      requiereMotivo={false}
      validar={() =>
        !/^[A-Za-z0-9]{1,3}$/.test(seccion.trim())
          ? 'La sección debe tener de 1 a 3 letras o dígitos (por ejemplo, A).'
          : null
      }
      ejecutar={(operationId) =>
        servicioOrganizacion.crearAula(operationId, {
          anio_id: anio?.id ?? '',
          grado: Number(grado),
          seccion: seccion.trim().toUpperCase(),
        })
      }
      alCerrar={() => {
        setSeccion('')
        alCerrar()
      }}
      alCompletar={alCompletar}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Selector etiqueta="Grado" value={grado} onChange={(e) => setGrado(e.target.value)}>
          {[1, 2, 3, 4, 5].map((g) => (
            <option key={g} value={g}>
              {g}.º
            </option>
          ))}
        </Selector>
        <Campo
          etiqueta="Sección"
          value={seccion}
          onChange={(e) => setSeccion(e.target.value)}
          maxLength={3}
          placeholder="A"
        />
      </div>
    </DialogoMotivo>
  )
}

/** RF-ANO-01: muestra lo que falta antes de pedir la confirmación (el servidor lo vuelve a exigir). */
function DialogoCerrarAnio({
  anio,
  alCerrar,
  alCompletar,
}: {
  anio: Anio
  alCerrar: () => void
  alCompletar: (anio: Anio) => void
}) {
  const abiertos = useConsulta(`meses-abiertos:${anio.id}`, (senal) =>
    servicioOrganizacion.mesesAbiertos(anio.id, senal),
  )
  const faltan = abiertos.datos ?? []
  return (
    <DialogoMotivo
      abierto
      titulo={`Cerrar el año ${anio.anio}`}
      descripcion="Un año cerrado ya no admite ningún cambio. Solo se puede cerrar cuando todos sus meses están cerrados."
      textoBoton="Cerrar año"
      peligro
      requiereMotivo={false}
      validar={() =>
        abiertos.cargando
          ? 'Revisando los meses…'
          : faltan.length > 0
            ? 'Primero cierra los meses pendientes en «Cerrar el mes».'
            : null
      }
      ejecutar={(operationId) => servicioOrganizacion.cerrarAnio(operationId, anio.id)}
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    >
      {abiertos.cargando && !abiertos.datos ? (
        <p className="text-sm text-texto-suave">Revisando los meses…</p>
      ) : faltan.length > 0 ? (
        <div className="rounded-md bg-aviso-suave px-3 py-2 text-sm text-aviso" role="status">
          <p className="font-medium">Faltan meses por cerrar:</p>
          <ul className="mt-1 list-disc pl-5">
            {faltan.map((m) => (
              <li key={m.mes}>
                {nombreMes(m.mes)}: {m.aulas.join(', ')}
              </li>
            ))}
          </ul>
        </div>
      ) : abiertos.datos ? (
        <p className="text-sm text-exito">Todos los meses están cerrados.</p>
      ) : null}
    </DialogoMotivo>
  )
}
