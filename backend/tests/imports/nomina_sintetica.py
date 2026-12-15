"""Nóminas SIAGIE sintéticas para pruebas (datos ficticios; Base §6.4.1).

Imitan las coordenadas de la plantilla real: encabezado con etiquetas y marcas
de nota, tabla con número de orden, «D N I» en casillas, documento en casillas,
«APELLIDOS, Nombres», fecha en tres columnas, sexo y situación, filas numeradas
vacías y el «Resumen» al final. Con `desplazada=True`, la marca del encabezado y
los nombres se escriben desplazados 29 posiciones en otra fuente (Courier), como
salen las fuentes sin tabla Unicode en algunos extractores.
"""

from dataclasses import dataclass

from fpdf import FPDF

DESPLAZAMIENTO = 29


@dataclass(frozen=True)
class Alumno:
    apellidos: str
    nombres: str
    documento: str  # 8 dígitos (DNI) o 14 (código)
    nacimiento: str  # dd/mm/aaaa
    sexo: str = "M"
    situacion: str = "P"


def _desplazar(texto: str) -> str:
    return "".join(chr(ord(c) - DESPLAZAMIENTO) for c in texto)


class _Nomina(FPDF):
    def __init__(self, desplazada: bool) -> None:
        super().__init__(orientation="L", unit="pt", format="A4")
        self.desplazada = desplazada
        self.set_auto_page_break(False)

    def escribir(
        self, x: float, y: float, texto: str, tam: float = 6, negrita: bool = False
    ) -> None:
        self.set_font("helvetica", "B" if negrita else "", tam)
        self.text(x, y, texto)

    def escribir_desplazable(self, x: float, y: float, texto: str, tam: float = 6) -> None:
        """Cada palabra por separado (como en el PDF real); desplazada en Courier si corresponde."""
        for palabra in texto.split(" "):
            if self.desplazada:
                self.set_font("courier", "", tam)
                self.text(x, y, _desplazar(palabra))
            else:
                self.set_font("helvetica", "", tam)
                self.text(x, y, palabra)
            x += self.get_string_width(palabra) + 2.5


def generar(
    alumnos: list[Alumno],
    *,
    anio: int = 2026,
    grado: str = "5",
    seccion: str = "A",
    codigo_modular: str = "1002096",
    resumen: tuple[int, int, int] | None = None,
    filas_por_pagina: int = 20,
    filas_vacias: int = 3,
    desplazada: bool = False,
    con_resumen: bool = True,
    extras: tuple[tuple[float, float, str], ...] = (),
) -> bytes:
    """`extras`: textos sueltos (x, y, texto) en la primera página, para armar nóminas raras."""
    pdf = _Nomina(desplazada)
    hombres = sum(1 for a in alumnos if a.sexo == "H")
    total = len({a.documento for a in alumnos})
    resumen = resumen or (hombres, total - hombres, total)
    filas: list[Alumno | None] = [*alumnos, *([None] * filas_vacias)]

    for pagina in range(max(1, -(-len(filas) // filas_por_pagina))):
        pdf.add_page()
        if pagina == 0:
            pdf.escribir(305, 36, f"NÓMINA DE MATRÍCULA - {anio}", 10, True)
            if desplazada:
                pdf.set_font("courier", "", 7)
                pdf.text(28, 84, _desplazar("MINISTERIO"))
                pdf.escribir(75, 84, "DE EDUCACIÓN", 7, True)
            else:
                pdf.escribir(28, 84, "MINISTERIO DE EDUCACIÓN", 7, True)
            pdf.escribir(403, 111, "(7) Inicio 16/03/" + str(anio) + " Fin 18/12/" + str(anio))
            pdf.escribir(
                59, 114, "(DRE, UGEL) Número y/o Nombre 88021 ALFONSO UGARTE Gestión P Dpto. ÁNCASH"
            )
            pdf.escribir(
                23,
                128,
                "Código 0 2 0 0 1 8 Código Modular "
                + " ".join(codigo_modular)
                + " Característica -",
            )
            pdf.escribir(
                167,
                159,
                f"Nivel/Ciclo(1) SEC Grado/Edad(3) {grado} Sección(6) {seccion} Turno(9) M",
            )
            pdf.escribir(167, 171, "Modalidad (2) EBR Nombre Sección (Solo Inicial)")
            cabecera, y = 199.0, 248.0
            for x_extra, y_extra, texto_extra in extras:
                pdf.escribir(x_extra, y_extra, texto_extra)
        else:
            cabecera, y = 60.0, 152.0
        pdf.escribir(211, cabecera, "Apellidos y Nombres", 6, True)
        pdf.escribir(611, cabecera + 32, "Código Modular Número y/o Nombre - RJ/RD", 5)

        for i in range(filas_por_pagina):
            indice = pagina * filas_por_pagina + i
            if indice >= len(filas):
                break
            alumno = filas[indice]
            pdf.escribir(19, y, str(indice + 1))
            if alumno is not None:
                if len(alumno.documento) == 8:
                    for x, letra in zip((30, 39, 49), "DNI", strict=True):
                        pdf.escribir(x, y, letra)
                    inicio = 82.0
                else:
                    inicio = 31.0
                for j, digito in enumerate(alumno.documento):
                    pdf.escribir(inicio + 8.5 * j, y, digito)
                pdf.escribir_desplazable(151, y, alumno.apellidos)
                ancho = (
                    sum(pdf.get_string_width(p) + 2.5 for p in alumno.apellidos.split(" ")) - 2.5
                )
                pdf.escribir(151 + ancho, y, ",")
                pdf.escribir_desplazable(151 + ancho + 6, y, alumno.nombres)
                dia, mes, anio_n = alumno.nacimiento.split("/")
                pdf.escribir(381, y, dia)
                pdf.escribir(402, y, mes)
                pdf.escribir(420, y, anio_n)
                pdf.escribir(444, y, alumno.sexo)
                pdf.escribir(457, y, alumno.situacion)
                pdf.escribir(470, y, "P")
            y += 11.4

    if con_resumen:
        pdf.escribir(44, 492, "Resumen", 7, True)
        pdf.escribir(32, 506, "Hombres")
        pdf.escribir(83, 506, str(resumen[0]))
        pdf.escribir(34, 520, "Mujeres")
        pdf.escribir(83, 520, str(resumen[1]))
        pdf.escribir(38, 534, "Total")
        pdf.escribir(83, 534, str(resumen[2]))
    return bytes(pdf.output())


ANA = Alumno("QUISPE ROJAS", "Ana Lucía", "01234567", "01/05/2012", "M", "P")
LUIS = Alumno("MAMANI TORRES", "Luis", "07654321", "11/02/2012", "H", "RE")
IVAN = Alumno("TORRES VEGA", "Iván", "00000000000777", "07/07/2012", "H", "PG")
