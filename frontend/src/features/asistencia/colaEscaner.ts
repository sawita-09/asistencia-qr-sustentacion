/**
 * Cola local del escáner sin conexión (N-195, N-197, ADR-15). Cada lectura sin respuesta del
 * servidor se guarda en este equipo, por cuenta y en orden, con la hora del dispositivo; se
 * envía con su misma clave cuando vuelve la red. Vale solo el día escolar en que se leyó.
 *
 * Guarda el código del carnet en el equipo hasta enviarlo (es el mismo equipo que lo leyó); la
 * pantalla nunca lo muestra.
 */
import type { ModoEscaner } from '../../types/asistencia'

export type ElementoCola = {
  /** operation_id: el mismo en cada envío (el servidor no duplica, ADR-07). */
  id: string
  token: string
  modo: ModoEscaner
  /** Hora del dispositivo al leer el carnet (ISO, con zona). */
  hora: string
  /** Día escolar (Lima) en que se leyó: la cola vence al cambiar de día (N-197). */
  fecha: string
}

/**
 * Lectura que el servidor rechazó (reloj del equipo mal puesto, bloqueo, sin horario, carnet
 * anulado…), al enviarla desde la cola o en el primer envío con red. No se borra: queda anotada
 * en el equipo hasta que la persona la reintente o la descarte, para que un rechazo que llega
 * cuando ya nadie mira la pantalla no se pierda. `codigo` es el código de error de la API; las
 * anotadas antes de guardarlo no lo tienen.
 */
export type LecturaRechazada = ElementoCola & { mensaje: string; codigo?: string }

/** Rechazo por la hora del equipo (adelantada, de otro día o antes de la apertura). */
export const CODIGO_HORA_NO_CREIBLE = 'hora_no_creible'

/** Inicio del mensaje del servidor para ese rechazo (para las anotadas sin código). */
const MENSAJE_HORA_NO_CREIBLE = 'La hora del equipo no es creíble'

/**
 * Rechazo por la hora del equipo: reintentar enviaría la misma hora (se guarda con la lectura) y
 * podría acabar aceptando una tardanza indebida; esa lectura se registra a mano.
 */
export function esRechazoPorHora(rechazada: LecturaRechazada): boolean {
  if (rechazada.codigo !== undefined) return rechazada.codigo === CODIGO_HORA_NO_CREIBLE
  return rechazada.mensaje.startsWith(MENSAJE_HORA_NO_CREIBLE)
}

const PREFIJO = 'escaner.cola.'
const PREFIJO_RECHAZADAS = 'escaner.rechazadas.'

const oyentes = new Set<() => void>()

/** Avisa cuando cambia lo guardado en este equipo (cola o rechazadas). Devuelve cómo dejar de oír. */
export function alCambiarCola(oyente: () => void): () => void {
  oyentes.add(oyente)
  return () => {
    oyentes.delete(oyente)
  }
}

function avisarCambio() {
  for (const oyente of oyentes) oyente()
}

/** Para quien cambia algo que afecta a los conteos sin tocar lo guardado (lecturas en vuelo). */
export function avisarCambioCola(): void {
  avisarCambio()
}
const DIA_LIMA = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' })

/** Día escolar (AAAA-MM-DD) de un instante, en la hora de Lima. */
export function fechaEscolar(instante: Date): string {
  return DIA_LIMA.format(instante)
}

function esElemento(valor: unknown): valor is ElementoCola {
  if (typeof valor !== 'object' || valor === null) return false
  const e = valor as Record<string, unknown>
  return (
    typeof e.id === 'string' &&
    typeof e.token === 'string' &&
    (e.modo === 'INGRESO' || e.modo === 'SALIDA') &&
    typeof e.hora === 'string' &&
    typeof e.fecha === 'string'
  )
}

function leerClave(clave: string): ElementoCola[] {
  try {
    const valor: unknown = JSON.parse(localStorage.getItem(clave) ?? '[]')
    return Array.isArray(valor) ? valor.filter(esElemento) : []
  } catch {
    return []
  }
}

/** Devuelve si quedó guardado: sin almacenamiento (modo privado estricto, sin espacio) no. */
function guardar(cuentaId: string, cola: ElementoCola[]): boolean {
  let guardado = true
  try {
    if (cola.length === 0) localStorage.removeItem(PREFIJO + cuentaId)
    else localStorage.setItem(PREFIJO + cuentaId, JSON.stringify(cola))
  } catch {
    guardado = false
  }
  avisarCambio()
  return guardado
}

export function leerCola(cuentaId: string): ElementoCola[] {
  return leerClave(PREFIJO + cuentaId)
}

/**
 * Qué pasó al encolar: «guardada»; «repetida» (ese carnet ya estaba pendiente con el mismo modo
 * ese día); o «sin_guardar» (el equipo no dejó escribir: la lectura NO queda a salvo).
 */
export type ResultadoEncolar = 'guardada' | 'repetida' | 'sin_guardar'

/** La lectura de ese carnet, con ese modo y de ese día, que ya espera en la cola. */
export function pendienteDe(
  cuentaId: string,
  token: string,
  modo: ModoEscaner,
  fecha: string,
): ElementoCola | undefined {
  return leerCola(cuentaId).find((e) => e.token === token && e.modo === modo && e.fecha === fecha)
}

/**
 * Agrega al final; un carnet ya pendiente con el mismo modo y del mismo día no se repite. (Una
 * lectura vencida de otro día no cuenta: antes impedía guardar la de hoy del mismo carnet.)
 */
export function encolar(cuentaId: string, elemento: ElementoCola): ResultadoEncolar {
  if (pendienteDe(cuentaId, elemento.token, elemento.modo, elemento.fecha)) return 'repetida'
  return guardar(cuentaId, [...leerCola(cuentaId), elemento]) ? 'guardada' : 'sin_guardar'
}

export function quitarDeCola(cuentaId: string, id: string): void {
  guardar(
    cuentaId,
    leerCola(cuentaId).filter((e) => e.id !== id),
  )
}

/** Vigentes (del día escolar de hoy) y vencidos (de otro día): estos no se envían. */
export function separarVencidos(cola: ElementoCola[], hoy: string) {
  return {
    vigentes: cola.filter((e) => e.fecha === hoy),
    vencidos: cola.filter((e) => e.fecha !== hoy),
  }
}

/** Lecturas que otra cuenta dejó pendientes en este equipo (solo esa cuenta las envía). */
export function pendientesDeOtrasCuentas(cuentaId: string): number {
  let total = 0
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const clave = localStorage.key(i)
      if (clave?.startsWith(PREFIJO) && clave !== PREFIJO + cuentaId)
        total += leerClave(clave).length
    }
  } catch {
    return 0
  }
  return total
}

function esRechazada(valor: unknown): valor is LecturaRechazada {
  if (!esElemento(valor)) return false
  const e = valor as Record<string, unknown>
  return typeof e.mensaje === 'string' && (e.codigo === undefined || typeof e.codigo === 'string')
}

export function leerRechazadas(cuentaId: string): LecturaRechazada[] {
  try {
    const valor: unknown = JSON.parse(localStorage.getItem(PREFIJO_RECHAZADAS + cuentaId) ?? '[]')
    return Array.isArray(valor) ? valor.filter(esRechazada) : []
  } catch {
    return []
  }
}

function guardarRechazadas(cuentaId: string, lista: LecturaRechazada[]) {
  try {
    if (lista.length === 0) localStorage.removeItem(PREFIJO_RECHAZADAS + cuentaId)
    else localStorage.setItem(PREFIJO_RECHAZADAS + cuentaId, JSON.stringify(lista))
  } catch {
    // Sin almacenamiento: el rechazo queda solo en la tarjeta de la pantalla.
  }
  avisarCambio()
}

/** Anota el rechazo (una vez por lectura) con el motivo y el código que dio el servidor. */
export function anotarRechazada(
  cuentaId: string,
  elemento: ElementoCola,
  mensaje: string,
  codigo?: string,
): void {
  const lista = leerRechazadas(cuentaId)
  if (lista.some((e) => e.id === elemento.id)) return
  const { id, token, modo, hora, fecha } = elemento
  guardarRechazadas(cuentaId, [...lista, { id, token, modo, hora, fecha, mensaje, codigo }])
}

export function quitarRechazada(cuentaId: string, id: string): void {
  guardarRechazadas(
    cuentaId,
    leerRechazadas(cuentaId).filter((e) => e.id !== id),
  )
}

/**
 * Devuelve una lectura rechazada a la cola para enviarla otra vez (sirve si la causa ya se
 * arregló: se quitó el bloqueo, se creó el horario). Conserva su clave: el servidor no duplica.
 * Un rechazo por la hora del equipo no se reintenta (ver `esRechazoPorHora`): solo se descarta.
 */
export function reintentarRechazada(cuentaId: string, id: string): void {
  const rechazada = leerRechazadas(cuentaId).find((e) => e.id === id)
  if (!rechazada || esRechazoPorHora(rechazada)) return
  const { id: clave, token, modo, hora, fecha } = rechazada
  quitarRechazada(cuentaId, id)
  encolar(cuentaId, { id: clave, token, modo, hora, fecha })
}
