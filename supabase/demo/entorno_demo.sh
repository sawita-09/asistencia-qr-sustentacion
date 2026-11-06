#!/usr/bin/env bash
# Pila local de DEMOSTRACIÓN con datos ficticios realistas: la misma pila efímera de las pruebas
# de punta a punta (supabase/e2e/entorno_e2e.sh) sembrada con supabase/demo/semilla_demo.sql.
#
# Uso:   bash supabase/demo/entorno_demo.sh                       # hoy, demo a las 09:00 de Lima
#        FECHA_DEMO=2026-11-10 HORA_DEMO=09:30 bash supabase/demo/entorno_demo.sh
#        bash supabase/demo/entorno_demo.sh apagar
# Sitio: http://127.0.0.1:5174 · correo capturado (Mailpit): http://127.0.0.1:54364
# Cuentas (ficticias): admin@demo.local / AdminE2E2026 · auxiliar@demo.local / AuxiliarE2E2026 ·
# docente@demo.local / DocenteE2E2026 · familia@demo.local / FamiliaE2E2026. Los tokens de los
# carnets tecleables quedan en $TRABAJO/entorno.env (E2E_TOKEN_QR…); ver semilla_demo.sql.
# Comparte los contenedores con la pila e2e: al levantar una, la base de la otra se reinicia.
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
export SEMILLA="$RAIZ/supabase/demo/semilla_demo.sql"
export NOMINA_PY="$RAIZ/supabase/demo/nomina_demo.py"
export DOMINIO_CORREO="${DOMINIO_CORREO:-demo.local}"
export TRABAJO="${TRABAJO:-/tmp/asistencia-qr-demo}"
export FECHA_DEMO="${FECHA_DEMO:-}" HORA_DEMO="${HORA_DEMO:-}"
exec bash "$RAIZ/supabase/e2e/entorno_e2e.sh" "$@"
