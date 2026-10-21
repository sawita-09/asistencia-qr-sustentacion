import { Navigate, Outlet, useLocation } from 'react-router'

import { Aviso } from '../components/Aviso'
import { Boton } from '../components/Boton'
import { Cargando } from '../components/Cargando'
import type { RolPersonal } from '../types/acceso'
import { tieneAlgunRol, useSesion } from './contexto'

function ErrorDeSesion({ mensaje, reintentar }: { mensaje: string; reintentar: () => void }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-6">
      <Aviso tipo="error">{mensaje}</Aviso>
      <Boton onClick={reintentar}>Reintentar</Boton>
    </main>
  )
}

/** Rutas que requieren sesión. Opcionalmente, restringe por rol (solo interfaz). */
export function RutaProtegida({ roles = null }: { roles?: readonly RolPersonal[] | null }) {
  const { sesion, reintentar } = useSesion()
  const ubicacion = useLocation()

  if (sesion.estado === 'cargando') {
    return <Cargando texto="Verificando la sesión…" />
  }
  if (sesion.estado === 'error') {
    return <ErrorDeSesion mensaje={sesion.mensaje} reintentar={reintentar} />
  }
  if (sesion.estado === 'anonimo') {
    return <Navigate to="/ingresar" replace state={{ desde: ubicacion.pathname }} />
  }
  if (!tieneAlgunRol(sesion.cuenta.roles, roles)) {
    return <Navigate to="/" replace />
  }
  return <Outlet />
}

/** Rutas solo para quien no ha ingresado (por ejemplo, el formulario de ingreso). */
export function RutaSoloPublica() {
  const { sesion } = useSesion()
  if (sesion.estado === 'cargando') {
    return <Cargando />
  }
  if (sesion.estado === 'autenticado') {
    return <Navigate to="/" replace />
  }
  return <Outlet />
}
