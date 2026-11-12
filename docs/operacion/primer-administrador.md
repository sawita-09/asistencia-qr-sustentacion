# Instalación: crear el primer administrador

Se hace **una sola vez**, al poner en marcha un entorno nuevo (local o en la nube).
Después, todo el personal se invita desde la aplicación (módulo Personal).

La función `app.crear_primer_administrador` solo puede ejecutarla el rol `postgres`
(consola de base de datos) y se niega si ya existe algún administrador. Queda auditada
como proceso del sistema `instalacion:primer_administrador`.

## Pasos

1. **Crear el usuario en Auth** con el correo de la persona responsable:
   - **Nube:** panel de Supabase → *Authentication* → *Users* → *Add user* →
     *Create new user*, con una contraseña temporal y *Auto Confirm User* marcado
     (después se cambia desde «¿Olvidaste tu contraseña?»). Es el camino recomendado.
   - Si se usó *Invite user*: el enlace del correo abre la página de inicio de sesión y
     no pide contraseña, porque el panel no indica la página de activación (las
     invitaciones que envía la aplicación sí). El enlace sigue sirviendo: copiarlo del
     correo y agregar `/activar` antes del signo `?`
     (`https://<sitio>/activar?token_hash=…&type=invite`), **después** del paso 3.
   - **Local:** Supabase Studio en `http://127.0.0.1:54323` → *Authentication* →
     *Add user*, o la API de administración con la clave secreta local.
2. **Copiar el id del usuario** (UUID) que muestra el panel.
3. **Ejecutar en la consola SQL** (panel de Supabase → *SQL Editor*, o `psql` local):

   ```sql
   select app.crear_primer_administrador(
     '<uuid-del-usuario>',
     '<Nombres>',
     '<Apellidos>'
   );
   ```

4. La persona **inicia sesión** en la aplicación. A partir de aquí invita al resto del
   personal desde el módulo Personal.

## Si se pierde el acceso de todos los administradores

No hay «puerta trasera» en la aplicación (Base Maestra §5). El profesor del CIST, con
acceso técnico a la base de datos y dejando un acta, puede:

- restablecer la contraseña del administrador desde el panel de Auth, o
- reactivar la cuenta: `update app.cuenta set estado = 'ACTIVA' where id = '<uuid>';`

Cualquier intervención directa debe registrarse en el acta, porque ocurre fuera de la
auditoría de la aplicación.
