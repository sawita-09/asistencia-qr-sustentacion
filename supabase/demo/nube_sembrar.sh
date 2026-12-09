#!/usr/bin/env bash
# Siembra la demostración de la SUSTENTACIÓN en un proyecto de Supabase en la nube, VACÍO y
# distinto del piloto: 4 cuentas (admin, auxiliar, docente, familia) y la misma semilla ficticia
# de entorno_demo.sh (137 estudiantes con historia simulada, alertas y riesgo).
#
# Uso:  CORREO_BASE=usuario@gmail.com bash supabase/demo/nube_sembrar.sh <ref-del-proyecto>
#   - Claves en ~/.config/asistencia-qr/sustentacion.env (600): SUPABASE_DB_PASSWORD,
#     SUPABASE_SECRET_KEY. Nunca se imprimen.
#   - Correos de las cuentas: usuario+admin@…, +auxiliar, +docente, +familia (alias de Gmail).
#   - Las contraseñas se generan y quedan en ~/.config/asistencia-qr/sustentacion_cuentas.txt (600).
#   - FIN_ANIO (por defecto 31-12 del año) alarga el año escolar para que la sustentación caiga
#     en un día lectivo.
#   - SECCIONES (por defecto 4): 1.º a 5.º con secciones A a D, ~650 estudiantes (las 5 aulas del
#     guion quedan iguales). SECCIONES=0: solo las 5 aulas (137).
#   - DEMO_TOKEN_BASE (en el archivo de claves; se crea si falta): de ella salen los códigos de
#     los carnets, para que la prueba de carga del escáner pueda «leerlos».
# Se niega a seguir si el proyecto ya tiene usuarios de Auth (protege al piloto y a una demo ya
# sembrada). Requiere Docker (psql del contenedor de Supabase), curl, Node y uv.
set -euo pipefail

REF="${1:?Falta la referencia del proyecto (supabase.com/dashboard/project/<ref>)}"
: "${CORREO_BASE:?Falta CORREO_BASE (por ejemplo, usuario@gmail.com)}"
CLAVES="${CLAVES:-$HOME/.config/asistencia-qr/sustentacion.env}"
CUENTAS="${CUENTAS:-$HOME/.config/asistencia-qr/sustentacion_cuentas.txt}"
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
IMAGEN="public.ecr.aws/supabase/postgres:17.11.0.004"
POOLER="${POOLER:-aws-1-sa-east-1.pooler.supabase.com}"
FIN_ANIO="${FIN_ANIO:-$(TZ=America/Lima date +%Y)-12-31}"
SECCIONES="${SECCIONES:-4}"

[[ "$(stat -c '%a' "$CLAVES")" == 600 ]] || { echo "$CLAVES debe tener permisos 600."; exit 1; }
set -a; . "$CLAVES"; set +a
: "${SUPABASE_DB_PASSWORD:?}" "${SUPABASE_SECRET_KEY:?}"
if [[ -z "${DEMO_TOKEN_BASE:-}" ]]; then
  DEMO_TOKEN_BASE="$(openssl rand -hex 16)"
  printf '\nDEMO_TOKEN_BASE=%s\n' "$DEMO_TOKEN_BASE" >> "$CLAVES"
fi

psql_nube() {
  docker run --rm -i -e PGPASSWORD="$SUPABASE_DB_PASSWORD" "$IMAGEN" psql \
    "host=$POOLER port=5432 user=postgres.$REF dbname=postgres sslmode=require" -X "$@"
}

USUARIOS="$(psql_nube -At -c 'select count(*) from auth.users')"
if [[ "$USUARIOS" != 0 ]]; then
  echo "El proyecto $REF ya tiene $USUARIOS usuarios de Auth: no se siembra (¿es el piloto?)."; exit 1
fi

TRABAJO="$(mktemp -d)"; trap 'rm -rf "$TRABAJO"' EXIT
usuario="${CORREO_BASE%@*}"; dominio="${CORREO_BASE#*@}"
contrasena() { echo "Sust$(openssl rand -hex 5)9"; }
crear_usuario() {  # $1 correo, $2 contraseña → id
  curl -sS -X POST "https://$REF.supabase.co/auth/v1/admin/users" \
    -H "apikey: $SUPABASE_SECRET_KEY" -H "Authorization: Bearer $SUPABASE_SECRET_KEY" \
    -H "Content-Type: application/json" \
    -d "{\"email\": \"$1\", \"password\": \"$2\", \"email_confirm\": true}" \
    | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const j=JSON.parse(d);if(!j.id){console.error(JSON.stringify(j));process.exit(1)}console.log(j.id)})'
}

(umask 077; : > "$CUENTAS")
declare -A IDS
for rol in admin auxiliar docente familia; do
  correo="$usuario+$rol@$dominio"; clave="$(contrasena)"
  IDS[$rol]="$(crear_usuario "$correo" "$clave")"
  printf '%-9s %s  %s\n' "$rol" "$correo" "$clave" >> "$CUENTAS"
done
echo "== 4 cuentas creadas; correos y contraseñas en $CUENTAS"

(umask 077
 # La nube corta las consultas largas (statement_timeout): con ~650 estudiantes, la historia y
 # las alertas tardan varios minutos. Solo para esta sesión de siembra.
 echo "set statement_timeout = 0;" > "$TRABAJO/semilla.sql"
 (cd "$RAIZ/backend" && uv run --quiet python scripts/simulacion_asistencia.py demo \
    --fin-anio "$FIN_ANIO" --secciones "$SECCIONES" --verdad "$TRABAJO/verdad.json") \
    >> "$TRABAJO/semilla.sql"
 cat "$RAIZ/supabase/demo/semilla_demo.sql" >> "$TRABAJO/semilla.sql")

echo "== Sembrando (unos minutos)…"
psql_nube -q -v ON_ERROR_STOP=1 -At \
  -v admin="${IDS[admin]}" -v aux="${IDS[auxiliar]}" -v doc="${IDS[docente]}" -v fam="${IDS[familia]}" \
  -v token_qr=E2EQRTOKENABCDEFGHJKLMN01 -v token_qr_2=E2EQRTOKENPQRSTUVWXYZ2345 \
  -v token_qr_3=E2EQRTOKENSINREDSOFIA0003 -v token_qr_4=E2EQRTOKENSINREDTOMAS0004 \
  -v token_qr_5=E2EQRTOKENSINREDLUCIA0005 -v fecha_demo= -v hora_demo= \
  -v token_base="$DEMO_TOKEN_BASE" \
  -f - < "$TRABAJO/semilla.sql"
psql_nube -q -At -c "notify pgrst, 'reload schema'"

psql_nube -At -F' | ' -c "
  select 'estudiantes', count(*)::text from app.estudiante
  union all select 'aulas', count(*)::text from app.aula
  union all select 'alertas', count(*)::text from app.alerta_asistencia
  union all select 'riesgo alto', count(*)::text from app.prediccion_estudiante where nivel = 'ALTO'
  union all select 'fin del año', max(fin)::text from app.anio_escolar"
