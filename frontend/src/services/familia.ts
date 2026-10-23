import type {
  AvisoPrivacidad,
  DatosEstudiante,
  DatosRegistro,
  DiaFamilia,
  HijoFamilia,
  MesFamilia,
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
  /** Hijos con vínculo aprobado y su estado de hoy (N-141). */
  estudiantes: (senal?: AbortSignal) =>
    solicitar<HijoFamilia[]>('GET', '/familia/estudiantes', { senal }),
  /** Un mes del año escolar actual (N-138 a N-140). */
  mes: (estudianteId: string, mes: string, senal?: AbortSignal) =>
    solicitar<MesFamilia>('GET', `/familia/estudiantes/${encodeURIComponent(estudianteId)}/mes`, {
      consulta: { mes },
      senal,
    }),
  dia: (estudianteId: string, fecha: string, senal?: AbortSignal) =>
    solicitar<DiaFamilia>('GET', `/familia/estudiantes/${encodeURIComponent(estudianteId)}/dia`, {
      consulta: { fecha },
      senal,
    }),
  /** El apoderado retira su solicitud o su vínculo (N-122). */
  retirar: (operationId: string, id: string) =>
    solicitar<{ id: string; estado: 'RETIRADO' }>(
      'POST',
      `/familia/vinculos/${encodeURIComponent(id)}/retirar`,
      { cuerpo: { operation_id: operationId } },
    ),
}
