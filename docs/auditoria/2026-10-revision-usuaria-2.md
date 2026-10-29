# Segunda revisión de la usuaria — ayuda en el sistema, manual y entrega (28-10-2026)

- **Origen:** segunda ronda de ideas, observaciones y dudas de la usuaria, después de
  implementar toda la primera revisión (U1 a U21, F13). Nace de la indicación del monitor:
  «el sistema está bien; ahora hace falta un manual de uso», más una duda sobre cómo entregar
  el código y la base de datos a la institución.
- **Estado:** aprobado por la usuaria el 28-10-2026 (sección «Decisiones», al final), registrado en la Base v2.43 (N-187 a N-190, RF-AYU-01 a 04, F15) e **implementado por completo** en F15a–F15e (Base v2.44). Estado punto por punto al final. Cada decisión se registrará
  en la Base (N-187 en adelante, v2.43) en un commit y se implementará en subfases pequeñas
  (F15a, F15b…), cada una con su rama `fase-15x/tema`, su PR y su registro en `docs/avances/`.
- **Relación:** independiente de F12 (sin conexión) y F14 (IA), que siguen en espera. No
  toca reglas de negocio: todo lo propuesto es interfaz, contenido y documentación.
- **Cómo leerlo:** para cada punto, *qué pides*, *qué hace hoy* (comprobado en el código),
  *opinión y recomendación* (sincera, con dificultades), *dificultad* (baja, media, alta),
  *impacto* (capas que toca) y *preguntas*. Al final, una tabla resumen, los cruces y un orden
  sugerido por subfases.

Dificultad: **baja** = solo interfaz o un ajuste pequeño; **media** = interfaz + API o una
migración; **alta** = varias capas, reglas nuevas en la Base o riesgo de romper algo usado.

---

## V1 · Sección «Ayuda» con capítulos y botón «?» en cada pantalla

**Qué pides.** Que el manual de uso esté **dentro del sistema** (lo pidió el monitor), por
**capítulos**: si alguien solo tiene dudas sobre Horarios, lee ese capítulo y nada más. Un
icono «?» o «Ayuda» en cada ventana que explique esa ventana. Texto, y capturas solo en los
capítulos clave. Que sirva también a las familias para que entiendan cómo agregar a sus hijos.

**Qué hace hoy.** **Nada.** El frontend tiene unas 45 rutas (`frontend/src/App.tsx`) y
ninguna pantalla de ayuda, tutorial ni recorrido; no hay botón «?» en ningún sitio. La
documentación que existe es técnica (`docs/guias/`: instalación local, migraciones, pruebas;
`docs/operacion/`: puesta en marcha, Supabase, despliegue, familias, Web Push) y está pensada
para quien instala y mantiene, no para quien usa. La pantalla pública de ingreso
(`/ingresar`) solo enlaza a «Recuperar contraseña» y «Registrarse» (`/registro`). Las
dependencias del frontend son mínimas (React 19, react-router 8, lucide-react, supabase-js,
zxing): no hay nada para mostrar Markdown ni para recorridos guiados.

**Opinión.** De acuerdo, y es la pieza que conviene hacer **primero**: cumple con «el manual
está en el sistema», resuelve el caso de «solo quiero saber de Horarios» y es la base del
recorrido guiado (V2) y del PDF (V3). Propuesta concreta:

1. **Página `/ayuda`** con el índice de capítulos, agrupado como el menú (Inicio, Asistencia,
   Reportes, Comunidad educativa, Configuración, Mi familia) y **filtrado por rol**: el
   docente no ve capítulos de administrador; el apoderado solo ve los suyos. Entrada «Ayuda»
   al final del menú lateral.
2. **Un capítulo por pantalla** (o por grupo pequeño de pantallas afines), con la misma
   estructura: *para qué sirve*, *quién puede usarla*, *paso a paso*, *qué significa cada
   estado o mensaje*, *preguntas frecuentes*. Texto corto; **captura solo en las pantallas
   clave**, tomada de la pila e2e con **datos ficticios** (nunca de la nube).
3. **Botón «?»** en el encabezado de cada pantalla que abre **su** capítulo (en un panel
   lateral, sin salir de la pantalla; en el celular, a pantalla completa). En V2 ese mismo
   botón ofrece además «Recorrer esta pantalla».
4. **Ayuda pública para las familias**, sin sesión: enlace «¿Cómo me registro como
   apoderado?» en `/ingresar` y `/registro`, que abre los capítulos de familia (registrarse,
   agregar un hijo, qué pasa mientras el colegio revisa, activar avisos). La duda la tienen
   **antes** de tener cuenta.
5. **Los capítulos se escriben en Markdown dentro del repositorio** (`frontend/src/ayuda/` o
   similar) y se muestran en la aplicación. Así se versionan con el código (cambia la
   pantalla, cambia el capítulo en el mismo PR), Vitest puede comprobar que **toda ruta tiene
   capítulo** y el PDF (V3) sale del mismo texto. Para mostrarlos hay dos caminos: una
   dependencia pequeña de Markdown (lo más rápido) o un conversor propio mínimo (títulos,
   párrafos, listas, negritas, imágenes y enlaces: es todo lo que hace falta). Recomiendo
   la dependencia si pesa poco y se mantiene; lo decido al proponer el plan de F15a.

**Dificultad y mantenimiento (sincero).** Lo difícil no es el código sino **escribir y
mantener** ~40 capítulos. Por eso separo la estructura (F15a) de la redacción (F15b), y por
eso las capturas van solo en las clave: cada captura se desactualiza con cualquier cambio de
interfaz. Regla propuesta: **todo PR que cambie una pantalla actualiza su capítulo** (va en
`docs/BASE_MAESTRA.md` §14, convenciones).

- **Dificultad:** baja-media (estructura); la redacción es trabajo de contenido, no técnico.
- **Impacto:** solo frontend (rutas, componente de ayuda, botón «?», Markdown, Vitest y
  Playwright). Sin migración ni API. Nuevo requisito en la Base (grupo nuevo, por ejemplo
  `RF-AYU-01`: ayuda por capítulos y por pantalla, según el rol; `RF-AYU-02`: ayuda pública
  de familia) y convención de mantenimiento en §14.
- **Preguntas:** ya respondidas: texto con captura solo en las pantallas clave; familias
  incluidas. Queda por confirmar la **lista de pantallas clave** (sección V2).

## V2 · Recorrido guiado: general al entrar y por pantalla desde el «?»

**Qué pides.** Al entrar por primera vez, que la pantalla se oscurezca y unas ventanitas
señalen cada apartado del menú («Aquí está el resumen…», luego el siguiente y el siguiente),
de forma general. Y dentro de cada pantalla, que el «?» pueda explicar **esa** pantalla paso
a paso (cada caja, cada botón), con Siguiente y Cerrar; por ejemplo en Estudiantes, que diga
que se puede abrir un estudiante y seguir explicando en su ficha. Te preocupa que sea mucho.

**Qué hace hoy.** Nada. No hay recorridos ni «primer ingreso» (la aplicación no distingue si
una persona entra por primera vez). El frontend ya usa `localStorage` para preferencias del
equipo (la cámara elegida en el escáner, N-184, y la actividad de sesión en
`frontend/src/auth/actividad.ts`), así que «ya vio el recorrido» puede guardarse igual.

**Opinión.** De acuerdo con el modelo de **dos niveles**, que es el correcto, con cuatro
límites para que no se vuelva frágil ni interminable:

1. **Nivel 1, recorrido general por rol** (una vez, al primer ingreso; se puede volver a ver
   desde Ayuda). Enseña **dónde está cada cosa y por dónde empezar**, no cómo usar cada
   función. Pasos propuestos, según el menú real (`frontend/src/layouts/menu.ts`):
   - **Auxiliar (7):** Inicio y sus cajas · Escáner · Registro manual · Movimientos y
     Pendientes de salida · Cierre del día · Relación diaria y Solicitudes de apoderados ·
     Ayuda.
   - **Administrador (7, como lista de puesta en marcha, en el orden de la fase F de
     `docs/operacion/puesta-en-marcha.md`):** Configuración → Institución · Personal (invitar
     por correo) · Años y aulas, Calendario y Horarios · Asignaciones docentes · Importar
     nóminas · Carnets · Tareas automáticas y Ayuda. Quien es administrador y auxiliar ve
     primero el de administrador y luego el de auxiliar.
   - **Docente (4):** Inicio · Relación diaria y Estudiantes · Estadísticas e Incidencias ·
     Ayuda.
   - **Apoderado (5):** aquí verás la asistencia de tus hijos · «Agregar estudiante» (busca
     con el documento y envía la solicitud; el colegio la revisa) · mientras la revisan
     aparece pendiente · Avisos (activarlos; en Brave vienen apagados) · Ayuda.
2. **Nivel 2, recorrido por pantalla desde el «?»**, solo en las **pantallas clave**
   (confirmadas por la usuaria): **Inicio, Escáner, Registro manual, Movimientos, Cierre del
   día, Estudiantes, Ficha del estudiante, Importar nóminas, Solicitudes de apoderados y Mi
   familia**. En el resto, el «?» abre solo el capítulo. Si después falta alguna, se agrega:
   es incremental (cada recorrido ≈ una tarde de trabajo con su prueba).
3. **Sin encadenar pantallas.** «Haz clic en un estudiante y sigue en la ficha» obliga al
   recorrido a sobrevivir a la navegación y falla si la lista está vacía. En su lugar, el
   recorrido de Estudiantes termina con «Toca un estudiante para abrir su ficha; ahí tienes su
   propio ?», y la ficha tiene el suyo. Mismo resultado, sin fragilidad.
4. **Pasos pasivos, no «ahora haz clic».** El recorrido **señala y explica**; la persona
   avanza con Siguiente/Atrás/Cerrar. Un paso que espera un clic real se traba si el botón
   está deshabilitado o no hay datos. Única excepción: en el celular el recorrido abre el
   menú por sí mismo para poder señalarlo. Textos de 2–3 líneas; lo largo remite al capítulo.

**Cómo se hace.** Una capa oscura con un «agujero» sobre el elemento señalado y una cajita
con el texto. Cada paso apunta a un elemento con un atributo propio (`data-ayuda="escaner"`),
de modo que la prueba de Playwright comprueba que **todos los elementos de cada recorrido
existen para ese rol y tamaño de pantalla** (es lo que más se rompe con el tiempo). Puede ser
una biblioteca gratuita y pequeña (driver.js, unos 5 KB) o un componente propio; lo decido en
el plan de F15c, igual que el Markdown.

**«Ya lo vi».** Guardado en el navegador (`localStorage`, por rol): sin migración. Si la
persona cambia de celular lo ve otra vez, y no pasa nada (se cierra con un toque). Guardarlo
por usuario exigiría migración, RPC y pgTAP; no lo vale ahora y queda como mejora posible.

- **Dificultad:** media (general + clave); crece una tarde por cada pantalla que se sume.
- **Impacto:** solo frontend (componente de recorrido, atributos en las pantallas, textos,
  Vitest y Playwright por rol). Sin migración ni API. Requisito nuevo en la Base
  (`RF-AYU-03`).
- **Preguntas:** ninguna abierta (pantallas clave confirmadas el 28-10-2026).

## V3 · Manual en PDF para la entrega académica

**Qué pides.** El monitor pide además un manual de uso como documento. Decidido: **PDF**.

**Qué hace hoy.** No existe. `pandoc` no está instalado en el equipo (y la regla es no
instalar software global sin preguntar).

**Opinión.** Generarlo **desde los mismos capítulos de V1**, para que nunca haya dos
versiones del manual. La forma más simple y sin instalar nada: una página
**`/ayuda/manual`** que muestra todos los capítulos seguidos (portada con los datos de la
institución, índice, capítulos por rol) con una hoja de estilos de impresión, y un script que
la abre en el Chromium de Playwright (ya instalado para las pruebas e2e) y guarda el PDF
(`page.pdf()`). También se puede imprimir desde el navegador con «Guardar como PDF». Ventajas:
mismas capturas, mismo texto, cero herramientas nuevas; y se puede generar un PDF **por rol**
(por ejemplo, uno solo para las familias, para repartir).

El PDF **no se guarda en el repositorio** (se regenera cuando haga falta; evita archivos
binarios que cambian en cada PR). Si el monitor quisiera Word más adelante, el mismo
Markdown se convierte con `pandoc` en cualquier equipo que lo tenga.

- **Dificultad:** baja (una página de impresión y un script).
- **Impacto:** frontend (página de impresión) y un script en `frontend/scripts/` o
  `supabase/e2e/`. Sin migración ni API.
- **Preguntas:** ¿portada con el logo y los datos de la institución tomados de Configuración
  → Institución (con datos ficticios en la pila e2e) o una portada fija? Recomiendo la de
  Configuración: así el PDF definitivo sale del sistema instalado en la institución.

## V4 · Duda: cómo entregar el código y la base de datos a la institución (solo explicación)

**Qué preguntas.** El monitor dijo que debería haber «un apartado» para pasarle el código y
la base, que están en cuentas personales (Supabase, Render, Cloudflare, GitHub), y habló de
«anexar correos» y de «un administrador que se encarga de todo». No quedó claro si es posible.

**Qué hace hoy.** Ya está previsto y documentado:

- `docs/operacion/puesta-en-marcha.md` es la **lista maestra de entrega** (fases A–H con
  casillas): cuentas **a nombre de la institución o del CIST**, base nueva vacía y migrada
  (`supabase db push`), primer administrador (`primer-administrador.md`), API y sitio,
  familias, avisos, carga de datos como administrador, operación continua y **cierre del
  proyecto de prueba** (tiene datos reales de menores, Ley 29733).
- El código pasa con **GitHub → Settings → Transfer ownership** (conserva historial y CI).
- El **rol Administrador** del sistema (Base §5) «gobierna cuentas, configuración
  institucional, bloqueos y excepciones», invita al personal por correo y queda como
  responsable; siempre existe al menos uno activo (RF-ACC-01) y hay un procedimiento con el
  CIST si no quedara ninguno.

**Explicación.** «Un apartado donde se lo pases» = transferir la propiedad en cada servicio
(todos lo permiten). «Anexar correos» = registrar las cuentas con un **correo institucional**
para que el sistema no dependa de una persona. «El administrador que se encarga de todo» =
quien queda como dueño de las cuentas de infraestructura **y** como administrador dentro del
sistema (probablemente el profesor del CIST). Todo eso es exactamente lo que dice la guía.

**Recomendación.** **Instalación limpia, una sola vez**, cuando la institución entregue el
correo institucional: no transferir el proyecto de prueba (mezcla datos reales con pruebas y
todos sus secretos están ligados a cuentas personales) y **no hacer una instalación
intermedia** en otra cuenta personal o de una compañera (sería el mismo trabajo dos veces y
seguiría sin ser institucional). Mientras tanto, el proyecto de prueba sigue sirviendo para
desarrollar y para las pruebas de campo. Decidido el 28-10-2026: así se hará. **Sin cambios
en el código.** Se suma a «Pendientes de la usuaria»: pedir el correo institucional al
colegio o al CIST cuando corresponda.

---

## Resumen

| N.º | Tema | Recomendación | Dificultad | Se cruza con |
|---|---|---|---|---|
| V1 | Ayuda por capítulos, «?» por pantalla y ayuda pública de familia | **Sí**, primero | Baja-media (+ redacción) | V2, V3, §14 (convención) |
| V2 | Recorrido general por rol + por pantalla en las clave | **Sí**, con los cuatro límites | Media | V1, N-184 (preferencias en el equipo) |
| V3 | Manual PDF generado desde los capítulos | **Sí** (impresión + Chromium de Playwright, sin instalar nada) | Baja | V1 |
| V4 | Entrega del código y la base | **Explicado; sin cambios**: instalación limpia una vez, con correo institucional | — | `puesta-en-marcha.md` |

### Cruces

- **Con la Base:** no se toca ninguna regla de negocio ni ADR. Se agrega un grupo de requisitos
  de ayuda (`RF-AYU-01` a `03`), la convención «cada PR que cambia una pantalla actualiza su
  capítulo» (§14) y la fase **F15** en §15. Ningún punto contradice la Base.
- **Con RNF-12 (accesibilidad):** el panel de ayuda y el recorrido deben usarse con teclado
  (Esc cierra, Tab recorre, foco atrapado en la cajita) y no depender solo del color.
- **Con RNF-18 (plan gratuito):** sin efecto; todo es estático en el frontend.
- **Con las familias (F11):** los capítulos de familia y la ayuda pública deben coincidir con
  el borrador del aviso de privacidad (N-115) en lo que digan sobre datos.
- **Con el mantenimiento:** las capturas se toman de la pila e2e con datos ficticios y se
  guardan en el repositorio (PNG pequeños, solo las pantallas clave).

### Orden sugerido (por subfases pequeñas, a confirmar)

| Subfase | Contenido | Capas |
|---|---|---|
| **F15a** | Estructura: `/ayuda` con índice por rol, capítulos en Markdown, botón «?» con panel, entrada en el menú, ayuda pública en `/ingresar` y `/registro`; prueba de que toda ruta tiene capítulo; 3–4 capítulos de muestra | Frontend, Vitest, Playwright |
| **F15b** | Redacción de todos los capítulos (personal y familia) con capturas de las pantallas clave desde la pila e2e | Contenido (Markdown + PNG) |
| **F15c** | Recorrido general por rol al primer ingreso, «Ver el recorrido otra vez» en Ayuda, «ya lo vi» en el equipo | Frontend, Playwright por rol |
| **F15d** | Recorridos por pantalla en las 10 clave, dentro del «?» | Frontend, Playwright |
| **F15e** | Página `/ayuda/manual` para imprimir y script que genera el PDF (general y por rol) | Frontend + script |

F15a antes que F15b porque hace falta el contenedor para ver los capítulos mientras se
escriben. Antes de cada subfase se propone el plan por bloques y las dudas con recomendación.

## Decisiones de la usuaria (28-10-2026)

| Punto | Decisión |
|---|---|
| V1 | **Aprobado** (28-10-2026). Registrado como N-187, RF-AYU-01 y RF-AYU-02 |
| V2 | **Aprobado** (N-188, RF-AYU-03). Pantallas clave confirmadas (Inicio, Escáner, Registro manual, Movimientos, Cierre del día, Estudiantes, Ficha del estudiante, Importar nóminas, Solicitudes de apoderados, Mi familia); texto con captura solo en las clave; familias incluidas |
| V3 | **PDF** (no Word), con portada tomada de Configuración → Institución (N-189, RF-AYU-04) |
| V4 | Instalación limpia una sola vez, en cuentas institucionales; sin instalación intermedia (N-190) |
| Orden | **Aprobado**: F15a → F15b → F15c → F15d → F15e |

No quedan preguntas abiertas de esta revisión.

## Estado de la implementación

| Punto | Estado |
|---|---|
| V1 | **Hecho** en F15a y F15b (N-187): `/ayuda` por rol, «?» en cada pantalla, `/ayuda/familias` sin sesión, 39 capítulos completos y capturas de las 10 pantallas clave |
| V2 | **Hecho** en F15c y F15d (N-188): recorrido general por rol al primer ingreso («ya lo vi» en el equipo, «Ver el recorrido otra vez») y recorridos por pantalla en las 10 clave desde el «?» |
| V3 | **Hecho** en F15e (N-189): `/ayuda/manual` por perfil con portada de Configuración → Institución, «Imprimir o guardar como PDF» y script que genera los cinco PDF con el Chromium de Playwright |
| V4 | Explicado; sin cambios en el código |
