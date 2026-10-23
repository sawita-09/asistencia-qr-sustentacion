# F11d — Outbox de avisos a la familia (E3)

- **Fecha:** 2026-10-23
- **Rama:** `fase-11d/outbox` (desde `main` en `84fcf2e`, con F11c fusionada)
- **Objetivo:** RF-NOT-02 (outbox en la misma transacción que el hecho, reintentos
  limitados, deduplicación, comprobación del vínculo y la suscripción antes de enviar;
  enviado no significa leído), con RF-NOT-01 (qué se avisa), RF-NOT-03 (las incidencias
  nunca) y ADR-10 (canales como adaptadores). **Todavía no se envía nada:** el envío por Web
  Push es F11e. Reglas que faltaban: **N-145 a N-155**.

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B0 · Base | N-145 a N-155 (v2.34) |
| B1 · Modelo (`20261110100000`) | `app.suscripcion` (solo la estructura, N-150), `app.outbox` (solo códigos, sin nombres; vence a las 12 horas) y `app.entrega` (una por aviso y suscripción: es la deduplicación; hasta 5 intentos; el error como código corto). Son datos derivados: se borran en cascada con el apoderado, el estudiante o el hecho |
| B2 · Generación (`20261110100100`) | Tres triggers `AFTER`, sin cambiar ninguna RPC de asistencia: movimientos al insertar un hecho; anulación de un movimiento (se descarta si no salió, se avisa si ya salió); ingreso, F al cierre y correcciones cuando cambia la clasificación final. El aviso del día que aún no salió se reemplaza (solo el resultado final). Solo con vínculo aprobado y suscripción activa, y del año que ve la familia. Un hecho de otro día es corrección |
| B3 · Despacho (`20261110100200`) | `api.outbox_reclamar` (SKIP LOCKED, plazo de 2 minutos, elegibilidad comprobada en SQL al reclamar) y `api.entrega_registrar` (con el número de intento; reintentos con esperas de 1, 2, 4 y 8 minutos; suscripción caducada si el servicio la rechaza), solo para `service_role`. `app.limpiar_avisos` con `pg_cron` a las 03:15 de Lima: vence lo que no salió y borra los avisos de más de 30 días |
| B4 · Backend, frontend | Sin cambios: el outbox es solo SQL y no tiene pantalla. La Edge Function y la interfaz para activar los avisos llegan en F11e |

Rutas cubiertas por los triggers (ninguna se modificó): ingreso por QR y manual, presencia
confirmada, anulación del ingreso, cierre manual y automático, cierre deshecho, salida por QR y
manual, salida anticipada y temporal, retorno, conversión en definitiva, reingreso, salida
automática y su confirmación, anulación de un movimiento, justificaciones, regularización,
cambios de asignación y compensación de un lote.

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base efímera, desde cero) | lint sin avisos; **56 archivos, 1490 pgTAP** (nuevas: 53 con 24, 54 con 36, 55 con 40; 00 actualizada); concurrencia **9/9** (nueva: `outbox.sh`) |
| Backend | ruff, mypy, **213 pytest** |
| Frontend | oxlint, Prettier, tipos, **283 Vitest**, build |
| Playwright | **37/37** en una pila recién creada (como regresión: F11d no tiene pantalla). Al terminar, esa pila tenía 30 hechos, 133 estados diarios y **0 avisos**: sin suscripciones no se genera nada (N-149) |
| Mutaciones | **Modelo:** sin cascada de la suscripción, sin límite de intentos, sin deduplicación. **Generación:** reemplazar un aviso ya enviado, no marcar correcciones, aceptar un vínculo pendiente, avisar el ingreso también como movimiento, avisar siempre al quedar sin registro, ignorar N-154, no reemplazar. **Despacho:** sin elegibilidad, sin número de intento, esperas dobles, no caducar la suscripción, borrar avisos recientes, incluir el nombre, ignorar el vencimiento, sin tope de reclamos. **Concurrencia:** sin `SKIP LOCKED`, sin `FOR UPDATE`, retiro sin bloquear las entregas. Todas se detectan |

## Hallazgos

- **Triggers en lugar de cambiar 18 rutas:** todo cambio de clasificación pasa por
  `app.recalcular_estado_diario` y todo movimiento es una fila nueva de `hecho_asistencia`.
  Con triggers sobre esas dos tablas no hubo que reemplazar ninguna RPC ya publicada.
- **Ingreso y estado:** el ingreso se avisa desde el estado diario, no desde el hecho, para que
  el aviso lleve la clasificación final (por ejemplo, una tardanza ya justificada).
- **Carrera reemplazo–despacho:** el retiro de un aviso bloquea antes sus entregas. Si un
  despachador la tiene reclamada, el reemplazo espera y ve el intento; si el reemplazo llega
  primero, el despachador la salta. La prueba de concurrencia comprueba los dos órdenes.
- **Sin `SKIP LOCKED` no se duplicaba nada, pero el segundo despachador esperaba al primero:**
  la prueba de concurrencia mide también que no espere (27 ms frente a 1,5 s con la mutación).
- **Datos residuales en la base efímera:** las pruebas de concurrencia confirman datos, y la
  auditoría no admite borrados. Correr pgTAP suelto sobre esa base después de ellas da falsos
  fallos de conteo de auditoría; la batería completa (`npm run db:test:aislado`), que recrea la
  base, es la referencia.
- **Pila e2e:** el primer arranque falló porque el puerto 54364 (correo) seguía ocupado justo
  después de apagarla; al reintentar arrancó bien.

## Despliegue

Trae **3 migraciones** (`20261110100000`, `20261110100100`, `20261110100200`). Orden: respaldo,
`db push --dry-run` (solo esas tres), `db push` y **fusionar**. Al publicarse no cambia nada
visible: no hay suscripciones, así que no se genera ningún aviso hasta F11e. Se programa un
trabajo nuevo de `pg_cron`: `asistencia-qr-limpieza-avisos` (diario, 08:15 UTC).

## Límites

- La tabla `suscripcion` no tiene todavía alta ni baja: llegan en F11e, con la decisión sobre
  cómo proteger los datos de destino (N-150).
- El texto de la pantalla bloqueada se decide en F11e (N-153); el outbox solo guarda códigos.
- Los avisos se despachan desde F11e (Edge Function cada minuto en horario escolar, N-08).
- Un movimiento anulado más de 30 días después ya no tiene aviso guardado y no genera corrección.

## Siguiente fase

**F11e — Web Push:** alta y baja de la suscripción desde el dispositivo, protección de sus
datos, Edge Function que reclama, firma con VAPID, envía y registra el resultado, y texto
mínimo en la pantalla bloqueada. Prueba con dispositivos reales.
