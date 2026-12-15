import type {
  PerfilAsistente,
  PreguntasAsistente,
  Recomendadas,
  RespuestaAsistente,
} from '../types/asistente'
import { descargar, solicitar } from './api'

/** Contratos: backend/app/modules/assistant/router.py (F17). */
export const servicioAsistente = {
  /**
   * `anterior`: lo que se entendió de la pregunta previa (intención y parámetros; nunca la frase
   * ni el estudiante), para entender «¿y en noviembre?».
   */
  preguntar: (
    frase: string,
    estudianteId?: string | null,
    anterior?: Record<string, unknown> | null,
    senal?: AbortSignal,
  ) =>
    solicitar<RespuestaAsistente>('POST', '/asistente/preguntar', {
      cuerpo: { frase, estudiante_id: estudianteId ?? null, anterior: anterior ?? null },
      senal,
    }),
  frecuentes: (senal?: AbortSignal) =>
    solicitar<string[]>('GET', '/asistente/frecuentes', { senal }),
  valorar: (usoId: string, util: boolean) =>
    solicitar<void>('POST', `/asistente/usos/${encodeURIComponent(usoId)}/valoracion`, {
      cuerpo: { util },
    }),
  /** RF-ASE-16: las más comunes de un perfil (solo el administrador puede pedir otro). */
  recomendadas: (perfil?: PerfilAsistente, senal?: AbortSignal) =>
    solicitar<Recomendadas>('GET', '/asistente/recomendadas', {
      consulta: { perfil: perfil ?? null },
      senal,
    }),
  /** RF-ASE-14: apartado «Asistente IA» (solo el administrador; lo decide la base). */
  preguntas: (
    filtros: { perfil?: PerfilAsistente | null; sin_revisar?: boolean },
    senal?: AbortSignal,
  ) =>
    solicitar<PreguntasAsistente>('GET', '/asistente/admin/preguntas', {
      consulta: { perfil: filtros.perfil ?? null, sin_revisar: filtros.sin_revisar ?? false },
      senal,
    }),
  corregir: (usoId: string, intencion: string) =>
    solicitar<{ id: string; intencion_correcta: string; ensena?: boolean }>(
      'POST',
      `/asistente/admin/preguntas/${encodeURIComponent(usoId)}/correccion`,
      { cuerpo: { intencion } },
    ),
  /** Frases corregidas para reentrenar en la PC. El archivo no va al repositorio (ADR-21). */
  frasesCorregidas: async () => {
    const { blob, nombre } = await descargar('GET', '/asistente/admin/entrenamiento')
    return { blob, nombre: nombre ?? 'frases_corregidas_asistente.json' }
  },
}
