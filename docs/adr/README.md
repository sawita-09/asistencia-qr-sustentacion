# Registro de decisiones de arquitectura (ADR)

Cada decisión importante se registra en un archivo `ADR-NN-tema.md`. Una decisión no se edita para cambiarla: se crea un ADR nuevo que la sustituye y se marca la anterior como «sustituido por ADR-NN».

| ADR | Decisión |
|---|---|
| [ADR-01](ADR-01-proyecto-nuevo.md) | Proyecto nuevo con reutilización selectiva |
| [ADR-02](ADR-02-monolito-modular.md) | Monolito modular |
| [ADR-03](ADR-03-postgresql-autoridad.md) | PostgreSQL como autoridad de las reglas transaccionales |
| [ADR-04](ADR-04-identidad-del-actor.md) | Identidad del actor por el JWT del usuario |
| [ADR-05](ADR-05-esquema-privado.md) | Tablas en un esquema privado |
| [ADR-06](ADR-06-clasificacion-y-movimientos.md) | Clasificación diaria separada de los movimientos |
| [ADR-07](ADR-07-idempotencia.md) | Idempotencia durable |
| [ADR-08](ADR-08-cierre-mensual-versionado.md) | Cierre mensual con instantánea versionada |
| [ADR-09](ADR-09-tareas-con-pg-cron.md) | Tareas programadas con pg_cron |
| [ADR-10](ADR-10-canales-como-adaptadores.md) | Canales de notificación como adaptadores |
| [ADR-11](ADR-11-migraciones-y-pgtap.md) | Migraciones con Supabase CLI y pruebas pgTAP |
| [ADR-12](ADR-12-cuentas-separadas.md) | Cuentas separadas para personal y familia (**sustituido por ADR-14**) |
| [ADR-13](ADR-13-validacion-de-formularios.md) | Validación de formularios en el cliente (**propuesto**) |
| [ADR-14](ADR-14-una-cuenta-con-perfil-familiar.md) | Una sola cuenta para quien es personal y apoderado |
| [ADR-15](ADR-15-cola-local-del-escaner.md) | Cola local del escáner sin conexión |
| [ADR-16](ADR-16-arranque-sin-red.md) | Arranque de la aplicación sin red (amplía ADR-15) |
| [ADR-17](ADR-17-deteccion-de-patrones-de-asistencia.md) | Detección de patrones de asistencia dentro de PostgreSQL (F14, IA) |
| [ADR-18](ADR-18-asistente-de-consultas.md) | Asistente de consultas con un modelo externo que solo recibe la frase (F17, IA; en pausa) |
| [ADR-19](ADR-19-patrones-de-asistencia.md) | Patrones de asistencia como tipos nuevos de alerta (F18, IA; solo demostración) |
| [ADR-20](ADR-20-prediccion-del-riesgo.md) | Predicción del riesgo de inasistencia con un modelo explicable entrenado fuera (F19, IA; solo demostración, datos simulados) |
