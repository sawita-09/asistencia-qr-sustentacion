import { Pencil, Search, ShieldCheck, UserCheck, UserPlus, UserX } from 'lucide-react'
import { useEffect, useState } from 'react'

import { useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioPersonal } from '../../services/personal'
import { ETIQUETA_ROL, type EstadoCuenta, type Personal } from '../../types/acceso'
import { DialogoDatos } from './DialogoDatos'
import { DialogoEstado } from './DialogoEstado'
import { DialogoInvitar } from './DialogoInvitar'
import { DialogoRoles } from './DialogoRoles'

const POR_PAGINA = 20

const FORMATO_FECHA = new Intl.DateTimeFormat('es-PE', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/Lima',
})

function fecha(valor: string | null): string {
  return valor ? FORMATO_FECHA.format(new Date(valor)) : 'Nunca'
}

type Accion = { tipo: 'roles' | 'datos' | 'estado'; persona: Personal } | null

/** Administración del personal (RF-ACC-01, RF-ACC-02). Solo para ADMIN: el servidor lo exige. */
export function PersonalPage() {
  const cuenta = useCuenta()
  const [texto, setTexto] = useState('')
  const [buscar, setBuscar] = useState('')
  const [estado, setEstado] = useState<EstadoCuenta | ''>('')
  const [pagina, setPagina] = useState(0)
  const [invitando, setInvitando] = useState(false)
  const [accion, setAccion] = useState<Accion>(null)
  const [exito, setExito] = useState<string | null>(null)

  // La búsqueda se aplica cuando se deja de escribir.
  useEffect(() => {
    const espera = window.setTimeout(() => {
      setBuscar(texto.trim())
      setPagina(0)
    }, 350)
    return () => window.clearTimeout(espera)
  }, [texto])

  const filtros = {
    buscar: buscar || undefined,
    estado: estado || undefined,
    limite: POR_PAGINA,
    desplazamiento: pagina * POR_PAGINA,
  }
  const consulta = useConsulta(JSON.stringify(filtros), (senal) =>
    servicioPersonal.listar(filtros, senal),
  )
  const datos = consulta.datos

  function completado(mensaje: string) {
    setExito(mensaje)
    consulta.recargar()
  }

  const desde = datos && datos.total > 0 ? datos.desplazamiento + 1 : 0
  const hasta = datos ? datos.desplazamiento + datos.filas.length : 0

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-texto">Personal</h1>
          <p className="mt-1 text-sm text-texto-suave">
            Cuentas del personal que usa el sistema. Cada cambio queda en la auditoría.
          </p>
        </div>
        <Boton onClick={() => setInvitando(true)}>
          <UserPlus className="size-4" aria-hidden="true" />
          Invitar personal
        </Boton>
      </div>

      {exito ? <Aviso tipo="exito">{exito}</Aviso> : null}

      <div className="flex flex-col gap-3 rounded-lg border border-borde bg-superficie p-4 sm:flex-row sm:items-end">
        <Campo
          etiqueta="Buscar"
          type="search"
          icono={Search}
          placeholder="Nombre, apellido o correo"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          className="flex-1"
          maxLength={100}
        />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="filtro-estado" className="text-sm font-medium text-texto">
            Estado
          </label>
          <select
            id="filtro-estado"
            value={estado}
            onChange={(e) => {
              setEstado(e.target.value as EstadoCuenta | '')
              setPagina(0)
            }}
            className="min-h-11 rounded-lg border border-borde bg-campo px-3 text-sm"
          >
            <option value="">Todas</option>
            <option value="ACTIVA">Activas</option>
            <option value="INACTIVA">Inactivas</option>
          </select>
        </div>
      </div>

      {consulta.error ? (
        <div className="flex flex-col items-start gap-3">
          <Aviso tipo="error">{consulta.error}</Aviso>
          <Boton variante="secundario" onClick={consulta.recargar}>
            Reintentar
          </Boton>
        </div>
      ) : consulta.cargando && !datos ? (
        <Cargando texto="Cargando personal…" />
      ) : datos && datos.filas.length === 0 ? (
        <p className="rounded-lg border border-dashed border-borde bg-superficie p-8 text-center text-sm text-texto-suave">
          {buscar || estado
            ? 'Ninguna cuenta coincide con los filtros.'
            : 'Todavía no hay personal registrado.'}
        </p>
      ) : datos ? (
        <section aria-label="Lista del personal" aria-busy={consulta.cargando}>
          <ul className="flex flex-col gap-3 md:hidden">
            {datos.filas.map((persona) => (
              <li key={persona.id} className="rounded-lg border border-borde bg-superficie p-4">
                <FichaPersona persona={persona} esPropia={persona.id === cuenta.id} />
                <Acciones
                  persona={persona}
                  esPropia={persona.id === cuenta.id}
                  alElegir={setAccion}
                />
              </li>
            ))}
          </ul>

          <table className="hidden w-full overflow-hidden rounded-lg border border-borde bg-superficie text-sm md:table">
            <thead className="bg-fondo text-left text-xs text-texto-suave uppercase">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">
                  Persona
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Roles
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Estado
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Último ingreso
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {datos.filas.map((persona) => {
                const esPropia = persona.id === cuenta.id
                return (
                  <tr key={persona.id}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-texto">
                        {persona.apellidos}, {persona.nombres}{' '}
                        {esPropia ? <span className="text-texto-suave">(tú)</span> : null}
                      </p>
                      <p className="text-xs break-all text-texto-suave">{persona.correo}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Roles persona={persona} />
                    </td>
                    <td className="px-4 py-3">
                      <EstadoPersona persona={persona} />
                    </td>
                    <td className="px-4 py-3 text-texto-suave">{fecha(persona.ultimo_ingreso)}</td>
                    <td className="px-4 py-3">
                      <Acciones persona={persona} esPropia={esPropia} alElegir={setAccion} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>

          <nav
            aria-label="Paginación"
            className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm"
          >
            <p className="text-texto-suave">
              Mostrando {desde}–{hasta} de {datos.total}
            </p>
            <div className="flex gap-2">
              <Boton
                variante="secundario"
                disabled={pagina === 0}
                onClick={() => setPagina((p) => p - 1)}
              >
                Anterior
              </Boton>
              <Boton
                variante="secundario"
                disabled={hasta >= datos.total}
                onClick={() => setPagina((p) => p + 1)}
              >
                Siguiente
              </Boton>
            </div>
          </nav>
        </section>
      ) : null}

      <DialogoInvitar
        abierto={invitando}
        alCerrar={() => setInvitando(false)}
        alInvitar={(persona) =>
          completado(`Invitación enviada a ${persona.correo ?? 'la persona'}.`)
        }
      />
      <DialogoRoles
        persona={accion?.tipo === 'roles' ? accion.persona : null}
        esCuentaPropia={accion?.persona.id === cuenta.id}
        alCerrar={() => setAccion(null)}
        alCambiar={(persona) => completado(`Roles de ${persona.nombres} actualizados.`)}
      />
      <DialogoDatos
        persona={accion?.tipo === 'datos' ? accion.persona : null}
        alCerrar={() => setAccion(null)}
        alCambiar={(persona) => completado(`Datos de ${persona.nombres} actualizados.`)}
      />
      <DialogoEstado
        persona={accion?.tipo === 'estado' ? accion.persona : null}
        alCerrar={() => setAccion(null)}
        alCambiar={(persona) =>
          completado(
            persona.estado === 'ACTIVA'
              ? `Cuenta de ${persona.nombres} activada.`
              : `Cuenta de ${persona.nombres} desactivada.`,
          )
        }
      />
    </div>
  )
}

function Roles({ persona }: { persona: Personal }) {
  return (
    <div className="flex flex-wrap gap-1">
      {persona.roles.map((rol) => (
        <Insignia key={rol} tono="primario">
          {ETIQUETA_ROL[rol]}
        </Insignia>
      ))}
    </div>
  )
}

function EstadoPersona({ persona }: { persona: Personal }) {
  return (
    <div className="flex flex-wrap gap-1">
      {persona.estado === 'ACTIVA' ? (
        <Insignia tono="exito">Activa</Insignia>
      ) : (
        <Insignia tono="peligro">Inactiva</Insignia>
      )}
      {persona.activacion_pendiente ? <Insignia tono="aviso">Invitación pendiente</Insignia> : null}
    </div>
  )
}

function FichaPersona({ persona, esPropia }: { persona: Personal; esPropia: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <div>
        <p className="font-medium text-texto">
          {persona.apellidos}, {persona.nombres}{' '}
          {esPropia ? <span className="text-texto-suave">(tú)</span> : null}
        </p>
        <p className="text-xs break-all text-texto-suave">{persona.correo}</p>
      </div>
      <Roles persona={persona} />
      <EstadoPersona persona={persona} />
      <p className="text-xs text-texto-suave">Último ingreso: {fecha(persona.ultimo_ingreso)}</p>
    </div>
  )
}

function Acciones({
  persona,
  esPropia,
  alElegir,
}: {
  persona: Personal
  esPropia: boolean
  alElegir: (accion: Accion) => void
}) {
  const nombre = `${persona.nombres} ${persona.apellidos}`
  const clase =
    'inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-primario hover:bg-primario-suave disabled:cursor-not-allowed disabled:opacity-50'
  return (
    <div className="mt-3 flex flex-wrap gap-1 md:mt-0 md:justify-end">
      <button
        type="button"
        className={clase}
        onClick={() => alElegir({ tipo: 'roles', persona })}
        aria-label={`Roles de ${nombre}`}
      >
        <ShieldCheck className="size-3.5" aria-hidden="true" />
        Roles
      </button>
      <button
        type="button"
        className={clase}
        onClick={() => alElegir({ tipo: 'datos', persona })}
        aria-label={`Corregir datos de ${nombre}`}
      >
        <Pencil className="size-3.5" aria-hidden="true" />
        Datos
      </button>
      {persona.estado === 'ACTIVA' ? (
        <button
          type="button"
          className={`${clase} text-peligro hover:bg-peligro-suave`}
          onClick={() => alElegir({ tipo: 'estado', persona })}
          disabled={esPropia}
          title={esPropia ? 'No puedes desactivar tu propia cuenta.' : undefined}
          aria-label={`Desactivar a ${nombre}`}
        >
          <UserX className="size-3.5" aria-hidden="true" />
          Desactivar
        </button>
      ) : (
        <button
          type="button"
          className={clase}
          onClick={() => alElegir({ tipo: 'estado', persona })}
          aria-label={`Activar a ${nombre}`}
        >
          <UserCheck className="size-3.5" aria-hidden="true" />
          Activar
        </button>
      )}
    </div>
  )
}
