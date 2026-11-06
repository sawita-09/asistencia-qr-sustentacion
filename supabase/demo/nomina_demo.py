"""Nómina PDF sintética (datos ficticios) para la pila de demostración.

Se ejecuta desde backend/ (usa el generador de las pruebas del lector): 1.º B del año
actual, dos estudiantes nuevos y uno que ya está en el aula (sale DUPLICADA: el DNI
71002001 es el primero de 1.º B en semilla_demo.sql).
"""

import datetime
import sys

sys.path.insert(0, ".")
from tests.imports.nomina_sintetica import Alumno, generar  # noqa: E402

anio = datetime.date.today().year
alumnos = [
    Alumno("SALINAS CHAVEZ", "Mateo", "71002101", f"14/03/{anio - 12}", "H", "I"),
    Alumno("VILLANUEVA PONCE", "Kiara", "71002102", f"22/08/{anio - 12}", "M", "I"),
    Alumno("AGUIRRE ASCENCIO", "Alejandro", "71002001", f"08/06/{anio - 12}", "H", "P"),
]
pdf = generar(alumnos, anio=anio, grado="1", seccion="B", desplazada=True)
with open(sys.argv[1], "wb") as salida:
    salida.write(pdf)
