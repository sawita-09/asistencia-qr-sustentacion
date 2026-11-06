# F16b — Revisión completa antes de la demostración al director (W2 a W12)

- **Fecha:** 2026-11-05
- **Rama:** `fase-16/w2-demo` (desde `main` en `5a8f0e2`, con F14 fusionada); **fusionada el 06-11-2026 (PR #40, CI verde)**
- **Objetivo:** dejar el sistema listo para enseñárselo **completo** al director el martes
  10-11-2026 (`PROMPT_DEMO_DIRECTOR.md` y `DEMO_DIRECTOR.md`, fuera del repositorio). Se recorrieron
  todas las pantallas de los cinco perfiles en la pila e2e recién creada y se arregló lo que el
  director notaría; cada punto está en `docs/auditoria/2026-11-revision-usuaria-3.md` (W2 a W12).

## Qué se hizo

| Bloque | Contenido |
|---|---|
| W2 · Despliegue | El trabajo «Mantener activo» falló el 04 y el 05-11 con 429: la **Cloudflare de Render** responde a la función de Pages con un desafío («Just a moment…», `cf-mitigated: challenge`, `cZone: <servicio>.onrender.com`) y el proxy lo devolvía tal cual; mientras dura, el sitio no carga datos. `frontend/despliegue/proxy.ts` reintenta hasta tres veces y, si persiste, responde `api_no_disponible` (502); el trabajo llama a Render directamente (`URL_API`, con `URL_SITIO` de respaldo); `despliegue.md` documenta el problema conocido y el ping fiable externo (GitHub ejecuta 2 o 3 de los 60 trabajos programados al día); Base v2.50 (§12.1) |
| W3 a W10 · Interfaz | Fechas de instantes en hora de Lima (carnets, institución, ficha); Inicio distingue el día lectivo sin registros del día sin clases y calcula «sin registrar» con los matriculados; pie de la familia con su plazo real (7 días); historial de alertas sin punto doble; «Quien no terminó el día»; «cuando ya pasó la hora de entrada más la tolerancia»; «I. E. N.º 88021 «Alfonso Ugarte»» y «Nuevo Chimbote» en las pantallas públicas; la cifra de la leyenda de la dona no se parte |
| W5 · Plurales | Ayudante `src/lib/plural.ts` y plurales correctos en los 54 textos con «(s)» de 28 archivos (con concordancia del verbo); pruebas de Vitest y e2e ajustadas; capítulos de Cierre del día y Cierre mensual; 4 capturas de la ayuda regeneradas |
| W12 · Datos de demostración | `supabase/demo/`: `semilla_demo.sql` (ficticia y realista: 5 aulas, ~100 estudiantes, año con feriados, horario real y versión para el día de la demo, historia cerrada día por día, meses cerrados salvo el último en 1.º, justificaciones, regularización, suspensión, salida temporal, permanencia, incidencia, familia aprobada, alertas calculadas), `entorno_demo.sh` (reutiliza la pila e2e: `SEMILLA`, `DOMINIO_CORREO`, `NOMINA_PY`, `FECHA_DEMO`, `HORA_DEMO`) y `nomina_demo.py`. El script e2e detiene la API y el `vite preview` de la otra carpeta (comparten puertos) |
| Guion y lista del día | `DEMO_DIRECTOR.md` (fuera del repositorio): 9 bloques con pantalla, qué hacer, qué decir, datos previos y tiempo; preguntas probables del director; plan B por paso; anexos con los datos de la semilla y la preparación en orden; lista de comprobación del martes. Decidido: demo **en local** con la nube de respaldo |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL | Sin migraciones nuevas (la semilla de demo no es una migración) |
| Backend | Sin cambios |
| Frontend | oxlint, Prettier, tipos, **552 Vitest** (+10 desde F14: proxy, fechas, Inicio, pie de la familia, plurales), build |
| Playwright | **79/79** con pila recién creada (6,1 min; +2 desde F14: la e2e de alertas y la del registro manual en horario ya contaban; las e2e con plurales ajustadas por W5 pasaron) |
| Pruebas rojas | Vitest: el reintento del proxy, las fechas en Lima, Inicio sin registros, el pie de la familia y el punto doble fallaron antes de cada implementación; el ayudante de plurales con singular y plural invertidos (3/3 fallan) |
| Semilla de demo | Creada dos veces desde cero con `entorno_demo.sh` (11 s la siembra; 3 a 4 min con la compilación); recorrido de capturas de las pantallas clave sin errores de consola |

## Lecciones

- La página del desafío de Cloudflare dice de qué zona es (`cZone`): fue lo que distinguió a
  Render de Pages. Un `fetch` nunca puede resolver un desafío; hay que convertirlo en un error de
  la API o evitar el salto.
- Los trabajos programados de GitHub en un repositorio privado con poca actividad se ejecutan con
  horas de retraso y la mayoría se omite: no sirven como *keep-alive*.
- Las RPC toman un bloqueo consultivo por estudiante y día que dura hasta el commit: una semilla
  grande debe confirmar por día. Y `time + interval` da la vuelta a medianoche: acotar como
  intervalos desde las 00:00.
- Dos pilas que comparten puertos desde carpetas distintas: hay que detener los procesos por
  puerto, no solo por el `pid` guardado, o se sirve la compilación vieja.
- `pendientes` en las estadísticas son presencias sin hora (RF-COR-03), no «sin registrar».

## Límites y pendientes

- La opción C de W2 (el navegador llama a Render directamente con CORS, o dominio propio) queda
  como alternativa si el desafío se repite con frecuencia.
- Después de la demo (W3 a W11, «después»): la ficha del estudiante para el docente, el aviso al
  caer en una ruta prohibida, la identidad en las cabeceras.
- `URL_API` creada en GitHub el 06-11 y «Mantener activo» ejecutado a mano con éxito contra Render.
  Pendiente de la usuaria: el ping externo (cron-job.org o UptimeRobot) y el ensayo del guion el
  lunes 9. Comprobado el 06-11: el desafío de Cloudflare de Render aparece mientras la API duerme
  y desaparece al despertarla (`despliegue.md`, «Problemas conocidos»).
