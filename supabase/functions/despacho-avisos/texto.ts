/**
 * Texto del aviso en la pantalla bloqueada (N-156): solo el nombre de pila y el hecho,
 * sin apellidos, ID, motivos ni quién registró. Viaja cifrado de extremo a extremo.
 */

export interface Aviso {
  id: string
  tipo: 'INGRESO' | 'CLASIFICACION' | 'MOVIMIENTO' | 'MOVIMIENTO_ANULADO'
  correccion: boolean
  estudiante_id: string
  nombre: string | null
  fecha: string // AAAA-MM-DD (fecha escolar)
  datos: { registro?: string; hora?: string; clasificacion?: string; movimiento?: string }
}

export interface Notificacion {
  titulo: string
  cuerpo: string
  /** Al tocar el aviso se abre la asistencia de ese hijo en ese día (N-161). */
  url: string
  /** Un aviso nuevo de la clasificación del día reemplaza al anterior en el celular. */
  etiqueta: string
}

export const TITULO = 'Asistencia · I. E. Alfonso Ugarte'

const CLASIFICACION: Record<string, string> = {
  PUNTUAL: 'puntual',
  TARDANZA: 'tardanza',
  TARDANZA_JUSTIFICADA: 'tardanza justificada',
  FALTA: 'falta',
  JUSTIFICADA: 'falta justificada',
  PENDIENTE: 'asistió (puntualidad por confirmar)',
  SIN_REGISTRO: 'aún sin registro',
}

const MOVIMIENTO: Record<string, string> = {
  SALIDA_REGULAR: 'salió',
  SALIDA_MANUAL: 'salió',
  SALIDA_ANTICIPADA: 'tuvo una salida anticipada',
  SALIDA_TEMPORAL: 'salió temporalmente',
  RETORNO: 'regresó',
  REINGRESO: 'reingresó',
  SALIDA_AUTOMATICA: 'salió',
  CONFIRMACION_SALIDA: 'salió',
}

const NOMBRE_MOVIMIENTO: Record<string, string> = {
  SALIDA_REGULAR: 'la salida',
  SALIDA_MANUAL: 'la salida',
  SALIDA_ANTICIPADA: 'la salida anticipada',
  SALIDA_TEMPORAL: 'la salida temporal',
  RETORNO: 'el retorno',
  REINGRESO: 'el reingreso',
  SALIDA_AUTOMATICA: 'la salida automática',
  CONFIRMACION_SALIDA: 'la salida',
}

/** 2026-10-23 → 23/10 */
export function diaMes(fecha: string): string {
  const [, mes, dia] = fecha.split('-')
  return `${dia}/${mes}`
}

function aLas(hora: string | undefined): string {
  return hora ? ` a las ${hora}` : ''
}

function cuerpo(aviso: Aviso): string {
  const nombre = aviso.nombre?.trim() || 'Su hijo o hija'
  const { datos } = aviso
  const dia = diaMes(aviso.fecha)
  const prefijo = aviso.correccion ? 'Corrección: ' : ''
  switch (aviso.tipo) {
    case 'INGRESO': {
      const cuando = aviso.correccion ? ` el ${dia}${aLas(datos.hora)}` : aLas(datos.hora)
      if (datos.registro === 'PRESENCIA_CONFIRMADA' || datos.clasificacion === 'PENDIENTE') {
        return `${prefijo}${nombre} asistió${aviso.correccion ? ` el ${dia}` : ''} (puntualidad por confirmar)`
      }
      const clasificacion = CLASIFICACION[datos.clasificacion ?? '']
      const sufijo = clasificacion ? ` · ${clasificacion[0].toUpperCase()}${clasificacion.slice(1)}` : ''
      return `${prefijo}${nombre} ingresó${cuando}${sufijo}`
    }
    case 'CLASIFICACION': {
      const clasificacion = CLASIFICACION[datos.clasificacion ?? ''] ?? 'cambió su registro'
      if (aviso.correccion) return `Corrección: ${nombre}, ${clasificacion} el ${dia}`
      if (datos.clasificacion === 'FALTA') return `${nombre}: falta del ${dia}`
      return `${nombre}: ${clasificacion} el ${dia}`
    }
    case 'MOVIMIENTO': {
      const verbo = MOVIMIENTO[datos.movimiento ?? ''] ?? 'tuvo un movimiento'
      const cuando = aviso.correccion ? ` el ${dia}${aLas(datos.hora)}` : aLas(datos.hora)
      const nota = datos.movimiento === 'SALIDA_AUTOMATICA'
        ? ' (salida automática)'
        : datos.movimiento === 'CONFIRMACION_SALIDA'
        ? ' (confirma la salida automática)'
        : ''
      return `${prefijo}${nombre} ${verbo}${cuando}${nota}`
    }
    case 'MOVIMIENTO_ANULADO': {
      const cual = NOMBRE_MOVIMIENTO[datos.movimiento ?? ''] ?? 'el movimiento'
      const hora = datos.hora ? ` de las ${datos.hora}` : ''
      return `Corrección: se anuló ${cual} de ${nombre}${hora} del ${dia}`
    }
  }
}

export function componer(aviso: Aviso): Notificacion {
  const clasificacion = aviso.tipo === 'INGRESO' || aviso.tipo === 'CLASIFICACION'
  return {
    titulo: TITULO,
    cuerpo: cuerpo(aviso),
    url: `/familia/estudiantes/${aviso.estudiante_id}?fecha=${aviso.fecha}`,
    etiqueta: clasificacion ? `dia-${aviso.estudiante_id}-${aviso.fecha}` : `aviso-${aviso.id}`,
  }
}
