import type { Factor, ModeloRiesgo, NivelRiesgo } from '../../types/riesgo'
import { ETIQUETA_CARACTERISTICA } from '../../types/riesgo'
import { porcentajeLegible } from '../reportes/formato'

export const TONO_RIESGO: Record<NivelRiesgo, 'peligro' | 'aviso' | 'exito'> = {
  ALTO: 'peligro',
  MEDIO: 'aviso',
  BAJO: 'exito',
}

/** «47 %» (sin decimales: una probabilidad estimada no merece más precisión). */
export function probabilidadLegible(p: number): string {
  return `${Math.round(p * 100)} %`
}

/** «6 faltas sin justificar en sus últimos 40 días (sube el riesgo)». */
export function factorLegible(f: Factor): string {
  const etiqueta = ETIQUETA_CARACTERISTICA[f.nombre] ?? f.nombre
  const valor =
    f.nombre === 'tasa_aula'
      ? porcentajeLegible(f.valor * 100)
      : f.nombre === 'tendencia'
        ? `${f.valor > 0 ? '+' : ''}${f.valor}`
        : String(f.valor)
  return `${valor} · ${etiqueta} (${f.efecto === 'SUBE' ? 'sube' : 'baja'} el riesgo)`
}

/** El aviso permanente (D9): el modelo se entrenó con datos simulados. */
export function avisoModelo(modelo: ModeloRiesgo | null): string {
  if (!modelo) return 'No hay un modelo de predicción activo.'
  const origen =
    modelo.origen_datos === 'SIMULADOS'
      ? 'Modelo entrenado con datos simulados: sirve para mostrar el método; con datos reales se puede mejorar.'
      : 'Modelo entrenado con datos reales.'
  return `${origen} Versión ${modelo.version}.`
}

export function resumenMetricas(modelo: ModeloRiesgo): string | null {
  const m = modelo.metricas
  if (m.auc === undefined || !m.umbral_alto || !m.regla_simple) return null
  return (
    `En la evaluación (separada en el tiempo), AUC ${m.auc.toFixed(2)} frente a ${m.regla_simple.auc.toFixed(2)} de la regla simple ` +
    `«faltó 2 o más en las últimas 4 semanas». Marcado como riesgo alto, acierta ${porcentajeLegible(m.umbral_alto.precision * 100)} ` +
    `de las veces y encuentra ${porcentajeLegible(m.umbral_alto.exhaustividad * 100)} de los casos; la regla simple, ` +
    `${porcentajeLegible(m.regla_simple.precision * 100)} y ${porcentajeLegible(m.regla_simple.exhaustividad * 100)}.`
  )
}
