import { Link, useParams } from 'react-router'

import { PantallaAcceso } from '../features/acceso/PantallaAcceso'
import { IndiceAyuda, LecturaCapitulo } from './AyudaPage'
import { capitulosVisibles } from './indice'

const BASE = '/ayuda/familias'

/** Ayuda pública para las familias, sin sesión (RF-AYU-02): solo capítulos públicos. */
export function AyudaFamiliasPage() {
  const { id } = useParams()
  const publicos = capitulosVisibles(null)

  return (
    <PantallaAcceso titulo="Guía para las familias" amplia>
      {id !== undefined ? (
        <LecturaCapitulo
          capitulo={publicos.find((c) => c.id === id)}
          base={BASE}
          textoVolver="Volver a la guía"
        />
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-texto-suave">
            Cómo crear tu cuenta, agregar a tus hijos y recibir avisos en el celular.
          </p>
          <IndiceAyuda capitulos={publicos} base={BASE} />
          <p className="text-sm">
            <Link to={`${BASE}/manual`} className="font-medium text-primario hover:underline">
              Manual completo para imprimir o guardar como PDF
            </Link>
          </p>
        </div>
      )}
      <p className="mt-6 border-t border-borde pt-4 text-center text-sm text-texto-suave">
        ¿Ya tienes cuenta?{' '}
        <Link to="/ingresar" className="font-medium text-primario hover:underline">
          Ingresar
        </Link>
      </p>
    </PantallaAcceso>
  )
}
