/**
 * Un ciclo de despacho (§9.6, N-08): reclama entregas, envía cada aviso y registra el
 * resultado. Las reglas (elegibilidad, reintentos, vencimiento) viven en SQL; aquí solo
 * se envía y se informa. Nunca se registran destinos ni nombres.
 */
import type { Clasificado, Resultado } from './resultado.ts'
import { type Aviso, componer, type Notificacion } from './texto.ts'

export interface Destino {
  endpoint: string
  p256dh: string
  auth: string
}

export interface Entrega {
  entrega_id: string
  intento: number
  canal: string
  destino: Destino
  aviso: Aviso
}

export interface Dependencias {
  reclamar(limite: number): Promise<Entrega[]>
  registrar(entregaId: string, intento: number, resultado: Resultado, error: string | null): Promise<void>
  enviar(destino: Destino, notificacion: Notificacion): Promise<Clasificado>
  ahora(): number
}

export interface Opciones {
  /** Entregas por reclamo (la RPC admite de 1 a 100). */
  limite: number
  /** Reclamos por invocación, como máximo. */
  vueltas: number
  /** No se empieza otro reclamo después de este tiempo (el reclamo dura 2 minutos). */
  presupuestoMs: number
  /** Envíos en paralelo. */
  simultaneos: number
}

export const OPCIONES: Opciones = { limite: 50, vueltas: 5, presupuestoMs: 45_000, simultaneos: 10 }

export interface Resumen {
  reclamadas: number
  enviadas: number
  reintentos: number
  fallidas: number
  caducadas: number
  sin_registrar: number
}

export async function despachar(dep: Dependencias, opciones: Opciones = OPCIONES): Promise<Resumen> {
  const resumen: Resumen = { reclamadas: 0, enviadas: 0, reintentos: 0, fallidas: 0, caducadas: 0, sin_registrar: 0 }
  const fin = dep.ahora() + opciones.presupuestoMs
  for (let vuelta = 0; vuelta < opciones.vueltas && dep.ahora() < fin; vuelta++) {
    const lote = await dep.reclamar(opciones.limite)
    if (lote.length === 0) break
    resumen.reclamadas += lote.length
    for (let i = 0; i < lote.length; i += opciones.simultaneos) {
      await Promise.all(lote.slice(i, i + opciones.simultaneos).map((e) => procesar(dep, e, resumen)))
    }
    if (lote.length < opciones.limite) break
  }
  return resumen
}

async function procesar(dep: Dependencias, entrega: Entrega, resumen: Resumen): Promise<void> {
  const clasificado: Clasificado = entrega.canal === 'WEB_PUSH'
    ? await dep.enviar(entrega.destino, componer(entrega.aviso))
    : { resultado: 'ERROR_PERMANENTE', error: 'canal_no_soportado' }
  try {
    await dep.registrar(entrega.entrega_id, entrega.intento, clasificado.resultado, clasificado.error)
  } catch {
    // Otro despachador tomó la entrega tras vencer el reclamo, o la base no respondió:
    // la entrega se volverá a reclamar (al menos una vez).
    resumen.sin_registrar++
    return
  }
  switch (clasificado.resultado) {
    case 'ENVIADA':
      resumen.enviadas++
      break
    case 'ERROR_TEMPORAL':
      resumen.reintentos++
      break
    case 'SUSCRIPCION_CADUCADA':
      resumen.caducadas++
      break
    default:
      resumen.fallidas++
  }
}
