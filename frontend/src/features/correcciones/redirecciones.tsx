import type { ReactNode } from 'react'
import { Navigate, useLocation, useSearchParams } from 'react-router'

/**
 * Justificaciones y Suspensiones abren su lista (W15). Las pantallas viejas con solo un buscador
 * ya no existen: un enlace con `?estudiante=<id>` lleva a la ficha, donde se registra y se anula.
 */
export function ListaOFicha({ children }: { children: ReactNode }) {
  const [parametros] = useSearchParams()
  const id = parametros.get('estudiante')
  return id ? <Navigate to={`/estudiantes/${id}`} replace /> : children
}

/** Dirección antigua que sigue funcionando (enlaces guardados): conserva la consulta. */
export function Redirigir({ a }: { a: string }) {
  const { search } = useLocation()
  return <Navigate to={{ pathname: a, search }} replace />
}
