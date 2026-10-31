# ADR-15: Cola local del escáner sin conexión

- **Estado:** aceptado
- **Fecha:** 2026-10-30
- **Fuente:** Base Maestra RF-OFF-01, N-194 a N-197; F12b

## Contexto

La red del colegio se cae, y la fila de ingreso no puede esperar. RF-OFF-01 pide una «cola
local explícita» en la que lo pendiente nunca se muestre como confirmado, que el servidor
revalide todo al sincronizar y que la hora del dispositivo no sea evidencia suficiente.

Hasta ahora el escáner envía cada lectura como un comando con su `operation_id` (ADR-07) y
muestra «incierto» si la red falla, pero la lectura se pierde si nadie pulsa «Reintentar», y
el servidor clasifica con **su** reloj: una lectura enviada una hora después saldría como
tardanza o fuera de ventana sin razón.

## Decisión

1. **Solo el escáner trabaja sin conexión** (ingreso y salida por QR). Registro manual,
   movimientos, cierres y consultas exigen red: necesitan decidir con datos del servidor.
2. **Cola en el equipo, por cuenta y por día escolar** (`localStorage`): cada lectura sin
   respuesta del servidor se guarda con su `operation_id`, el carnet, el modo y la **hora del
   dispositivo**, y se muestra como «Pendiente de enviar». Se envía sola, en orden y con la
   misma clave cuando vuelve la red; el servidor no duplica (ADR-07).
3. **La hora del dispositivo se acepta acotada y marcada.** Solo para lecturas de la cola; la
   RPC la usa si es **creíble** (mismo día escolar, no futura más de 2 minutos, no anterior a la
   apertura del horario) y marca el hecho como **diferido** con esa hora; si no es creíble,
   rechaza con un motivo y el auxiliar lo carga como contingencia (RF-ASI-15). Todo lo demás
   (suspensiones, bloqueos, duplicados, asignación) se decide en el servidor al sincronizar.
4. La cola **vence al cambiar el día escolar** y **no la envía otra cuenta**.
5. El arranque de la aplicación sin red (service worker con caché) se trata aparte (F12b-2).

## Opciones descartadas

- **IndexedDB:** más capacidad de la necesaria (una jornada son cientos de lecturas) y una
  dependencia o más código; `localStorage` basta y es síncrono.
- **Clasificar con la hora del servidor al sincronizar:** convierte en tardanza a quien llegó
  puntual mientras la red estaba caída.
- **Confiar en la hora del dispositivo sin límites:** un reloj mal puesto podría registrar
  ingresos en otro día; por eso los límites y la marca «diferido».
- **Todo el sistema sin conexión:** multiplica los conflictos (cierres, correcciones,
  movimientos) sin beneficio en la puerta.

## Consecuencias

- `hecho_asistencia` gana `diferido` y `hora_dispositivo`; las RPC de QR un parámetro opcional
  al final. Las llamadas sin él se comportan como antes.
- La relación diaria y la ficha muestran «sin conexión» en los ingresos diferidos; la auditoría
  conserva las dos horas (dispositivo y servidor).
- Un equipo con el reloj desajustado produce rechazos claros, no datos falsos.
