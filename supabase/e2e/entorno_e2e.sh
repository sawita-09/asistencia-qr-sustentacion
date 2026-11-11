#!/usr/bin/env bash
# Pila COMPLETA y efímera para las pruebas de punta a punta (Playwright): Supabase
# (PostgreSQL + Auth + API de datos + correo capturado), la API FastAPI y el
# frontend, todo con datos FICTICIOS y separado de la base local de demostración
# (`npm run db:start`) y de la base efímera de la batería SQL.
#
# Uso:   bash supabase/e2e/entorno_e2e.sh            # levanta, siembra y deja todo arriba
#        DETENER=1 bash supabase/e2e/entorno_e2e.sh  # además lo apaga al terminar
#        bash supabase/e2e/entorno_e2e.sh apagar     # solo apaga
# Variables opcionales (las usa supabase/demo/entorno_demo.sh): SEMILLA (archivo SQL),
# NOMINA_PY (generador de la nómina PDF), DOMINIO_CORREO (correos de las cuentas, e2e.local),
# TRABAJO (directorio), FECHA_DEMO y HORA_DEMO (solo las lee la semilla de demostración).
# Después: cd frontend && npm run test:e2e   (lee /tmp/asistencia-qr-e2e/entorno.env)
# Requiere Docker, la Supabase CLI fijada en package.json, Node y uv. No hace falta psql ni
# Python en el equipo: psql se ejecuta dentro del contenedor de la base y el JSON lo lee Node
# (así corre también en Windows desde Git Bash, con Docker Desktop encendido).
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
TRABAJO="${TRABAJO:-/tmp/asistencia-qr-e2e}"
SEMILLA="${SEMILLA:-$RAIZ/supabase/e2e/semilla.sql}"
NOMINA_PY="${NOMINA_PY:-$RAIZ/supabase/e2e/nomina.py}"
DOMINIO="${DOMINIO_CORREO:-e2e.local}"
PUERTO_API=54361
PUERTO_DB=54362
PUERTO_CORREO=54364
PUERTO_BACKEND=8010
PUERTO_FRONTEND=5174
DB_URL="postgresql://postgres:postgres@127.0.0.1:$PUERTO_DB/postgres"
cd "$RAIZ"
cli() { npx --no-install supabase --workdir "$TRABAJO" "$@"; }
# psql del contenedor de la base (misma versión que el servidor; no depende del equipo).
psql_e2e() {
  docker exec -i -e PGPASSWORD=postgres supabase_db_asistencia-qr-e2e \
    psql -X -U postgres -d postgres -h 127.0.0.1 "$@"
}
# Valor de un campo de un JSON leído por la entrada estándar (vacío si no existe).
json_campo() {
  node -e 'let d = ""; process.stdin.on("data", (c) => (d += c)).on("end", () => {
    const v = JSON.parse(d)[process.argv[1]]; process.stdout.write((v ?? "") + "\n") })' "$1"
}

detener_procesos() {
  for nombre in backend frontend; do
    if [[ -f "$TRABAJO/$nombre.pid" ]]; then
      pkill -TERM -P "$(cat "$TRABAJO/$nombre.pid")" 2>/dev/null || true
      kill "$(cat "$TRABAJO/$nombre.pid")" 2>/dev/null || true
      rm -f "$TRABAJO/$nombre.pid"
    fi
  done
  # La pila e2e y la de demostración usan los mismos puertos desde carpetas distintas: si quedó
  # una API o un `vite preview` de la otra, seguiría respondiendo con la compilación vieja.
  pkill -f "uvicorn app.main:app --host 127.0.0.1 --port $PUERTO_BACKEND" 2>/dev/null || true
  pkill -f "vite preview --outDir /tmp/asistencia-qr-" 2>/dev/null || true
}
apagar() {
  detener_procesos
  if [[ -d "$TRABAJO/supabase" ]]; then cli stop --no-backup >/dev/null 2>&1 || true; fi
  echo "== Entorno de punta a punta apagado"
}
if [[ "${1:-}" == "apagar" ]]; then apagar; exit 0; fi
# Procesos de una ejecución anterior (la pila de Supabase se reutiliza y se reinicia).
detener_procesos

mkdir -p "$TRABAJO/supabase"
for carpeta in migrations templates; do
  rm -rf "${TRABAJO:?}/supabase/$carpeta"
  cp -r "$RAIZ/supabase/$carpeta" "$TRABAJO/supabase/$carpeta"
done
# Misma configuración que el proyecto, con otro identificador, otros puertos, el
# correo capturado (Mailpit, nunca sale un correo real) y sin servicios que las
# pruebas no usan.
awk -v puerto_api="$PUERTO_API" -v puerto_db="$PUERTO_DB" -v puerto_correo="$PUERTO_CORREO" -v puerto_frontend="$PUERTO_FRONTEND" '
  /^\[/ { seccion = $0 }
  /^project_id = / { print "project_id = \"asistencia-qr-e2e\""; next }
  seccion == "[api]"          && /^port = /        { print "port = " puerto_api; next }
  seccion == "[db]"           && /^port = /        { print "port = " puerto_db; next }
  seccion == "[db]"           && /^shadow_port = / { print "shadow_port = 54360"; next }
  seccion == "[db.pooler]"    && /^port = /        { print "port = 54369"; next }
  seccion == "[studio]"       && /^port = /        { print "port = 54363"; next }
  seccion == "[local_smtp]"   && /^port = /        { print "port = " puerto_correo; next }
  seccion == "[analytics]"    && /^port = /        { print "port = 54367"; next }
  seccion == "[edge_runtime]" && /^inspector_port = / { print "inspector_port = 54368"; next }
  (seccion == "[studio]" || seccion == "[analytics]" || seccion == "[edge_runtime]") && /^enabled = true/ { print "enabled = false"; next }
  seccion == "[auth]" && /^site_url = / { print "site_url = \"http://127.0.0.1:" puerto_frontend "\""; next }
  seccion == "[auth]" && /^additional_redirect_urls = / { print "additional_redirect_urls = [\"http://127.0.0.1:" puerto_frontend "/**\"]"; next }
  { print }
' "$RAIZ/supabase/config.toml" > "$TRABAJO/supabase/config.toml"

echo "== Supabase de punta a punta (API $PUERTO_API, base $PUERTO_DB, correo $PUERTO_CORREO; directorio $TRABAJO)"
if docker ps --format '{{.Names}}' | grep -q '^supabase_db_asistencia-qr-e2e$'; then
  cli db reset --local >/dev/null
else
  cli start >/dev/null
fi
ESTADO="$(cli status -o json)"
leer() { printf '%s' "$ESTADO" | json_campo "$1"; }
PUBLICABLE="$(leer PUBLISHABLE_KEY)"; [[ -n "$PUBLICABLE" ]] || PUBLICABLE="$(leer ANON_KEY)"
SECRETA="$(leer SECRET_KEY)"; [[ -n "$SECRETA" ]] || SECRETA="$(leer SERVICE_ROLE_KEY)"
if [[ -z "$PUBLICABLE" || -z "$SECRETA" ]]; then
  echo "No se pudieron leer las claves de demostración de la pila (supabase status)."; exit 1
fi

echo "== Datos ficticios"
# Usuarios de Auth con contraseña (el correo capturado no se usa aquí).
crear_usuario() {  # $1 correo, $2 contraseña → id
  curl -sS -X POST "http://127.0.0.1:$PUERTO_API/auth/v1/admin/users" \
    -H "apikey: $SECRETA" -H "Authorization: Bearer $SECRETA" -H "Content-Type: application/json" \
    -d "{\"email\": \"$1\", \"password\": \"$2\", \"email_confirm\": true}" \
    | json_campo id
}
ADMIN_ID="$(crear_usuario "admin@$DOMINIO" 'AdminE2E2026')"
[[ -n "$ADMIN_ID" ]] || { echo "Auth no devolvió el id del usuario admin (¿la pila no terminó de arrancar?)"; exit 1; }
AUX_ID="$(crear_usuario "auxiliar@$DOMINIO" 'AuxiliarE2E2026')"
DOC_ID="$(crear_usuario "docente@$DOMINIO" 'DocenteE2E2026')"
# Usuario de Auth sin cuenta en el sistema: la API debe negarle todo.
crear_usuario "sincuenta@$DOMINIO" 'SinCuentaE2E2026' >/dev/null
# Cuenta de familia: solo la usa la semilla de demostración (la e2e la ignora).
FAM_ID="$(crear_usuario "familia@$DOMINIO" 'FamiliaE2E2026')"
E2E_TOKEN_QR="E2EQRTOKENABCDEFGHJKLMN01"
E2E_TOKEN_QR_2="E2EQRTOKENPQRSTUVWXYZ2345"
E2E_TOKEN_QR_3="E2EQRTOKENSINREDSOFIA0003"
E2E_TOKEN_QR_4="E2EQRTOKENSINREDTOMAS0004"
E2E_TOKEN_QR_5="E2EQRTOKENSINREDLUCIA0005"
psql_e2e -q -v ON_ERROR_STOP=1 -At \
  -v admin="$ADMIN_ID" -v aux="$AUX_ID" -v doc="$DOC_ID" -v fam="$FAM_ID" -v token_qr="$E2E_TOKEN_QR" -v token_qr_2="$E2E_TOKEN_QR_2" \
  -v token_qr_3="$E2E_TOKEN_QR_3" -v token_qr_4="$E2E_TOKEN_QR_4" -v token_qr_5="$E2E_TOKEN_QR_5" \
  -v fecha_demo="${FECHA_DEMO:-}" -v hora_demo="${HORA_DEMO:-}" \
  -f - < "$SEMILLA"

# Nómina PDF sintética (datos ficticios) para la importación: 1.º B del año actual,
# dos estudiantes nuevos y uno que ya está en el aula (sale DUPLICADA).
(cd "$RAIZ/backend" && uv run --quiet python "$NOMINA_PY" "$TRABAJO/nomina_1B.pdf")

# Tras `db reset` sobre una pila ya levantada, la API de datos (PostgREST) puede
# seguir un momento sin ver las funciones nuevas (PGRST202). Se le pide recargar y
# se espera a que su registro informe todas las funciones del esquema `api`.
echo "== Caché de la API de datos"
ESPERADAS="$(psql_e2e -At -c "select count(distinct p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'api'")"
DESDE="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
psql_e2e -q -At -c "notify pgrst, 'reload schema'"
for intento in $(seq 1 30); do
  VISTAS="$(docker logs --since "$DESDE" supabase_rest_asistencia-qr-e2e 2>&1 \
    | grep -oE '[0-9]+ RPCs' | tail -1 | cut -d' ' -f1 || true)"
  if [[ -n "$VISTAS" && "$VISTAS" -ge "$ESPERADAS" ]]; then break; fi
  sleep 1
  if [[ "$intento" == "30" ]]; then echo "La API de datos no cargó las $ESPERADAS funciones de api (vio: ${VISTAS:-ninguna})"; exit 1; fi
done

echo "== API (puerto $PUERTO_BACKEND)"
# Clave pública VAPID ficticia: en Playwright la suscripción del navegador se simula (F11e).
(
  cd "$RAIZ/backend"
  APP_ENV=test SUPABASE_URL="http://127.0.0.1:$PUERTO_API" SUPABASE_PUBLISHABLE_KEY="$PUBLICABLE" \
  SUPABASE_SECRET_KEY="$SECRETA" FRONTEND_URL="http://127.0.0.1:$PUERTO_FRONTEND" LOG_LEVEL=WARNING \
  VAPID_PUBLIC_KEY="BE2E$(printf 'A%.0s' $(seq 1 83))" \
  nohup uv run uvicorn app.main:app --host 127.0.0.1 --port "$PUERTO_BACKEND" > "$TRABAJO/backend.log" 2>&1 &
  echo $! > "$TRABAJO/backend.pid"
)
echo "== Frontend (puerto $PUERTO_FRONTEND)"
(
  cd "$RAIZ/frontend"
  # Compilación de producción (como en el hosting), servida con `vite preview` y el
  # reenvío de /api al backend de prueba.
  VITE_SUPABASE_URL="http://127.0.0.1:$PUERTO_API" VITE_SUPABASE_PUBLISHABLE_KEY="$PUBLICABLE" \
  npx vite build --outDir "$TRABAJO/dist" --emptyOutDir --logLevel warn > "$TRABAJO/frontend-build.log" 2>&1
  # La vista previa sirve las mismas cabeceras que el sitio publicado (CSP con esta Supabase).
  VITE_SUPABASE_URL="http://127.0.0.1:$PUERTO_API" VITE_PORT="$PUERTO_FRONTEND" \
  VITE_API_PROXY="http://127.0.0.1:$PUERTO_BACKEND" \
  nohup npx vite preview --outDir "$TRABAJO/dist" > "$TRABAJO/frontend.log" 2>&1 &
  echo $! > "$TRABAJO/frontend.pid"
)
for intento in $(seq 1 60); do
  if curl -sf "http://127.0.0.1:$PUERTO_BACKEND/api/v1/health" >/dev/null && curl -sf "http://127.0.0.1:$PUERTO_FRONTEND/" >/dev/null; then break; fi
  sleep 1
  if [[ "$intento" == "60" ]]; then echo "La API o el frontend no arrancaron (ver $TRABAJO/*.log)"; exit 1; fi
done

cat > "$TRABAJO/entorno.env" <<ENV
E2E_BASE_URL=http://127.0.0.1:$PUERTO_FRONTEND
E2E_API_URL=http://127.0.0.1:$PUERTO_BACKEND/api/v1
E2E_SUPABASE_URL=http://127.0.0.1:$PUERTO_API
E2E_SUPABASE_PUBLISHABLE_KEY=$PUBLICABLE
# Clave secreta de demostración de la pila local (pública, sin valor real): despacho de avisos.
E2E_SUPABASE_SECRET_KEY=$SECRETA
E2E_CORREO_URL=http://127.0.0.1:$PUERTO_CORREO
E2E_DB_URL=$DB_URL
E2E_TOKEN_QR=$E2E_TOKEN_QR
E2E_TOKEN_QR_2=$E2E_TOKEN_QR_2
E2E_TOKEN_QR_3=$E2E_TOKEN_QR_3
E2E_TOKEN_QR_4=$E2E_TOKEN_QR_4
E2E_TOKEN_QR_5=$E2E_TOKEN_QR_5
E2E_NOMINA_PDF=$TRABAJO/nomina_1B.pdf
ENV
echo "== Listo: variables en $TRABAJO/entorno.env"

if [[ "${DETENER:-0}" == "1" ]]; then
  trap apagar EXIT
  (cd "$RAIZ/frontend" && npm run test:e2e)
  # Despacho de avisos (F11e) con el manejador real de la Edge Function.
  deno run -A --config "$RAIZ/supabase/functions/despacho-avisos/deno.json" "$RAIZ/supabase/e2e/despacho_avisos.ts"
fi
