"""Entrena el clasificador de intenciones del asistente y exporta sus coeficientes.

Corre en la PC (no en el servidor ni en la CI), con scikit-learn solo para entrenar:

    uv run --with scikit-learn python scripts/entrenar_asistente.py entrenamiento.json \\
        [--validacion validacion.json] [--salida app/modules/assistant/clasificador_modelo.json] \\
        [--extra frases_corregidas_asistente.json]

--extra suma las frases corregidas que el administrador descarga en «Asistente IA» (RF-ASE-14).
Son frases reales del personal (con los nombres tapados): el archivo se deja fuera del
repositorio (regla 3.1) y se borra después de entrenar.

entrenamiento.json y validacion.json salen de generar_frases_asistente.py con semillas
distintas (frases ficticias). El modelo es una regresión logística multiclase sobre TF-IDF de
los rasgos de clasificador.rasgos(); el servidor la aplica en Python puro.
"""

import argparse
import json
import sys
from collections import Counter
from datetime import date
from pathlib import Path

import numpy as np
from sklearn.feature_extraction import DictVectorizer
from sklearn.feature_extraction.text import TfidfTransformer
from sklearn.linear_model import LogisticRegression

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.modules.assistant.clasificador import Clasificador, preparar, rasgos

SALIDA = (
    Path(__file__).resolve().parents[1]
    / "app"
    / "modules"
    / "assistant"
    / "clasificador_modelo.json"
)


def leer(ruta: Path) -> tuple[list[str], list[str]]:
    datos = json.loads(ruta.read_text(encoding="utf-8"))
    textos = [preparar(d["frase"], bool(d.get("con_estudiante"))) for d in datos]
    return textos, [d["intencion"] for d in datos]


# Bancos ficticios de práctica (escritos aparte y etiquetados). frases_examen_ayuda_2.json y los
# conjuntos de regresión (frases_prueba, _variantes, _seguimiento) quedan fuera: sirven para medir.
PRACTICA = (
    "frases_desarrollo_ayuda.json",
    "frases_desarrollo_registros.json",
    "frases_examen_final.json",
    "frases_examen.json",
    "frases_usuaria.json",
    # Configuración (07-12-2026): las de práctica; frases_config_examen.json queda para medir.
    "frases_config_desarrollo.json",
    "frases_config_desarrollo_2.json",
)


def etiquetadas() -> tuple[list[str], list[str]]:
    carpeta = Path(__file__).resolve().parents[1] / "tests" / "assistant"
    textos: list[str] = []
    etiquetas: list[str] = []
    for nombre in PRACTICA:
        for caso in json.loads((carpeta / nombre).read_text(encoding="utf-8")):
            if caso.get("anterior"):
                continue  # los seguimientos los resuelven las reglas
            textos.append(preparar(caso["frase"], bool(caso.get("con_estudiante"))))
            etiquetas.append(caso["acepta"][0])
    return textos, etiquetas


def main() -> None:
    argumentos = argparse.ArgumentParser()
    argumentos.add_argument("entrenamiento", type=Path)
    argumentos.add_argument("--validacion", type=Path)
    argumentos.add_argument("--salida", type=Path, default=SALIDA)
    argumentos.add_argument("--c", type=float, default=10.0, help="inverso de la regularización")
    argumentos.add_argument("--min-frases", type=int, default=2, help="rasgo en al menos N frases")
    argumentos.add_argument("--extra", type=Path, help="frases corregidas descargadas del sistema")
    argumentos.add_argument(
        "--con-etiquetadas",
        action="store_true",
        help="suma las frases ficticias de práctica de tests/assistant (no el examen reservado)",
    )
    argumentos.add_argument(
        "--peso-extra", type=int, default=5, help="copias de cada frase corregida (pesan más)"
    )
    opciones = argumentos.parse_args()

    textos, etiquetas = leer(opciones.entrenamiento)
    if opciones.con_etiquetadas:
        practica_textos, practica_etiquetas = etiquetadas()
        textos += practica_textos * 3
        etiquetas += practica_etiquetas * 3
        print(f"+ {len(practica_textos)} frases de práctica etiquetadas (x3)")
    if opciones.extra:
        reales, intenciones = leer(opciones.extra)
        textos += reales * opciones.peso_extra
        etiquetas += intenciones * opciones.peso_extra
        print(f"+ {len(reales)} frases corregidas (x{opciones.peso_extra})")
    cuentas = [rasgos(t) for t in textos]
    # Rasgos que aparecen en muy pocas frases solo agregan ruido y tamaño.
    frecuencia: Counter[str] = Counter()
    for cuenta in cuentas:
        frecuencia.update(cuenta.keys())
    permitidos = {r for r, n in frecuencia.items() if n >= opciones.min_frases}
    filtradas = [{r: v for r, v in c.items() if r in permitidos} for c in cuentas]

    vectorizador = DictVectorizer()
    x_cuentas = vectorizador.fit_transform(filtradas)
    tfidf = TfidfTransformer(sublinear_tf=True, norm="l2", smooth_idf=True)
    x = tfidf.fit_transform(x_cuentas)
    modelo = LogisticRegression(C=opciones.c, max_iter=3000)
    modelo.fit(x, etiquetas)
    print(f"{len(textos)} frases · {x.shape[1]} rasgos · {len(modelo.classes_)} intenciones")

    nombres = vectorizador.get_feature_names_out()
    coeficientes = modelo.coef_.T  # filas: rasgos; columnas: clases
    exportado = {
        "version": f"{date.today().isoformat()} · {len(textos)} frases ficticias · C={opciones.c}",
        "clases": [str(c) for c in modelo.classes_],
        "intercepto": [round(float(v), 5) for v in modelo.intercept_],
        "umbral": 0.0,
        "rasgos": {
            str(nombre): [
                round(float(tfidf.idf_[i]), 5),
                [round(float(v), 5) for v in coeficientes[i]],
            ]
            for i, nombre in enumerate(nombres)
        },
    }

    # La implementación en Python puro debe dar lo mismo que scikit-learn.
    propio = Clasificador(exportado)
    muestra = textos[:300]
    esperado = modelo.predict_proba(
        tfidf.transform(vectorizador.transform([rasgos(t) for t in muestra]))
    )
    diferencia = max(
        abs(propio.probabilidades(t)[c] - esperado[k][j])
        for k, t in enumerate(muestra)
        for j, c in enumerate(modelo.classes_)
    )
    print(f"diferencia máxima con scikit-learn: {diferencia:.2e}")
    if diferencia > 1e-3:
        sys.exit("la implementación propia no coincide con scikit-learn")

    if opciones.validacion:
        textos_v, etiquetas_v = leer(opciones.validacion)
        predichas = [propio.predecir(t) for t in textos_v]
        aciertos = sum(p.intencion == e for p, e in zip(predichas, etiquetas_v, strict=True))
        print(
            f"validación (frases generadas con otra semilla): {aciertos}/{len(textos_v)}"
            f" ({100 * aciertos / len(textos_v):.1f} %)"
        )
        errores = Counter(
            (e, p.intencion)
            for p, e in zip(predichas, etiquetas_v, strict=True)
            if p.intencion != e
        )
        for (esperada, obtenida), n in errores.most_common(8):
            print(f"  {esperada} → {obtenida}: {n}")
        probabilidades = np.array([p.probabilidad for p in predichas])
        print(f"  probabilidad mediana {np.median(probabilidades):.2f}")

    opciones.salida.write_text(json.dumps(exportado, ensure_ascii=False), encoding="utf-8")
    print(f"modelo en {opciones.salida} ({opciones.salida.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
