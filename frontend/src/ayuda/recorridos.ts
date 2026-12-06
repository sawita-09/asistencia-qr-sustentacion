import type { CuentaActual } from '../types/acceso'

/** Recorridos guiados por rol (N-188, RF-AYU-03). */
export type RecorridoId = 'ADMIN' | 'AUXILIAR' | 'DOCENTE' | 'FAMILIA'

export type PasoRecorrido = {
  /** Valor de `data-ayuda` del elemento que se señala. */
  ancla: string
  titulo: string
  texto: string
  /** El ancla está en el menú lateral: en el celular hay que abrirlo antes. */
  menu?: boolean
  /**
   * La zona solo existe para algunos roles: si no está en la pantalla, el paso se omite en
   * lugar de mostrarse centrado (por ejemplo, «Para revisar hoy» para un docente).
   */
  opcional?: boolean
}

/** Los pasos que se muestran ahora: los opcionales, solo si su zona está en la pantalla. */
export function pasosVisibles(pasos: readonly PasoRecorrido[]): PasoRecorrido[] {
  return pasos.filter(
    (p) => !p.opcional || document.querySelector(`[data-ayuda="${p.ancla}"]`) !== null,
  )
}

const menu = (ruta: string, titulo: string, texto: string): PasoRecorrido => ({
  ancla: `menu:${ruta}`,
  titulo,
  texto,
  menu: true,
})

const AYUDA: PasoRecorrido = {
  ancla: 'ayuda',
  titulo: 'La ayuda siempre a mano',
  texto:
    'Este botón abre el capítulo de la pantalla en la que estés. En «Ayuda» (al final del menú) están todos los capítulos y puedes ver este recorrido otra vez.',
}

/**
 * Señalan y explican dónde está cada cosa y por dónde empezar; lo detallado vive en los
 * capítulos. Pasos pasivos: nunca esperan un clic real ni encadenan pantallas.
 */
export const RECORRIDOS: Record<RecorridoId, readonly PasoRecorrido[]> = {
  AUXILIAR: [
    menu(
      '/',
      'Tu Inicio',
      'Aquí ves el resumen del día: cuántos ingresaron, qué aulas faltan cerrar, suspendidos, casos por revisar y los últimos avisos. Cada caja abre su lista.',
    ),
    menu(
      '/asistencia/escaner',
      'Escáner',
      'Con esto registras el ingreso y la salida leyendo el carnet con la cámara o el lector USB. Elige el modo y acerca el carnet; no pide confirmar.',
    ),
    menu(
      '/asistencia/manual',
      'Registro manual',
      'Para quien no trajo el carnet, el lector falla o llegó después del límite del QR. Tú eliges puntual o tardanza.',
    ),
    menu(
      '/asistencia/movimientos',
      'Movimientos y pendientes de salida',
      'Salidas antes de hora, salidas temporales, retornos y permanencias. En «Sin salida registrada» ves quién no terminó el día.',
    ),
    menu(
      '/asistencia/cierre',
      'Cerrar el día',
      'Al terminar la jornada, marca las aulas y cierra: quien no tiene ingreso queda con falta (o justificada). Sin cierre, el mes no se cierra.',
    ),
    menu(
      '/asistencia/relacion',
      'Asistencia del día y solicitudes',
      'La lista del día, con su Excel por hojas. En «Solicitudes de apoderados» apruebas o rechazas a las familias que piden ver la asistencia.',
    ),
    AYUDA,
  ],
  ADMIN: [
    menu(
      '/configuracion',
      'Primero, la institución',
      'En Configuración → Institución van los datos del colegio que encabezan los reportes y los carnets. Es el primer paso de la puesta en marcha.',
    ),
    menu(
      '/personal',
      'Personal',
      'Invita por correo a auxiliares, docentes y otros administradores. El enlace vence en 24 horas; puedes reenviar o cancelar la invitación.',
    ),
    menu(
      '/configuracion',
      'Año, aulas, calendario y horarios',
      'También en Configuración: crea el año escolar y sus aulas y actívalo; registra feriados y vacaciones; fija la hora de entrada, la tolerancia y el límite del QR.',
    ),
    menu(
      '/organizacion/docentes',
      'Docentes y sus aulas',
      'Qué aulas atiende cada docente y de cuáles es tutor. Con la asignación, el docente ve solo sus aulas.',
    ),
    menu(
      '/estudiantes',
      'Estudiantes e importación',
      'Carga cada aula desde la nómina de SIAGIE en PDF (Estudiantes → Importar nómina) y revisa los lotes. Desde la ficha de cada estudiante nacen todas las acciones.',
    ),
    menu(
      '/carnets',
      'Carnets QR',
      'Genera los carnets por aula, descarga el PDF (diez por hoja) e imprímelos. Reponer uno anula el QR anterior.',
    ),
    AYUDA,
  ],
  DOCENTE: [
    menu(
      '/',
      'Tu Inicio',
      'Un resumen del día de tus aulas. Solo ves lo que corresponde a tus asignaciones de curso o tutoría.',
    ),
    menu(
      '/asistencia/relacion',
      'Asistencia del día y estudiantes',
      'La lista de hoy de tus aulas, con su Excel. En «Estudiantes» buscas a cualquiera de tus aulas y abres su ficha.',
    ),
    menu(
      '/reportes/estadisticas',
      'Estadísticas e incidencias',
      'Asistencia por periodo de tus aulas. En «Incidencias» comunicas a los auxiliares una situación de tus estudiantes; nunca cambia la asistencia.',
    ),
    AYUDA,
  ],
  FAMILIA: [
    {
      ancla: 'pantalla:mi-familia:titulo',
      titulo: 'Mi familia',
      texto:
        'Aquí verás la asistencia de tus hijas e hijos en el colegio, día por día, y recibirás avisos en el celular.',
    },
    {
      ancla: 'pantalla:mi-familia:agregar',
      titulo: 'Agregar estudiante',
      texto:
        'Indica los datos de tu hijo o hija (documento o ID del carnet, fecha de nacimiento, grado y sección) y envía la solicitud. Puedes agregar a más de uno.',
    },
    {
      ancla: 'pantalla:mi-familia:titulo',
      titulo: 'Mientras el colegio revisa',
      texto:
        'La solicitud aparece como pendiente y todavía no ves la asistencia. El colegio la aprueba o rechaza; puede tardar hasta cinco días hábiles.',
    },
    {
      ancla: 'pantalla:mi-familia:avisos',
      titulo: 'Avisos en este celular',
      texto:
        'Activa los avisos para enterarte al instante cuando ingresa, falta o sale. Es por celular; en Brave vienen apagados y en iPhone hay que agregar la página a inicio.',
    },
    AYUDA,
  ],
}

/** Nombre del evento con el que la página de ayuda pide volver a ver el recorrido. */
export const EVENTO_RELANZAR = 'ayuda:recorrido'

export function claveVisto(id: RecorridoId): string {
  return `ayuda-recorrido-${id}`
}

/** Recorridos que corresponden a la cuenta, en el orden en que se muestran. */
export function recorridosDeCuenta(cuenta: CuentaActual): RecorridoId[] {
  if (cuenta.tipo === 'FAMILIA') return ['FAMILIA']
  // El personal que también es apoderado ve el suyo; el de familia es para la cuenta de familia.
  return (['ADMIN', 'AUXILIAR', 'DOCENTE'] as const).filter((rol) => cuenta.roles.includes(rol))
}

function visto(id: RecorridoId): boolean {
  try {
    return localStorage.getItem(claveVisto(id)) === '1'
  } catch {
    return true
  }
}

/** Los que todavía no se vieron en este navegador. */
export function recorridosPendientes(cuenta: CuentaActual): RecorridoId[] {
  return recorridosDeCuenta(cuenta).filter((id) => !visto(id))
}

export function marcarVisto(id: RecorridoId): void {
  try {
    localStorage.setItem(claveVisto(id), '1')
  } catch {
    // Sin almacenamiento (modo privado estricto): se verá otra vez al recargar.
  }
}

/** Olvida los «vistos» de la cuenta y avisa al marco para que empiece de nuevo. */
export function relanzarRecorridos(cuenta: CuentaActual): void {
  for (const id of recorridosDeCuenta(cuenta)) {
    try {
      localStorage.removeItem(claveVisto(id))
    } catch {
      // Sin almacenamiento: no hay nada que olvidar.
    }
  }
  window.dispatchEvent(new Event(EVENTO_RELANZAR))
}
