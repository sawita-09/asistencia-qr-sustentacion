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

/** Pantalla de inicio según el tipo de cuenta (ADR-14): la familia tiene la suya. */
export const INICIO_FAMILIA = '/familia'

/**
 * Rutas que requieren sesión. Opcionalmente, restringe por rol o por tipo de cuenta
 * (solo interfaz: la autorización real la hace cada RPC).
 */
export function RutaProtegida({
  roles = null,
  tipo = null,
}: {
  roles?: readonly RolPersonal[] | null
  tipo?: 'PERSONAL' | 'FAMILIA' | null
}) {
  const { sesion, reintentar } = useSesion()
  const ubicacion = useLocation()

  if (sesion.estado === 'cargando') {
    return <Cargando texto="Verificando la sesión…" />
  }
  if (sesion.estado === 'error') {
    return <ErrorDeSesion mensaje={sesion.mensaje} reintentar={reintentar} />
  }
  if (sesion.estado === 'anonimo') {
    return (
      <Navigate to="/ingresar" replace state={{ desde: ubicacion.pathname + ubicacion.search }} />
    )
  }
  if (tipo && sesion.cuenta.tipo !== tipo) {
    // Un aviso al celular abre /familia/…; el personal que es apoderado lo ve en /mi-familia/….
    if (
      sesion.cuenta.tipo === 'PERSONAL' &&
      ubicacion.pathname.startsWith('/familia/estudiantes/')
    ) {
      const destino = ubicacion.pathname.replace(/^\/familia/, '/mi-familia') + ubicacion.search
      return <Navigate to={destino} replace />
    }
    return <Navigate to={sesion.cuenta.tipo === 'FAMILIA' ? INICIO_FAMILIA : '/'} replace />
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
