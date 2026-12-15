# Escáner QR

![Escáner en modo Ingreso con el horario de hoy y las últimas lecturas](/capturas/escaner.png)

Pantalla de ejemplo con datos ficticios.

## Para qué sirve

Registra el **ingreso** o la **salida** de cada estudiante leyendo el QR de su carnet, con la
cámara del equipo o con un lector USB. Es la pantalla del día a día en la puerta.

## Quién puede usarla

Administrador y auxiliar.

## Paso a paso

1. Paso **1**, elige el **modo**: **Ingreso** o **Salida**. Hasta que no eliges, no se registra nada. Un
   escaneo repetido nunca cambia el modo.
2. Paso **2**, **con cámara**: toca **Encender cámara** y acerca el carnet. Si el equipo tiene más de una,
   **Cambiar cámara** alterna entre trasera y frontal (se recuerda en ese equipo).
3. **Con lector USB**: solo apunta al carnet; el código entra como si se escribiera y termina
   con Enter. No hace falta encender la cámara.
4. Cada lectura muestra unos segundos el **resultado** (nombre, N.º de carnet, aula y clasificación) y pasa
   a **Últimas lecturas**, en el recuadro **Lecturas** (arriba dice cuántas van; **Limpiar** las
   quita de la pantalla, no del registro). No pide confirmar, para no frenar la fila.
5. Arriba, el **Horario general** de hoy: apertura, entrada, **puntual hasta** (entrada más tolerancia),
   **límite del QR** y salida. Es el horario general; un aula con horario especial puede
   diferir.

## Qué significa cada resultado

- **Puntual** o **Tardanza**: ingreso registrado con la hora del servidor.
- **Duplicado**: ese carnet ya tenía ingreso (o salida) hoy; no se crea otro.
- **Rechazado** (con motivo): fuera de la ventana del QR, suspensión activa, bloqueo
  administrativo o carnet revocado. Si corresponde, usa **Registro manual**.
- **Guardado sin conexión** (en **azul**, «Pendiente de enviar»): no hubo respuesta del servidor o no hay conexión. No es un error: sigue escaneando. La lectura se
  guarda en **este equipo** con la hora en que la leíste y **todavía no está registrada**. Se
  envía sola cuando vuelve la red (o con **Enviar ahora**); no se duplica.
- **Registrado sin conexión**: una lectura de la cola ya llegó al servidor. Se clasificó con la
  hora del equipo y queda marcada así en la relación diaria y en Corregir asistencia.
- **«El código leído no es un carnet del sistema»**: es otro QR; revisa el carnet.

## Lecturas rechazadas y lecturas sin enviar

- Si el sistema **no aceptó** una lectura, queda en el recuadro rojo **Lecturas rechazadas**,
  con el motivo. Ese estudiante **no quedó registrado**: regístralo en **Registro manual** y
  pulsa **Descartar**. Si ya se arregló la causa (por ejemplo, se quitó un bloqueo), pulsa
  **Reintentar**.
- Si el motivo es que **la hora del equipo no era correcta**, no hay «Reintentar»: si el
  estudiante sí llegó o salió, regístralo en **Registro manual** y descarta la lectura.
- Si quedan lecturas **sin enviar** o **rechazadas** y estás en otra pantalla, arriba aparece un
  aviso con **Abrir el escáner**. Las lecturas pendientes se envían solas desde cualquier
  pantalla cuando vuelve la red.

## Preguntas frecuentes

- **Se cayó la red, ¿sigo escaneando?** Sí. Arriba aparece «Sin conexión» y cuántas lecturas
  esperan. Si el reloj del equipo está mal (otro día o adelantado), el servidor rechaza esas
  lecturas: regístralas en **Registro manual**. Lo que no llegó a enviarse el mismo día aparece
  como «vencido»: cárgalo a mano y descártalo.
- **Sin red, ¿puedo recargar o volver a abrir el sistema?** Sí, en un equipo donde ya ingresaste
  con red: se abre solo el escáner, con el aviso «Sin conexión»; las demás pantallas dicen
  «Necesita conexión». Vale mientras no pase **ocho horas sin usar el equipo**; después hay que
  ingresar, y para eso hace falta red. Al volver la red todo vuelve a la normalidad solo. Si para
  entonces la sesión ya venció, ingresa de nuevo: las lecturas pendientes se envían con tu cuenta.
- **Cerré sesión sin red, ¿quedó cerrada?** En el equipo, sí. En el servidor se termina de cerrar
  apenas vuelve la red, antes de que nadie más ingrese.

- **Pasó el límite del QR y llega un estudiante**: regístralo en **Registro manual**, eligiendo
  tú la clasificación.
- **La cámara no enciende**: revisa el permiso del navegador y que ninguna otra pestaña la use.
