# Guía para probar el sistema en local

Para compañeros que revisan los PR y quieren probar la aplicación en su computadora.
Cada uno usa su **propia base de datos local** (Supabase dentro de Docker), con datos
**ficticios**, sin tocar la nube ni claves reales.

## 1. Instalar los programas (una sola vez)

| Programa | Versión | Para qué |
|---|---|---|
| **Git** | cualquiera reciente | Bajar el código |
| **Node.js** | **24** o superior (con npm) | Frontend y Supabase CLI |
| **uv** | reciente | Backend Python (si falta Python 3.13, uv lo descarga solo) |
| **Docker Desktop** (Windows/Mac) o Docker (Linux) | reciente | Base de datos local de Supabase |

- Node: <https://nodejs.org> (versión 24 LTS).
- uv en Windows (PowerShell):
  `powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"`.
  En Linux o Mac: `curl -LsSf https://astral.sh/uv/install.sh | sh`.
- Docker: después de instalarlo, **ábrelo** y espera a que diga que está en marcha
  (en Windows, con el motor WSL 2).

Comprobación: `git --version`, `node -v` (v24 o más), `uv --version` y `docker ps`
(sin error).

## 2. Bajar el código

El repositorio es privado: la autora debe agregarte como colaborador.

```bash
git clone https://github.com/sawita-09/asistencia-qr-alfonso-ugarte.git
cd asistencia-qr-alfonso-ugarte
git checkout <rama-a-probar>      # por ejemplo, fase-07/asistencia
```

## 3. Instalar las dependencias (una sola vez por rama)

```bash
# Raíz del proyecto (instala la Supabase CLI)
npm ci

# Backend
cd backend
uv sync
cd ..

# Frontend
cd frontend
npm ci
cd ..
```

## 4. Encender la base de datos

Con Docker en marcha, en la raíz del proyecto:

```bash
npm run db:start
```

- La primera vez tarda varios minutos (descarga imágenes).
- Al terminar muestra direcciones y claves. **Son las de demostración local, públicas
  y sin valor real.** Para volver a verlas: `npx supabase status`.
- Las migraciones se aplican solas.

## 5. Configurar los archivos `.env`

Copiar las plantillas:

```bash
# Linux o Mac
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

```powershell
# Windows (PowerShell)
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env.local
```

Completarlas con lo que mostró `npm run db:start`:

| Archivo | Variable | Valor |
|---|---|---|
| `backend/.env` | `SUPABASE_PUBLISHABLE_KEY` | *Publishable key* (`sb_publishable_…`) |
| `backend/.env` | `SUPABASE_SECRET_KEY` | *Secret key* (`sb_secret_…`). **No** la publicable |
| `frontend/.env.local` | `VITE_SUPABASE_PUBLISHABLE_KEY` | la misma *Publishable key* |

Las direcciones (`http://127.0.0.1:54321`, etc.) ya vienen bien. **Estos archivos
nunca se suben a git.**

## 6. Crear el primer administrador (una sola vez)

1. Abrir **Supabase Studio**: <http://127.0.0.1:54323>.
2. *Authentication* → *Users* → *Add user* → *Create new user*: correo ficticio
   (por ejemplo `admin@prueba.local`), contraseña y marcar **Auto Confirm User**.
3. Copiar el **UID** del usuario creado.
4. En Studio → *SQL Editor*, ejecutar:

   ```sql
   select app.crear_primer_administrador(
     '<UID-copiado>',
     'Nombre',
     'Apellido'
   );
   ```

Más detalle en [`docs/operacion/primer-administrador.md`](../operacion/primer-administrador.md).

## 7. Encender la aplicación (dos terminales)

**Terminal 1 — backend:**

```bash
cd backend
uv run uvicorn app.main:app --port 8000
```

**Terminal 2 — frontend:**

```bash
cd frontend
npm run dev
```

Abrir **<http://127.0.0.1:5173>** e iniciar sesión con el administrador del paso 6.
Usar `127.0.0.1` (no otra IP): así la cámara del escáner funciona sin HTTPS.

## 8. Qué probar (orden sugerido)

1. **Personal:** invitar a un auxiliar. En local el correo no sale a internet: llega a
   **Mailpit** (<http://127.0.0.1:54324>), donde se abre el enlace de activación.
2. **Organización:** crear el año escolar, las aulas, el calendario y el horario.
3. **Estudiantes:** registrar algunos a mano (datos **ficticios**).
4. **Carnets:** generar el PDF de un aula e imprimirlo o mostrarlo en otra pantalla.
5. **Asistencia** (con el auxiliar): escanear con la cámara, registro manual, salida,
   cierre del día y relación diaria.

Anotar lo que falle: pantalla, pasos, mensaje y una captura.

**No usar nóminas ni datos reales de estudiantes.** Para probar la importación de PDF,
pedir a la autora una nómina sintética.

## 9. Apagar al terminar

- Backend y frontend: `Ctrl + C` en cada terminal.
- Base de datos: `npm run db:stop` (los datos se conservan para la próxima vez).

Para volver: `npm run db:start` y el paso 7.

## Problemas frecuentes

| Síntoma | Causa y solución |
|---|---|
| `db:start` falla con error de Docker | Docker no está abierto o no terminó de arrancar |
| Puerto ocupado (54321, 8000, 5173) | Otro programa lo usa: cerrarlo, o `npm run db:stop` del otro proyecto Supabase |
| Invitar da `401 no_authorization` | En `SUPABASE_SECRET_KEY` se puso la publicable: usar la `sb_secret_…` |
| El backend avisa `configuracion_incompleta` | Falta completar `backend/.env` |
| La pantalla de acceso no tiene imagen de fondo | Normal: esa imagen no está en el repositorio a propósito |
| La cámara no abre | Dar permiso de cámara al navegador y entrar por `127.0.0.1:5173` |
