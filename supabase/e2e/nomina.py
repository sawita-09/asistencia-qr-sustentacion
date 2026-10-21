"""Nómina PDF sintética (datos ficticios) para las pruebas de punta a punta.

Se ejecuta desde backend/ (usa el generador de las pruebas del lector): 1.º B del
año actual, dos estudiantes nuevos y uno que ya está en el aula (sale DUPLICADA).
"""

import datetime
import sys

sys.path.insert(0, ".")
from tests.imports.nomina_sintetica import Alumno, generar  # noqa: E402

alumnos = [
    Alumno("FLORES PRUEBA", "Carla", "90000006", "03/03/2012", "M", "P"),
    Alumno("GOMEZ PRUEBA", "Hugo", "90000007", "04/04/2012", "H", "I"),
    Alumno("DIAZ PRUEBA", "Pedro", "90000004", "01/05/2012", "H", "P"),
]
pdf = generar(alumnos, anio=datetime.date.today().year, grado="1", seccion="B", desplazada=True)
with open(sys.argv[1], "wb") as salida:
    salida.write(pdf)
