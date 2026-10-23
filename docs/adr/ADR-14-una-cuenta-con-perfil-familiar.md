# ADR-14: Una sola cuenta para quien es personal y apoderado

- **Estado:** aceptado
- **Fecha:** 2026-10-22
- **Fuente:** Base Maestra §5, N-117 y N-118
- **Sustituye a:** [ADR-12](ADR-12-cuentas-separadas.md)

## Contexto

ADR-12 obligaba a un docente, auxiliar o administrador que también es padre o madre a usar
una segunda cuenta con **otro correo**. En la práctica es poco realista: muchas familias tienen
un solo correo y apenas recuerdan una contraseña.

El riesgo que ADR-12 quería evitar era mezclar ámbitos. En este sistema cada RPC comprueba
su propio permiso: las del personal exigen un rol de personal y su ámbito (aula asignada, hoy,
tutoría), y las de familia exigirán el rol `APODERADO` **y** un vínculo aprobado. Tener ambos
roles no suma alcances: cada función mira solo el suyo.

## Decisión

1. Una persona tiene **una sola cuenta** (un correo y una contraseña). `APODERADO` es un rol que
   puede convivir con los roles de personal.
2. La cuenta conserva su tipo: `PERSONAL` si tiene algún rol de personal (con o sin
   `APODERADO`) y `FAMILIA` si solo es apoderado. Los datos del apoderado (documento, teléfono,
   aceptación del aviso de privacidad) van en un perfil aparte, unido a la cuenta.
3. Quien ya tiene cuenta del personal **no usa el registro público**: ingresa y agrega a su
   hijo desde «Mi familia». El registro público con un correo existente responde «Ya tienes
   una cuenta: ingresa y agrega a tu hijo desde *Mi familia*». Así nadie puede colgar
   solicitudes en la cuenta de otra persona.
4. **Nadie aprueba su propia solicitud de vínculo** (N-118).
5. Para una cuenta con ambos roles rige la regla de sesión del personal (una hora sin
   actividad).

## Consecuencias

- Las funciones del personal siguen exigiendo roles de personal; las de familia exigen
  `APODERADO` y vínculo. Ninguna función concede un ámbito por tener el otro rol, y las pruebas
  pgTAP lo comprueban con cuentas que tienen ambos.
- La interfaz del personal muestra «Mi familia» a quien tiene el rol `APODERADO`; una cuenta
  solo de familia ve únicamente la interfaz de familia.
- No cambia nada de las cuentas del personal ya creadas.
