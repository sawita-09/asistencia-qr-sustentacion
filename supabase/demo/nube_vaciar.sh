#!/usr/bin/env bash
# Vacía la demostración de la SUSTENTACIÓN en la nube para volver a sembrarla (09-12-2026: pasar
# de 137 a ~650 estudiantes). Borra TODAS las cuentas de Auth y TODOS los datos, y vuelve a
# aplicar las migraciones. Después: nube_sembrar.sh.
#
# Uso:  CONFIRMAR=<ref> bash supabase/demo/nube_vaciar.sh <ref>
#   - Se niega si la carpeta no está enlazada a ese mismo proyecto (supabase link), si CONFIRMAR
#     no repite la referencia o si es el piloto (pkhm…). NUNCA contra producción.
#   - Claves en ~/.config/asistencia-qr/sustentacion.env (600). Nunca se imprimen.
set -euo pipefail

REF="${1:?Falta la referencia del proyecto de la demostración}"
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
CLAVES="${CLAVES:-$HOME/.config/asistencia-qr/sustentacion.env}"

[[ "$REF" != pkhm* ]] || { echo "Ese es el PILOTO: no se toca."; exit 1; }
[[ "${CONFIRMAR:-}" == "$REF" ]] || { echo "Escribe CONFIRMAR=$REF delante para confirmar."; exit 1; }
ENLAZADO="$(cat "$RAIZ/supabase/.temp/project-ref" 2>/dev/null || true)"
[[ "$ENLAZADO" == "$REF" ]] || { echo "La carpeta está enlazada a «$ENLAZADO», no a $REF."; exit 1; }
[[ "$(stat -c '%a' "$CLAVES")" == 600 ]] || { echo "$CLAVES debe tener permisos 600."; exit 1; }
set -a; . "$CLAVES"; set +a
: "${SUPABASE_DB_PASSWORD:?}"
IMAGEN="public.ecr.aws/supabase/postgres:17.11.0.004"
POOLER="${POOLER:-aws-1-sa-east-1.pooler.supabase.com}"

# Orden: primero los datos (sus tablas apuntan a auth.users y Auth no deja borrar cuentas en
# uso), después las cuentas (las migraciones F18/F19 abortan con cuentas que no son de prueba) y
# al final las migraciones desde cero.
echo "== Borrando datos y cuentas de $REF…"
docker run --rm -i -e PGPASSWORD="$SUPABASE_DB_PASSWORD" "$IMAGEN" psql \
  "host=$POOLER port=5432 user=postgres.$REF dbname=postgres sslmode=require" -X -q -v ON_ERROR_STOP=1 <<'SQL'
drop schema if exists app, api, simulacion cascade;
delete from auth.users;
select 'cuentas que quedan: ' || count(*) from auth.users;
SQL

echo "== Reaplicando las migraciones (borra todos los datos)…"
cd "$RAIZ"
npx supabase db reset --linked --no-seed --yes
echo "== Listo. Ahora: CORREO_BASE=… bash supabase/demo/nube_sembrar.sh $REF"
