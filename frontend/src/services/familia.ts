import type {
  AvisoPrivacidad,
  DatosEstudiante,
  DatosRegistro,
  PerfilApoderado,
  ResumenFamilia,
} from '../types/familia'
import { solicitar } from './api'

/** Contratos: backend/app/modules/family/router.py (F11a). */
export const servicioFamilia = {
  avisoPrivacidad: (senal?: AbortSignal) =>
    solicitar<AvisoPrivacidad>('GET', '/familia/aviso-privacidad', { senal }),
  /** Público: no lleva sesión. */
  registrar: (operationId: string, datos: DatosRegistro) =>
    solicitar<{ estado: 'REGISTRADA'; correo: string | null }>('POST', '/familia/registro', {
      cuerpo: { operation_id: operationId, ...datos },
    }),
  resumen: (senal?: AbortSignal) => solicitar<ResumenFamilia>('GET', '/familia/resumen', { senal }),
  /** El perfil solo la primera vez, para quien todavía no es apoderado (N-117). */
  solicitarVinculo: (operationId: string, datos: DatosEstudiante & Partial<PerfilApoderado>) =>
    solicitar<{ estado: 'SOLICITADA'; solicitud_id: string }>('POST', '/familia/vinculos', {
      cuerpo: { operation_id: operationId, ...datos },
    }),
  /** El apoderado retira su solicitud o su vínculo (N-122). */
  retirar: (operationId: string, id: string) =>
    solicitar<{ id: string; estado: 'RETIRADO' }>(
      'POST',
      `/familia/vinculos/${encodeURIComponent(id)}/retirar`,
      { cuerpo: { operation_id: operationId } },
    ),
}
