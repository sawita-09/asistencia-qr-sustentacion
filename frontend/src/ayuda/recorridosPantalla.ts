import { capituloDeRuta } from './indice'
import type { PasoRecorrido } from './recorridos'

/**
 * Recorridos por pantalla (N-188, nivel 2): solo en las pantallas clave, a demanda desde el
 * «?». Las anclas son `pantalla:<capítulo>:<zona>` dentro de la propia página.
 */
const paso = (ancla: string, titulo: string, texto: string): PasoRecorrido => ({
  ancla,
  titulo,
  texto,
})

export const RECORRIDOS_PANTALLA: Record<string, readonly PasoRecorrido[]> = {
  inicio: [
    paso(
      'pantalla:inicio:saludo',
      'La fecha de hoy',
      'Arriba va el saludo y la fecha escolar. Si hoy no hay clases según el calendario, lo dice aquí y el cierre no aplica.',
    ),
    paso(
      'pantalla:inicio:resumen',
      'Resumen',
      'Las cifras más importantes de hoy, según tu cargo. Toca una tarjeta para abrir su lista.',
    ),
    {
      ...paso(
        'pantalla:inicio:revisar',
        'Para revisar hoy',
        'Suspendidos hoy, casos por revisar y solicitudes de apoderados pendientes. Toca una caja para abrir su lista.',
      ),
      // El docente no tiene esta zona.
      opcional: true,
    },
    paso(
      'pantalla:inicio:avisos',
      'Últimos avisos',
      'Aulas con cierre pendiente, solicitudes nuevas o meses cerrados. «Ver todos» abre la pantalla de avisos; la campana de arriba muestra los mismos.',
    ),
    paso(
      'pantalla:inicio:calendario',
      'Calendario del mes',
      'Días lectivos, feriados y vacaciones del mes. «Ver calendario» abre la configuración completa.',
    ),
  ],
  escaner: [
    paso(
      'pantalla:escaner:modo',
      'Elige el modo',
      'Ingreso o Salida: hasta que no eliges, no se registra nada. Un escaneo repetido nunca cambia el modo.',
    ),
    paso(
      'pantalla:escaner:horario',
      'Horario de hoy',
      'Puntual hasta la hora de entrada más la tolerancia; después, tardanza. Pasado el límite del QR, el ingreso se hace por registro manual.',
    ),
    paso(
      'pantalla:escaner:camara',
      'Cámara o lector USB',
      'Enciende la cámara y acerca el carnet, o usa el lector USB sin encenderla. «Cambiar cámara» alterna trasera y frontal.',
    ),
    paso(
      'pantalla:escaner:lecturas',
      'Resultado de cada lectura',
      'Nombre, N.º de carnet, aula y clasificación por unos segundos. «Duplicado» no crea otro registro. Sin red, la lectura queda «Pendiente de enviar» y se envía sola al volver.',
    ),
  ],
  'registro-manual': [
    paso(
      'pantalla:registro-manual:que',
      'Qué registras',
      'Ingreso o salida. Con la fecha de al lado puedes cargar un día pasado del mes abierto, solo para lo anotado en papel.',
    ),
    paso(
      'pantalla:registro-manual:filtros',
      'Filtros y búsqueda',
      'Acota por grado o aula, o busca por nombre, N.º de carnet o documento para llegar rápido al estudiante.',
    ),
    paso(
      'pantalla:registro-manual:mostrar',
      'Mostrar',
      'Cambia entre quienes todavía están sin ingreso (o sin salida) y todos los estudiantes.',
    ),
    paso(
      'pantalla:registro-manual:lista',
      'La lista por aula',
      'Toca el botón de la fila. En el ingreso eliges tú puntual o tardanza; la hora anotada y el motivo son opcionales.',
    ),
  ],
  movimientos: [
    paso(
      'pantalla:movimientos:buscador',
      'Busca al estudiante',
      'Por nombre, N.º de carnet o documento. Con la fecha de al lado cargas lo anotado en papel de un día pasado; entonces la hora real es obligatoria.',
    ),
    paso(
      'pantalla:movimientos:estado',
      'Estado de hoy',
      'Si está dentro, fuera o sin ingreso, y solo los botones que aplican: salida anticipada, salida temporal, retorno, convertir, reingreso o anular.',
    ),
    paso(
      'pantalla:movimientos:linea',
      'Línea de tiempo',
      'Todo lo registrado hoy en orden: ingreso, salidas, retornos. Ningún movimiento cambia la clasificación del ingreso.',
    ),
    paso(
      'pantalla:movimientos:listas',
      'Fuera ahora y permanencias',
      'Quiénes están fuera en este momento y las permanencias autorizadas después del horario, con «Nueva permanencia».',
    ),
  ],
  'cierre-dia': [
    paso(
      'pantalla:cierre-dia:titulo',
      'Cerrar el día',
      'Elige la fecha: hoy o un día pasado del mes abierto, nunca uno futuro. Quien no tiene ingreso quedará con falta o justificada.',
    ),
    paso(
      'pantalla:cierre-dia:aulas',
      'Aulas por grado',
      'Marca las aulas con sus casillas, o usa «Todo el grado» y «Todas las aulas» (marcan solo las que ya se pueden cerrar). Cada aula dice su estado.',
    ),
    paso(
      'pantalla:cierre-dia:cerrar',
      'Cerrar',
      'Cierra solo las marcadas y confirma. Cada aula se cierra por separado y se informa su resultado.',
    ),
    paso(
      'pantalla:cierre-dia:deshacer',
      'Deshacer un cierre',
      'Solo el administrador, con motivo: vuelven a pendiente únicamente las faltas y justificadas que puso ese cierre.',
    ),
  ],
  estudiantes: [
    paso(
      'pantalla:estudiantes:resumen',
      'Resumen del año',
      'Cuántos estudiantes hay en el año elegido, por grado, y cuántos están pendientes de aula.',
    ),
    paso(
      'pantalla:estudiantes:filtros',
      'Año, aula y búsqueda',
      'Elige el año y, si quieres, el grado y la sección; «Aula a la fecha» muestra la asignación vigente ese día. Busca por apellidos, nombres, N.º de carnet o documento.',
    ),
    paso(
      'pantalla:estudiantes:lista',
      'La lista',
      'Toca «Ver ficha» o el nombre para abrir al estudiante: ahí están todas sus acciones. Los homónimos son personas distintas; fíjate en el N.º de carnet.',
    ),
    paso(
      'pantalla:estudiantes:acciones',
      'Registrar, importar y sin aula',
      'Alta individual con «Registrar estudiante», carga de toda un aula con «Importar nómina» y la lista de «Sin aula».',
    ),
  ],
  'ficha-estudiante': [
    paso(
      'pantalla:ficha-estudiante:cabecera',
      'Cabecera y acciones',
      'Nombre, N.º de carnet y aula vigente; arriba a la derecha, «Corregir asistencia» (un día concreto) y «Corregir datos».',
    ),
    paso(
      'pantalla:ficha-estudiante:apoderados',
      'Apoderados',
      'Los vínculos aprobados, con WhatsApp y «Quitar acceso». Las solicitudes pendientes se revisan en la bandeja de solicitudes.',
    ),
    paso(
      'pantalla:ficha-estudiante:datos',
      'Datos y documentos',
      'Fecha de nacimiento y documento principal; más abajo, los documentos con su historial y «Agregar documento» (por ejemplo, cuando llega el DNI).',
    ),
    paso(
      'pantalla:ficha-estudiante:aulas',
      'Aulas asignadas',
      '«Cambiar de aula» (otra sección del mismo grado) desde una fecha, «Traslado o retiro» con fecha efectiva y causa, o «Incorporar» si no tiene aula. Nada se borra.',
    ),
  ],
  'importar-nominas': [
    paso(
      'pantalla:importar-nominas:formulario',
      'Aula y PDF',
      'Elige el aula y el PDF original de SIAGIE (sin escanear ni contraseña) y toca «Leer nómina». El archivo se lee y se descarta.',
    ),
    paso(
      'pantalla:importar-nominas:vista',
      'Vista previa',
      'Cada fila sale como válida, duplicada, en conflicto o rechazada, con su fecha efectiva. El conteo debe coincidir con el Resumen de la nómina.',
    ),
    paso(
      'pantalla:importar-nominas:confirmar',
      'Importar',
      'Marca que revisaste las filas y confirma: se aplican todas las válidas o ninguna, y el resultado se muestra por fila.',
    ),
    paso(
      'pantalla:importar-nominas:lotes',
      'Lotes importados',
      'Cada importación queda registrada. Si una nómina se importó por error, el administrador la compensa desde ahí, con motivo.',
    ),
  ],
  'solicitudes-apoderados': [
    paso(
      'pantalla:solicitudes-apoderados:titulo',
      'Para qué sirve',
      'Las familias piden ver la asistencia de un estudiante. Saber el N.º de carnet no da acceso: alguien del colegio comprueba que es el apoderado y aprueba o rechaza.',
    ),
    paso(
      'pantalla:solicitudes-apoderados:cajas',
      'Cajas por estado',
      'Cuántas hay pendientes, aprobadas, rechazadas o revocadas. Toca una caja para filtrar por ese estado.',
    ),
    paso(
      'pantalla:solicitudes-apoderados:filtros',
      'Filtros',
      'Por estado, por aula o buscando al apoderado, al estudiante o su N.º de carnet.',
    ),
    paso(
      'pantalla:solicitudes-apoderados:lista',
      'Cada solicitud',
      'Ábrela para ver al solicitante, al estudiante y los antecedentes; si no lo reconoces, llama a su celular. Aprueba indicando cómo lo confirmaste, o rechaza con motivo.',
    ),
  ],
  'mi-familia': [
    paso(
      'pantalla:mi-familia:titulo',
      'Mi familia',
      'Tus hijas e hijos en el colegio. Toca «Ver asistencia» en cada uno para ver su día a día del año en curso.',
    ),
    paso(
      'pantalla:mi-familia:agregar',
      'Agregar estudiante',
      'Completa los datos del estudiante (documento o N.º de carnet, fecha de nacimiento, grado y sección) y envía la solicitud.',
    ),
    paso(
      'pantalla:mi-familia:solicitudes',
      'Solicitudes',
      'Las pendientes, rechazadas o revocadas. El colegio revisa cada una; puede tardar hasta cinco días hábiles. Una pendiente se puede retirar.',
    ),
    paso(
      'pantalla:mi-familia:avisos',
      'Avisos en este celular',
      'Activa los avisos para enterarte al instante cuando ingresa, falta o sale. Es por celular; al cerrar sesión se apagan aquí.',
    ),
  ],
}

/** Pasos del recorrido de la pantalla en la que se está, si la tiene. */
export function recorridoDePantalla(pathname: string): readonly PasoRecorrido[] | undefined {
  const capitulo = capituloDeRuta(pathname)
  return capitulo ? RECORRIDOS_PANTALLA[capitulo.id] : undefined
}
