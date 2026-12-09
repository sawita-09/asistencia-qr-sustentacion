# Pruebas de carga de la demostración (08-12-2026)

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

## Falta

- **Escáneres a la vez** (marcaciones por segundo, sin pérdidas ni duplicados): necesita un día
  de clases y un programa aparte, porque sí registra datos en la demo.
