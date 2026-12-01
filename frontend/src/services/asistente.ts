import type { RespuestaAsistente } from '../types/asistente'
import { solicitar } from './api'

/** Contratos: backend/app/modules/assistant/router.py (F17). */
export const servicioAsistente = {
  preguntar: (frase: string, estudianteId?: string | null, senal?: AbortSignal) =>
    solicitar<RespuestaAsistente>('POST', '/asistente/preguntar', {
      cuerpo: { frase, estudiante_id: estudianteId ?? null },
      senal,
    }),
  frecuentes: (senal?: AbortSignal) =>
    solicitar<string[]>('GET', '/asistente/frecuentes', { senal }),
  valorar: (usoId: string, util: boolean) =>
    solicitar<void>('POST', `/asistente/usos/${encodeURIComponent(usoId)}/valoracion`, {
      cuerpo: { util },
    }),
}
