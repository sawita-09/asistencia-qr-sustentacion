/**
 * Ayudas de presentación y validación previa de las incidencias. La regla real
 * la aplica el servidor (N-84 a N-96); aquí solo se evita enviar lo que de
 * seguro se rechazará y se explica el historial.
 */
import type {
  CasoIncidencia,
  EstadoIncidencia,
  EventoIncidencia,
  Incidencia,
} from '../../types/incidencias'

export const TONO_ESTADO: Record<EstadoIncidencia, 'aviso' | 'primario' | 'exito' | 'neutro'> = {
  PENDIENTE: 'aviso',
  EN_ATENCION: 'primario',
  RESUELTA: 'exito',
  CANCELADA: 'neutro',
}

const HORA_LIMA = new Intl.DateTimeFormat('es-PE', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'America/Lima',
})

/** Hora actual de Lima («hh:mm»), solo como valor inicial del formulario. */
export function horaActual(ahora: Date = new Date()): string {
  return HORA_LIMA.format(ahora)
}

/** «aaaa-mm-dd» menos n días, sin desplazamiento de zona horaria. */
export function restarDias(fecha: string, dias: number): string {
  const [anio, mes, dia] = fecha.split('-').map(Number)
  const resultado = new Date(Date.UTC(anio ?? 0, (mes ?? 1) - 1, (dia ?? 1) - dias))
  return resultado.toISOString().slice(0, 10)
}

/** Mensaje del primer problema del formulario, o null si se puede enviar. */
export function validarCaso(aulaId: string, caso: CasoIncidencia, hoy: string): string | null {
  if (!aulaId) return 'Elige el aula.'
  if (!caso.fecha || !caso.hora) return 'Indica la fecha y la hora de la situación.'
  if (caso.fecha > hoy) return 'La fecha de la situación no puede ser futura.'
  if (caso.fecha < restarDias(hoy, 7)) return 'Solo se reportan situaciones de los últimos 7 días.'
  if (caso.estudiantes.length === 0) return 'Elige al menos un estudiante.'
  if (caso.curso.length < 2) return 'Indica el curso (al menos 2 caracteres).'
  if (caso.observacion.length < 3) return 'Describe la situación (al menos 3 caracteres).'
  if (!caso.para_todos && (caso.destinatarios ?? []).length === 0)
    return 'Elige al menos un auxiliar o «Todos los auxiliares activos».'
  return null
}

function nombreDe(valor: unknown): string | null {
  if (valor && typeof valor === 'object' && 'nombre' in valor) {
    const nombre = (valor as { nombre: unknown }).nombre
    return typeof nombre === 'string' ? nombre : null
  }
  return null
}

/** Frase de una entrada del historial. */
export function describirEvento(evento: EventoIncidencia): string {
  const quien = evento.actor ?? 'Alguien'
  switch (evento.tipo) {
    case 'CREADA':
      return `${quien} reportó la incidencia.`
    case 'EDITADA':
      return `${quien} editó la incidencia.`
    case 'NOTA':
      return `${quien} añadió información.`
    case 'ASUMIDA':
      return `${quien} asumió la atención.`
    case 'REASIGNADA': {
      const a = nombreDe(evento.datos.a)
      return a ? `${quien} la reasignó a ${a}.` : `${quien} la reasignó.`
    }
    case 'RESUELTA':
      return `${quien} la resolvió.`
    case 'CANCELADA':
      return `${quien} la canceló.`
  }
}

/** ¿La incidencia menciona ese texto en sus estudiantes, curso u observación? */
export function coincide(
  incidencia: {
    estudiantes: readonly Pick<Incidencia['estudiantes'][number], 'apellidos' | 'nombres'>[]
    curso: string
    observacion: string
  },
  texto: string,
): boolean {
  const buscado = normalizar(texto)
  if (!buscado) return true
  return normalizar(
    [
      ...incidencia.estudiantes.map((e) => `${e.apellidos} ${e.nombres}`),
      incidencia.curso,
      incidencia.observacion,
    ].join(' '),
  ).includes(buscado)
}

const normalizar = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
