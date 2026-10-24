# F11f — Arreglos de la revisión integral

- **Fecha:** 2026-10-24
- **Rama:** `fase-11f/correcciones-revision` (desde `revision/2026-10-integral`, que sale de
  `main` en `296df96`; incluye los informes de la revisión integral y de la usuaria)
- **Objetivo:** corregir los hallazgos aprobados de la
  [revisión integral](../auditoria/2026-10-revision-integral.md): R1, R2, R3, R4 y R7 (R5
  descartado, R6 pospuesto). Reglas precisadas: **N-167 a N-170** (Base v2.37).

## Qué se hizo

Cada arreglo en dos commits: primero la prueba que reproduce el fallo (roja) y luego la
corrección.

| Bloque | Hallazgo | Cambio |
|---|---|---|
| B0 · Base | — | N-167 (plazo de la sesión en el navegador), N-168 («aún sin registro»), N-169 (intentos del registro), N-170 (operaciones inciertas) |
| B1 | R4 | `20261112100000`: `api.operacion_resultado` acepta cualquier cuenta con sesión; cada una sigue viendo solo lo suyo |
| B2 | R2 | `20261112100100`: «aún sin registro» solo si ya se intentó enviar un aviso de ese día y el estudiante sigue con aula (`app.outbox_dia_avisado`) |
| B3 | R3 | `20261112100200`: «correo del personal» y «correo en uso» cuentan como intento fallido; pasado el tope, «límite alcanzado» |
| B4 | R1 (y R9) | `20261112100300`: la sesión informa `inactividad_segundos`; la API lo deja pasar (y también `apoderado`); el navegador cierra la sesión con ese plazo |
| B5 | R7 | `web-push.md` §2.1 en un subshell, con aviso de no repetirlo |
| B6 | R8 | La prueba Playwright de F11c ya no depende de la hora del día |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base efímera, desde cero) | lint sin avisos; **58 archivos, 1546 pgTAP** (+12: 07, 49, 52 y 54); concurrencia **10/10** |
| Backend | ruff, mypy, **222 pytest** (+1) |
| Frontend | oxlint, Prettier, tipos, **307 Vitest** (+4), build |
| Edge Function | sin cambios; fmt, lint y **23 pruebas** |
| Playwright | **39/39** con pila recién creada a las 02:45 de Lima, y la integración del despacho |
| Pruebas rojas | Las de R1, R2, R3 y R4 fallaron antes de cada corrección (salida en cada commit `test(…)`) |
| Mutaciones | R4: sin filtro por actor (3 fallos). R2: sin cada una de las dos condiciones (1 fallo cada una). R3: sin registrar el intento (2 fallos). R1: sin pasar el plazo desde el proveedor (1 fallo). Todas detectadas |

## Hallazgos durante la fase

- **R8:** la prueba de F11c fallaba de madrugada (horas fijas «futuras»); se corrigió.
- **R9:** la API descartaba `apoderado`; se corrigió junto con R1.

## Despliegue

Trae **4 migraciones** (`20261112100000` a `20261112100300`). Orden: respaldo,
`db push --dry-run` (solo esas cuatro), `db push` y **fusionar**. El orden es seguro: el
backend actual ignora el campo nuevo de la sesión y, sin él, el navegador nuevo usa una hora.
Al publicarse: las familias dejan de salir a la hora, nadie recibe correcciones «aún sin
registro» indebidas, el registro público cuenta los correos existentes y la familia puede
confirmar sus operaciones inciertas.

## Límites

- R5 descartado y R6 pospuesto (ver el informe).
- Un aviso purgado (más de 30 días) ya no cuenta como «avisado»: un cambio muy tardío de ese
  día no genera «aún sin registro».

## Siguiente fase

Según el orden aprobado en la [revisión de la usuaria](../auditoria/2026-10-revision-usuaria.md):
el **campo de fecha dd/mm/aaaa** en todo el sistema (U5-c), y luego Personal (U1 a U5).
