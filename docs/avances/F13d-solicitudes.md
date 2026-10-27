# F13d — Solicitudes de apoderados: aviso, cajas y filtro por aula

- **Fecha:** 2026-10-27
- **Rama:** `fase-13d/solicitudes` (desde `main` en `5aaab22`, con F13c completa)
- **Objetivo:** U6 y U8 de la [revisión de la usuaria](../auditoria/2026-10-revision-usuaria.md):
  enterarse cuando llega una solicitud de apoderado, repartirse el trabajo por aula y ver de un
  vistazo cuántas hay en cada estado. Reglas: **N-181** y **N-182** (Base v2.41). Sin IA.

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B0 · Base | N-181 (aviso por solicitud al llegar; sin avisos hacia atrás), N-182 (filtro por aula y cinco cajas) |
| B1 · Base de datos (`20261118100000`) | Disparador `app.avisar_solicitud_apoderado` en `vinculo_apoderado`: al insertarse una solicitud pendiente, un aviso interno «Nueva solicitud de apoderado: *estudiante* (aula)» al administrador y a cada auxiliar activo, con la solicitud como referencia (la clave única evita duplicados). `api.vinculos_listar` con `p_aula_id` (al final) y `conteos` por estado de toda la institución |
| B2 · API | `GET /vinculos?aula_id=` y `conteos` en la respuesta |
| B3 · Interfaz | En la bandeja: cinco cajas (**Pendientes, Aprobadas, Rechazadas, Revocadas, Retiradas**) que al tocarse filtran, limpian la búsqueda y vuelven a la primera página; filtro **Aula**. En la campana, el aviso de solicitud nueva es un enlace a la solicitud |
| B4 · Playwright | `e2e/solicitudes-aviso.spec.ts`: una familia se registra y activa; el auxiliar ve el aviso, lo abre, y en la bandeja las cajas cuentan y el aula filtra |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base efímera, desde cero) | lint sin avisos; **64 archivos, 1673 pgTAP** (nueva: 63 con 17); concurrencia 12/12 (sin cambios) |
| Backend | ruff, mypy, **235 pytest** (la prueba de la bandeja se amplió) |
| Frontend | oxlint, Prettier, tipos, **359 Vitest** (+2), build |
| Edge Function | sin cambios |
| Playwright | **52/52** con pila recién creada (+1), y la integración del despacho |
| Pruebas rojas | Las de B1, B2 y B3 fallaron antes de cada implementación |
| Mutaciones | SQL: avisa a cuentas desactivadas, avisa al docente, sin filtro por aula, conteo fijo, sin aviso. Backend: sin el aula. Frontend: la caja no limpia la búsqueda, el aula no filtra, cajas con el total filtrado, aviso sin enlace. Playwright: aviso sin enlace. Todas detectadas |

## Hallazgos

- El aviso nace de un **disparador** y no de un cambio en `api.familia_solicitar_vinculo`: esa RPC
  es grande, y así las solicitudes anteriores al cambio no generan avisos (N-181). La prueba 51
  inserta solicitudes directamente y también dispara avisos: no afecta a sus aserciones.
- Una solicitud aprobada exige `aprobado_por`, `aprobado_en` y `verificacion`, no solo
  `resuelto_por`: el ayudante de la prueba lo imita.
- pgTAP suelto en la base efímera volvió a dar un falso fallo de auditoría (prueba 28): la batería
  aislada lo descarta.

## Despliegue

Trae **1 migración** (`20261118100000`). Orden: respaldo, `db push --dry-run` (solo esa),
`db push` y **fusionar**. La firma de `api.vinculos_listar` cambia: entre el `db push` y el backend
nuevo, la bandeja de solicitudes da error unos minutos. Desde el `db push`, cada solicitud nueva
avisa en la campana aunque la interfaz vieja todavía no la enlace.

## Límites

- El aviso llega a quienes eran administradores o auxiliares activos **cuando llegó** la
  solicitud; quien entre después la ve en la bandeja y en el contador del menú.
- El filtro por aula usa el aula con la que coincidió la solicitud (N-182); si el estudiante
  cambió de aula después, el detalle lo avisa (N-127).

## Siguiente fase

Plan F13 (Base §15): **operación diaria** (U10 Excel por hojas, U16 cierre con casillas, U18
Movimientos, U20 cámara y horarios en el escáner).
