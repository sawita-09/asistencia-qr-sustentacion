# Escáner QR

![Escáner en modo Ingreso con el horario de hoy y las últimas lecturas](/capturas/escaner.png)

Pantalla de ejemplo con datos ficticios.

## Para qué sirve

Registra el **ingreso** o la **salida** de cada estudiante leyendo el QR de su carnet, con la
cámara del equipo o con un lector USB. Es la pantalla del día a día en la puerta.

## Quién puede usarla

Administrador y auxiliar.

## Paso a paso

1. Elige el **modo**: **Ingreso** o **Salida**. Hasta que no eliges, no se registra nada. Un
   escaneo repetido nunca cambia el modo.
2. **Con cámara**: toca **Encender cámara** y acerca el carnet. Si el equipo tiene más de una,
   **Cambiar cámara** alterna entre trasera y frontal (se recuerda en ese equipo).
3. **Con lector USB**: solo apunta al carnet; el código entra como si se escribiera y termina
   con Enter. No hace falta encender la cámara.
4. Cada lectura muestra unos segundos el **resultado** (nombre, ID, aula y clasificación) y pasa
   a **Últimas lecturas**. No pide confirmar, para no frenar la fila.
5. Arriba, **Horario de hoy**: apertura, entrada, **puntual hasta** (entrada más tolerancia),
   **límite del QR** y salida. Es el horario general; un aula con horario especial puede
   diferir.

## Qué significa cada resultado

- **Puntual** o **Tardanza**: ingreso registrado con la hora del servidor.
- **Duplicado**: ese carnet ya tenía ingreso (o salida) hoy; no se crea otro.
- **Rechazado** (con motivo): fuera de la ventana del QR, suspensión activa, bloqueo
  administrativo o carnet revocado. Si corresponde, usa **Registro manual**.
- **Incierto**: no hubo respuesta de la red. **Vuelve a leer el carnet**: si ya se había
  registrado, saldrá como duplicado; nunca se crea dos veces.
- **«El código leído no es un carnet del sistema»**: es otro QR; revisa el carnet.

## Preguntas frecuentes

- **Pasó el límite del QR y llega un estudiante**: regístralo en **Registro manual**, eligiendo
  tú la clasificación.
- **La cámara no enciende**: revisa el permiso del navegador y que ninguna otra pestaña la use.
