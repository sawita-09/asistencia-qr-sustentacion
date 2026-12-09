# Pruebas de carga de la demostración (08 y 09-12-2026)

Pedido del profesor: ¿cuántas personas y cuántos dispositivos aguanta el sistema a la vez?
(RNF-07 se había retirado el 29-11, N-228, porque solo existía el piloto con datos reales.)

## Dónde y cómo

- **Contra la demostración de la sustentación** (`asistencia-qr-demo.pages.dev`, datos
  ficticios), nunca contra el piloto: el programa se niega con otro sitio.
- Mismos planes gratuitos que el piloto: Cloudflare Pages → Render Free (512 MB, una fracción de
  procesador, Virginia) → Supabase Free (São Paulo).
- Herramienta: **Locust 2.48** (`backend/scripts/carga/locustfile.py`, `uvx --from locust
  --with httpx locust -f …`), desde una PC en Nuevo Chimbote.
- Cada «persona» simulada es una cuenta del personal (administración, auxiliar y docente, por
  turnos) que abre **Inicio** (sus 10 a 14 consultas reales), **Estudiantes** y la
  **Asistencia del día** de un aula, con 3 a 8 s entre pantallas. Es **más exigente que una
  persona real**, que cambia de pantalla cada varios segundos o minutos. Solo lectura.
- Rondas de unos 5 minutos, sumando 2 a 5 personas por segundo.

## Resultados (personas abriendo el sistema)

| Personas a la vez | Consultas | Fallidas | Mediana | 95 % de las consultas en menos de | Más lenta | Consultas por segundo |
|---|---|---|---|---|---|---|
| 10 | 3 280 | **0** | 0,35 s | 0,60 s | 1,3 s | 7 a 10 |
| 25 | — (sin tabla) | **0** | ≈ 0,4 s | ≈ 0,7 s (un pico de 3 s) | ≈ 3 s | 15 a 22 |
| 50 | 7 937 | **0** | 0,87 s | 1,9 s | 5,7 s | 20 a 30 |
| 100 | 3 674 | **187 (5 %)** | 3,9 s | 11 s | 17 s | 15 a 20 |

- Los 187 fallos de la ronda de 100 son todos **«503 Service Unavailable»**: el servidor
  gratuito, saturado, rechaza consultas. Ninguno fue un error del sistema (datos mal o 500).
- **Límite del plan gratuito: unas 25 a 30 consultas por segundo.** Con 100 personas el servidor
  atiende *menos* consultas por segundo que con 50: está saturado.
- Al terminar la prueba, la API volvió a responder en 0,2 a 0,3 s: **se recupera sola**.

## Cómo leerlo

- Con **hasta 50 personas** usando el sistema a la vez y sin pausas largas, nada falla y casi
  todo responde en menos de 2 s (RNF-08 pide 2 s).
- El personal de la secundaria es mucho menor que eso, y no todos abren pantallas a la vez.
- Si algún día hace falta más, el límite es el plan gratuito de Render, no el diseño: un plan
  de pago o más instancias suben el tope sin cambiar el código.

## Escáneres a la vez (09-12-2026)

- Programa aparte: `backend/scripts/carga/escaner.py` (Locust). Cada usuario de Locust es un
  **dispositivo** (celular o laptop) que escanea carnets con la cuenta del auxiliar
  (`POST /api/v1/asistencia/ingresos/qr`), **una lectura cada 1,5 a 3 s** (apuntar la cámara y
  ver el resultado). Los carnets salen de una fila barajada de las 20 aulas (641 carnets: los
  648 estudiantes menos uno sin aula, los 5 carnets fijos del guion y uno ya usado); **1 de cada
  10 lecturas repite un carnet ya escaneado** (el estudiante pasa dos veces) y debe dar
  «DUPLICADO».
- **Sí registra ingresos** (ficticios) en la demo. Como eran las 15:40 y el QR solo se acepta de
  06:30 a 13:00, se creó una **excepción de horario solo para el 09-12** (ventana de QR hasta las
  21:00), como haría la administración un día especial.
- Rondas de 1 minuto (la de 20 dispositivos, 45 s).

| Dispositivos a la vez | Lecturas nuevas | Repetidas | Fallidas | Mediana | 95 % en menos de | Más lenta | Lecturas por segundo |
|---|---|---|---|---|---|---|---|
| 1 | 10 + 15 | 2 + 3 | **0** | 0,77 s | 1,4 a 6,2 s | 6,2 s | 0,2 a 0,3 |
| 3 | 39 | 6 | **0** | 0,93 s | 5,9 s | 6,0 s | 0,7 |
| 5 | 74 | 5 | **0** | 0,99 s | 3,7 s | 7,3 s | 1,0 |
| 10 | 152 | 16 | **0** | 0,90 s | 4,6 s | 7,0 s | 2,6 |
| 20 | 243 | 32 | 2 de red + 1 correcta | 0,75 s | 2,3 s | 10 s | 6,2 |

(La ronda de 1 dispositivo se hizo dos veces: la primera perdió parte del minuto preparando la
fila.)

- **Todas las repeticiones dieron «DUPLICADO»** (64 de 64): nadie quedó con dos ingresos.
- En la ronda de 20, el único «RECHAZADO» era un estudiante con **suspensión activa**: es lo que
  debe responder, no un fallo. Las otras 2 fueron cortes de la conexión («HTTP 0»).
- **Comprobación en la base al terminar:** 542 ingresos por QR del día, de **542 estudiantes
  distintos**, y **0 estudiantes con más de un ingreso**. Son 11 más que los que Locust contó
  como confirmados (531 con el de la prueba inicial): son lecturas que estaban **en camino
  cuando se detuvo cada ronda** (Locust las corta y no las cuenta) y los 2 cortes de red, que el
  servidor sí alcanzó a registrar. La base tiene más ingresos que los confirmados, no menos:
  ninguna lectura se perdió (se comparó el conteo, no lectura por lectura).
- Las lecturas más lentas (5 a 10 s) son esperas del servidor gratuito.

### Cómo leerlo

- **Con 20 dispositivos escaneando a la vez no se perdió ni se duplicó ningún ingreso**, con
  mediana por debajo de 1 s. A 6 lecturas por segundo, **650 estudiantes entran en menos de
  2 minutos**; con 1 dispositivo (una lectura cada ~2 s) tomarían unos 20 minutos.
- La secundaria usa 1 o 2 dispositivos en la puerta: hay margen de sobra. El tope sigue siendo
  el de las personas abriendo el sistema (≈ 25 a 30 consultas por segundo en total).

## Pendiente

- Pasar RNF-07 de «retirado» a «medido» en la Base (decisión de la usuaria).
