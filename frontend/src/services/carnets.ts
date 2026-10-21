import type { ArchivoDescargado, Credencial, ListadoCarnets } from '../types/carnets'
import type { EstudianteResumen } from '../types/estudiantes'
import { descargar, solicitar } from './api'

export type DatosEmision = { estudiantes: string[]; reposicion: boolean; motivo?: string }

export type CredencialResuelta = {
  credencial_id: string
  emitida_en: string
  estudiante: Pick<EstudianteResumen, 'id' | 'codigo' | 'apellidos' | 'nombres' | 'aula'>
}

/** Contratos: backend/app/modules/credentials/router.py. */
export const servicioCarnets = {
  listar: (aulaId: string, senal?: AbortSignal) =>
    solicitar<ListadoCarnets>('GET', `/aulas/${aulaId}/credenciales`, { senal }),
  historial: (estudianteId: string, senal?: AbortSignal) =>
    solicitar<Credencial[]>('GET', `/estudiantes/${estudianteId}/credenciales`, { senal }),
  /** Emite o repone y devuelve el PDF. El servidor no lo guarda: hay que descargarlo. */
  emitir: async (operationId: string, datos: DatosEmision): Promise<ArchivoDescargado> => {
    const { blob, nombre, cabeceras } = await descargar('POST', '/credenciales', {
      cuerpo: { operation_id: operationId, ...datos },
    })
    return {
      blob,
      nombre: nombre ?? 'carnets.pdf',
      carnets: Number(cabeceras.get('X-Carnets') ?? datos.estudiantes.length),
    }
  },
  resolver: (token: string) =>
    solicitar<CredencialResuelta>('POST', '/credenciales/resolver', { cuerpo: { token } }),
}
