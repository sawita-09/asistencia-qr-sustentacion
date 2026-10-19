import { useCuenta } from '../../auth/contexto'
import { ETIQUETA_ROL } from '../../types/acceso'

/** Inicio: solo información real que el sistema conoce hoy (la cuenta y su sesión). */
export function InicioPage() {
  const cuenta = useCuenta()

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold text-texto">Hola, {cuenta.nombres}</h1>
        <p className="mt-1 text-sm text-texto-suave">
          Sistema de asistencia de la I. E. N.º 88021 «Alfonso Ugarte».
        </p>
      </div>

      <section
        className="rounded-lg border border-borde bg-superficie p-5"
        aria-labelledby="titulo-cuenta"
      >
        <h2 id="titulo-cuenta" className="text-base font-semibold text-texto">
          Tu cuenta
        </h2>
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-texto-suave">Nombre</dt>
            <dd className="text-texto">
              {cuenta.nombres} {cuenta.apellidos}
            </dd>
          </div>
          <div>
            <dt className="text-texto-suave">Correo</dt>
            <dd className="text-texto break-all">{cuenta.correo ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-texto-suave">Roles</dt>
            <dd className="flex flex-wrap gap-1">
              {cuenta.roles.map((rol) => (
                <span
                  key={rol}
                  className="rounded bg-primario-suave px-2 py-0.5 text-xs font-medium text-primario"
                >
                  {ETIQUETA_ROL[rol]}
                </span>
              ))}
            </dd>
          </div>
        </dl>
        <p className="mt-4 text-xs text-texto-suave">
          Por seguridad, la sesión se cierra tras una hora sin actividad. En equipos compartidos,
          usa «Cerrar sesión / cambiar operador» al terminar.
        </p>
      </section>
    </div>
  )
}
