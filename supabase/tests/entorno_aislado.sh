#!/usr/bin/env bash
# Ejecuta TODA la batería SQL (migraciones desde cero, lint, pgTAP y
# concurrencia) en una base PostgreSQL efímera, separada de la base local de uso
# manual (`npm run db:start`), que conserva sus datos de demostración.
#
# Por qué: el archivo 06 y la prueba de concurrencia exigen una base sin
# administradores; sobre la base de demostración abortan o se omiten, y una
# prueba omitida no cuenta como aprobada.
#
# Uso:   bash supabase/tests/entorno_aislado.sh            # levanta, prueba y deja la base arriba
#        DETENER=1 bash supabase/tests/entorno_aislado.sh  # además la apaga al terminar
# Requiere Docker y la Supabase CLI fijada en package.json (npx supabase).
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
TRABAJO="${TRABAJO:-/tmp/asistencia-qr-pruebas-sql}"
PUERTO_DB=54342

# Copia fresca en cada ejecución (la CLI no acepta enlaces simbólicos que
# salgan del directorio del proyecto).
mkdir -p "$TRABAJO/supabase"
for carpeta in migrations tests templates; do
  rm -rf "${TRABAJO:?}/supabase/$carpeta"
  cp -r "$RAIZ/supabase/$carpeta" "$TRABAJO/supabase/$carpeta"
done

# Misma configuración que el proyecto, con otro identificador y otros puertos,
# y sin los servicios que las pruebas SQL no necesitan.
awk -v puerto_db="$PUERTO_DB" '
  /^\[/ { seccion = $0 }
  /^project_id = / { print "project_id = \"asistencia-qr-pruebas\""; next }
  seccion == "[api]"        && /^port = /        { print "port = 54341"; next }
  seccion == "[db]"         && /^port = /        { print "port = " puerto_db; next }
  seccion == "[db]"         && /^shadow_port = / { print "shadow_port = 54340"; next }
  seccion == "[db.pooler]"  && /^port = /        { print "port = 54349"; next }
  seccion == "[studio]"     && /^port = /        { print "port = 54343"; next }
  seccion == "[local_smtp]" && /^port = /        { print "port = 54344"; next }
  seccion == "[analytics]"  && /^port = /        { print "port = 54347"; next }
  (seccion == "[studio]" || seccion == "[local_smtp]" || seccion == "[analytics]") && /^enabled = true/ {
    print "enabled = false"; next
  }
  { print }
' "$RAIZ/supabase/config.toml" > "$TRABAJO/supabase/config.toml"

cd "$RAIZ"
cli() { npx --no-install supabase --workdir "$TRABAJO" "$@"; }

echo "== Base efímera en el puerto $PUERTO_DB (directorio $TRABAJO)"
if ! docker ps --format '{{.Names}}' | grep -q '^supabase_db_asistencia-qr-pruebas$'; then
  cli db start
else
  cli db reset --local
fi

echo "== Lint"
cli db lint --local --schema app,api --level warning --fail-on warning

echo "== pgTAP"
cli test db --local

echo "== Concurrencia"
for prueba in "$RAIZ"/supabase/tests/concurrencia/*.sh; do
  DB_URL="postgresql://postgres:postgres@127.0.0.1:$PUERTO_DB/postgres" bash "$prueba"
done

if [[ "${DETENER:-0}" == "1" ]]; then
  cli stop --no-backup
fi
echo "== Batería SQL completa: OK"
