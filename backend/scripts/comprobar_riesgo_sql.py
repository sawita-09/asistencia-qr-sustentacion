"""Comprueba que la puntuación del riesgo en SQL coincide con la de Python (F19-B4).

Toma de una base local (la pila de demostración, datos ficticios) exactamente los días que SQL
usa (`app.alerta_dias_evaluables` sin atípicos, de lunes a viernes), calcula en Python las
características y la probabilidad con `riesgo_caracteristicas.py` y el modelo activo, y las
compara con `app.riesgo_evaluar` para la misma fecha. Nunca se corre contra la nube.

    DB=postgresql://postgres:postgres@127.0.0.1:54362/postgres
    uv run --with psycopg python scripts/comprobar_riesgo_sql.py --db "$DB" --hasta 2026-12-02

Sale con 1 si alguna característica o probabilidad difiere (tolerancia 0,0001 en la probabilidad
por el redondeo de los coeficientes).
"""

from __future__ import annotations

import argparse
import sys
from collections import defaultdict
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from scripts.riesgo_caracteristicas import (
    NOMBRES,
    Dia,
    caracteristicas,
    probabilidad,
    tasa_aula_otros,
)


def main() -> int:
    import psycopg

    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--db", required=True, help="solo una base local (54362 demo, 54342 pruebas)")
    ap.add_argument("--hasta", type=date.fromisoformat, required=True)
    args = ap.parse_args()
    if "127.0.0.1" not in args.db and "localhost" not in args.db:
        raise SystemExit("Solo contra una base local.")

    with psycopg.connect(args.db) as con, con.cursor() as cur:
        cur.execute("select id from app.anio_escolar where estado = 'ACTIVO'")
        (anio_id,) = cur.fetchone()
        cur.execute(
            """select estudiante_id::text, aula_id::text, fecha, clasificacion
                 from app.alerta_dias_evaluables(%s, %s)
                where not atipico and extract(isodow from fecha) <= 5
                order by estudiante_id, fecha""",
            (anio_id, args.hasta),
        )
        secuencias: dict[str, list[Dia]] = defaultdict(list)
        aula_de: dict[str, str] = {}
        for estudiante, aula, fecha, clasif in cur.fetchall():
            secuencias[estudiante].append(Dia(fecha, clasif))
            aula_de[estudiante] = aula  # la del último día (orden por fecha)
        cur.execute(
            """select estudiante_id::text, aula_id::text from app.asignacion_estudiante
                where anio_id = %s and vigencia @> %s::date""",
            (anio_id, args.hasta),
        )
        aula_vigente: dict[str, str] = dict(cur.fetchall())
        cur.execute("select intercepto, coeficientes from app.prediccion_modelo where activo")
        intercepto, coeficientes = cur.fetchone()
        cur.execute(
            "select estudiante_id::text, probabilidad, caracteristicas"
            " from app.riesgo_evaluar(%s, %s)",
            (anio_id, args.hasta),
        )
        sql = {e: (float(p), c) for e, p, c in cur.fetchall()}

    diferencias = 0
    comparados = 0
    for clave, dias in secuencias.items():
        tasa = tasa_aula_otros(secuencias, aula_de, clave, args.hasta, aula_vigente)
        x = caracteristicas(dias, tasa)
        if x is None:
            if clave in sql:
                print(f"{clave}: SQL puntúa con menos de 40 días")
                diferencias += 1
            continue
        if clave not in sql:
            print(f"{clave}: Python calcula y SQL no")
            diferencias += 1
            continue
        comparados += 1
        p_sql, c_sql = sql[clave]
        for n in NOMBRES:
            if abs(float(c_sql[n]) - x[n]) > 1e-9:
                print(f"{clave}: {n} Python {x[n]} SQL {c_sql[n]}")
                diferencias += 1
        p_py = probabilidad(x, float(intercepto), {k: float(v) for k, v in coeficientes.items()})
        if abs(p_py - p_sql) > 1e-4:
            print(f"{clave}: probabilidad Python {p_py:.4f} SQL {p_sql:.4f}")
            diferencias += 1
    print(f"{comparados} estudiantes comparados al {args.hasta}; diferencias: {diferencias}")
    return 1 if diferencias else 0


if __name__ == "__main__":
    raise SystemExit(main())
