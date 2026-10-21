"""Lector de la «Nómina de Matrícula» de SIAGIE (Base Maestra §6.4.1).

Trabaja carácter por carácter con su fuente y su posición (pdfplumber), nunca con
expresiones regulares sobre el texto plano:

- Las columnas se ubican por coordenadas fijas de la plantilla (A4 horizontal).
- Las fuentes incrustadas sin tabla Unicode pueden extraerse desplazadas 29
  posiciones (``0,1,67(5,2`` = ``MINISTERIO``). Si el encabezado aparece
  desplazado, se decodifican las fuentes afectadas. Un glifo sin mapear
  ``(cid:N)`` del rango básico se recupera con el mismo desplazamiento; si no,
  la fila queda marcada como ilegible.
- Se excluyen encabezados, leyendas, firmas y filas numeradas vacías.
- SIAGIE puede repetir una fila idéntica: se cuenta una vez (N-19). El mismo
  documento con datos distintos rechaza la nómina.
- El número de estudiantes leídos debe coincidir con el «Resumen» (RF-IMP-11).

Este módulo no decide reglas de negocio (duplicados contra la base, aula,
institución): eso lo valida SQL al previsualizar y al confirmar. Nunca escribe a
disco ni registra datos personales.
"""

import io
import re
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date
from typing import Any

import pdfplumber
from pdfminer.pdfdocument import PDFEncryptionError, PDFPasswordIncorrect
from pdfminer.pdfparser import PDFSyntaxError
from pdfplumber.utils.exceptions import PdfminerException

MAX_PAGINAS = 20
MAX_FILAS = 1000
DESPLAZAMIENTO = 29
MARCA = "MINISTERIO"
MARCA_DESPLAZADA = "".join(chr(ord(c) - DESPLAZAMIENTO) for c in MARCA)  # 0,1,67(5,2

# Columnas de la tabla (x en puntos, A4 horizontal de 842 x 595).
COL_ORDEN = (0.0, 28.0)
COL_DOCUMENTO = (28.0, 150.0)  # tipo («D N I» o vacío) y casillas del número
COL_NOMBRE = (150.0, 376.0)  # «APELLIDOS, Nombres»
COL_NACIMIENTO = (376.0, 438.0)  # día · mes · año
COL_SEXO = (438.0, 451.0)
COL_SITUACION = (451.0, 466.0)  # I, P, PG, RE (solo informativa)
SITUACIONES = {"I", "P", "PG", "RE"}

Caracter = dict[str, Any]


class NominaRechazadaError(Exception):
    """La nómina no se puede usar. `codigo` es estable; `mensaje`, en español y sin datos."""

    def __init__(self, codigo: str, mensaje: str) -> None:
        super().__init__(mensaje)
        self.codigo = codigo
        self.mensaje = mensaje


@dataclass(frozen=True)
class Encabezado:
    anio: int | None
    numero_ie: str | None
    nombre_ie: str | None
    codigo_modular: str | None
    nivel: str | None
    modalidad: str | None
    grado: str | None
    seccion: str | None
    inicio: date | None
    fin: date | None


@dataclass
class FilaNomina:
    orden: int
    tipo_documento: str | None
    numero_documento: str
    apellidos: str
    nombres: str
    fecha_nacimiento: date | None
    sexo: str | None
    situacion: str | None
    problemas: list[str] = field(default_factory=list)
    repetida_en: list[int] = field(default_factory=list)


@dataclass(frozen=True)
class Resumen:
    hombres: int
    mujeres: int
    total: int


@dataclass(frozen=True)
class Nomina:
    encabezado: Encabezado
    filas: list[FilaNomina]
    resumen: Resumen
    paginas: int
    filas_repetidas: int


# --- Caracteres -------------------------------------------------------------------------


def _desplazar(texto: str) -> str:
    return "".join(chr(ord(c) + DESPLAZAMIENTO) for c in texto)


def _texto_de_cid(texto: str) -> str | None:
    """«(cid:N)» → carácter, si N está en el rango básico (glifo = código - 29)."""
    coincidencia = re.fullmatch(r"\(cid:(\d+)\)", texto)
    if not coincidencia:
        return texto
    codigo = int(coincidencia.group(1)) + DESPLAZAMIENTO
    return chr(codigo) if 32 <= codigo <= 126 else None


def fuentes_desplazadas(caracteres: Iterable[Caracter]) -> set[str]:
    """Fuentes cuyo texto sale desplazado: las de la marca del encabezado y, si es
    un subconjunto incrustado («ABCDEE+Arial»), todas las de ese mismo subconjunto."""
    lista = list(caracteres)
    texto = "".join(c["text"] for c in lista)
    if MARCA in texto or MARCA_DESPLAZADA not in texto:
        return set()
    inicio = texto.index(MARCA_DESPLAZADA)
    # Cada carácter aporta un texto de longitud 1 salvo los «(cid:N)».
    posicion, indice = 0, 0
    while posicion < inicio:
        posicion += len(lista[indice]["text"])
        indice += 1
    fuente = str(lista[indice]["fontname"])
    if "+" in fuente:
        prefijo = fuente.split("+", 1)[0] + "+"
        return {str(c["fontname"]) for c in lista if str(c["fontname"]).startswith(prefijo)}
    return {fuente}


def normalizar_caracteres(caracteres: Iterable[Caracter], desplazadas: set[str]) -> list[Caracter]:
    """Copia de los caracteres con el texto decodificado. `ilegible` marca un glifo sin mapear."""
    resultado = []
    for c in caracteres:
        original = str(c["text"])
        texto: str | None
        if str(c["fontname"]) in desplazadas and not original.startswith("(cid:"):
            texto = _desplazar(original)
        else:
            texto = _texto_de_cid(original)
        resultado.append({**c, "text": texto or "", "ilegible": texto is None})
    return resultado


def _unir(caracteres: list[Caracter]) -> str:
    """Texto de una línea: ordena por x e inserta un espacio donde hay un hueco."""
    partes: list[str] = []
    anterior: Caracter | None = None
    for c in sorted(caracteres, key=lambda c: c["x0"]):
        if anterior is not None and c["x0"] - anterior["x1"] > max(1.0, 0.18 * float(c["size"])):
            partes.append(" ")
        partes.append(c["text"])
        anterior = c
    return re.sub(r"\s+", " ", "".join(partes).replace("\xad", "-")).strip()


def _en(caracteres: list[Caracter], columna: tuple[float, float]) -> list[Caracter]:
    return [c for c in caracteres if columna[0] <= c["x0"] < columna[1]]


# --- Encabezado ---------------------------------------------------------------------------


def _lineas(caracteres: list[Caracter], tolerancia: float = 2.5) -> list[list[Caracter]]:
    lineas: list[list[Caracter]] = []
    for c in sorted((c for c in caracteres if c["upright"]), key=lambda c: c["top"]):
        if lineas and abs(lineas[-1][0]["top"] - c["top"]) <= tolerancia:
            lineas[-1].append(c)
        else:
            lineas.append([c])
    return lineas


def _palabras(linea: list[Caracter]) -> list[str]:
    """Palabras de una línea sin las marcas de nota de la plantilla («(2)», «Nivel/Ciclo(1)»)."""
    return [p for p in re.sub(r"\(\d+\)", " ", _unir(linea)).split(" ") if p]


def _despues_de(palabras: list[str], etiqueta: str, cantidad: int = 1) -> str | None:
    for i, palabra in enumerate(palabras):
        if palabra.startswith(etiqueta) and i + cantidad < len(palabras):
            return " ".join(palabras[i + 1 : i + 1 + cantidad])
    return None


def _fecha(texto: str | None) -> date | None:
    if not texto:
        return None
    coincidencia = re.fullmatch(r"(\d{2})/(\d{2})/(\d{4})", texto)
    if not coincidencia:
        return None
    dia, mes, anio = (int(x) for x in coincidencia.groups())
    try:
        return date(anio, mes, dia)
    except ValueError:
        return None


def leer_encabezado(caracteres: list[Caracter]) -> Encabezado:
    anio = numero_ie = nombre_ie = codigo_modular = nivel = modalidad = None
    grado = seccion = None
    inicio = fin = None
    for linea in _lineas(caracteres):
        palabras = _palabras(linea)
        texto = " ".join(palabras)
        if "MATRÍCULA" in texto and anio is None:
            anios = re.findall(r"\b(20\d{2})\b", texto)
            anio = int(anios[0]) if anios else None
        if "Número y/o Nombre" in texto and numero_ie is None:
            tramo = texto.split("Nombre", 1)[1].split("Gestión", 1)[0].split()
            if tramo and tramo[0].isdigit():
                numero_ie, nombre_ie = tramo[0], " ".join(tramo[1:]) or None
        if "Inicio" in palabras and inicio is None:
            inicio = _fecha(_despues_de(palabras, "Inicio"))
            fin = _fecha(_despues_de(palabras, "Fin"))
        # La cabecera de la tabla repite «Código Modular»: vale la primera aparición.
        if "Código Modular" in texto and codigo_modular is None:
            casillas = texto.split("Modular", 1)[1].split("Característica", 1)[0]
            codigo_modular = re.sub(r"\D", "", casillas) or None
        if "Nivel/Ciclo" in texto and nivel is None:
            nivel = _despues_de(palabras, "Nivel/Ciclo")
            grado = _despues_de(palabras, "Grado/Edad")
            seccion = _despues_de(palabras, "Sección")
        if "Modalidad" in palabras and modalidad is None:
            modalidad = _despues_de(palabras, "Modalidad")
    return Encabezado(
        anio, numero_ie, nombre_ie, codigo_modular, nivel, modalidad, grado, seccion, inicio, fin
    )


# --- Filas y resumen -----------------------------------------------------------------------


def _filas_de_pagina(caracteres: list[Caracter]) -> list[list[Caracter]]:
    """Grupos de caracteres por fila de la tabla, anclados al número de orden."""
    tope = 0.0
    for linea in _lineas([c for c in caracteres if 150 <= c["x0"] < 376]):
        if _unir(linea).startswith("Apellidos y Nombres"):
            tope = linea[0]["bottom"]
            break
    anclas = [
        linea
        for linea in _lineas([c for c in _en(caracteres, COL_ORDEN) if c["top"] > tope])
        if re.fullmatch(r"\d{1,4}", _unir(linea))
    ]
    filas = []
    for ancla in anclas:
        centro = (ancla[0]["top"] + ancla[0]["bottom"]) / 2
        alto = ancla[0]["bottom"] - ancla[0]["top"]
        filas.append(
            [
                c
                for c in caracteres
                if c["upright"]
                and abs((c["top"] + c["bottom"]) / 2 - centro) <= max(alto * 0.6, 3.0)
            ]
        )
    return filas


def _leer_fila(caracteres: list[Caracter]) -> FilaNomina | None:
    orden = int(_unir(_en(caracteres, COL_ORDEN)))
    documento = _en(caracteres, COL_DOCUMENTO)
    nombre = _en(caracteres, COL_NOMBRE)
    if not documento and not nombre:
        return None  # fila numerada vacía
    problemas: list[str] = []
    if any(c.get("ilegible") for c in caracteres):
        problemas.append("caracter_ilegible")

    letras = "".join(c["text"] for c in documento if c["text"].isalpha())
    numero = "".join(c["text"] for c in documento if c["text"].isdigit())
    tipo: str | None
    if letras == "DNI":
        tipo = "DNI"
    elif not letras and len(numero) == 14:
        tipo = "CODIGO_ESTUDIANTE"
    else:
        tipo = None
        problemas.append("documento_ilegible")

    texto_nombre = _unir(nombre)
    if texto_nombre.count(",") == 1:
        apellidos, nombres = (parte.strip() for parte in texto_nombre.split(","))
    else:
        apellidos, nombres = texto_nombre, ""
        problemas.append("nombre_sin_coma")

    partes = _unir(_en(caracteres, COL_NACIMIENTO)).split(" ")
    nacimiento = _fecha("/".join(partes)) if len(partes) == 3 else None
    if nacimiento is None:
        problemas.append("fecha_nacimiento_ilegible")

    sexo = _unir(_en(caracteres, COL_SEXO)) or None
    situacion = _unir(_en(caracteres, COL_SITUACION)) or None
    return FilaNomina(
        orden=orden,
        tipo_documento=tipo,
        numero_documento=numero,
        apellidos=apellidos,
        nombres=nombres,
        fecha_nacimiento=nacimiento,
        sexo=sexo if sexo in {"H", "M"} else None,
        situacion=situacion if situacion in SITUACIONES else None,
        problemas=problemas,
    )


def _leer_resumen(lineas: Iterable[list[Caracter]]) -> Resumen | None:
    valores: dict[str, int] = {}
    for linea in lineas:
        palabras = _palabras(linea)
        if (
            len(palabras) >= 2
            and palabras[0] in ("Hombres", "Mujeres", "Total")
            and palabras[1].isdigit()
        ):
            valores.setdefault(palabras[0], int(palabras[1]))
    if set(valores) != {"Hombres", "Mujeres", "Total"}:
        return None
    return Resumen(valores["Hombres"], valores["Mujeres"], valores["Total"])


def _clave(fila: FilaNomina) -> tuple[Any, ...]:
    return (
        fila.tipo_documento,
        fila.numero_documento,
        fila.apellidos,
        fila.nombres,
        fila.fecha_nacimiento,
        fila.sexo,
        fila.situacion,
    )


# --- Lectura completa -------------------------------------------------------------------------


def leer_nomina(contenido: bytes) -> Nomina:
    if not contenido.startswith(b"%PDF-"):
        raise NominaRechazadaError(
            "formato_no_admitido",
            "El archivo no es un PDF. Solo se admite la nómina PDF de SIAGIE.",
        )
    try:
        with pdfplumber.open(io.BytesIO(contenido)) as pdf:
            if len(pdf.pages) > MAX_PAGINAS:
                raise NominaRechazadaError(
                    "pdf_demasiado_grande", f"La nómina tiene más de {MAX_PAGINAS} páginas."
                )
            paginas = [list(p.chars) for p in pdf.pages]
    except PdfminerException as exc:
        causa = exc.args[0] if exc.args else None
        if isinstance(causa, (PDFPasswordIncorrect, PDFEncryptionError)):
            raise NominaRechazadaError(
                "pdf_protegido", "El PDF está protegido con contraseña."
            ) from exc
        raise NominaRechazadaError("pdf_danado", "El PDF está dañado o no se puede leer.") from exc
    except (PDFSyntaxError, ValueError, KeyError, TypeError) as exc:
        raise NominaRechazadaError("pdf_danado", "El PDF está dañado o no se puede leer.") from exc

    if sum(len(p) for p in paginas) == 0:
        raise NominaRechazadaError(
            "pdf_escaneado",
            "El PDF no tiene texto (parece escaneado). Descarga la nómina original de SIAGIE.",
        )
    desplazadas = fuentes_desplazadas(c for p in paginas for c in p)
    paginas = [normalizar_caracteres(p, desplazadas) for p in paginas]

    encabezado = leer_encabezado(paginas[0])
    if encabezado.anio is None or encabezado.grado is None or encabezado.seccion is None:
        raise NominaRechazadaError(
            "nomina_incompatible",
            "El PDF no tiene la estructura de la Nómina de Matrícula de SIAGIE.",
        )

    filas: list[FilaNomina] = []
    for caracteres in paginas:
        for grupo in _filas_de_pagina(caracteres):
            fila = _leer_fila(grupo)
            if fila is not None:
                filas.append(fila)
    if len(filas) > MAX_FILAS:
        raise NominaRechazadaError(
            "pdf_demasiado_grande", f"La nómina tiene más de {MAX_FILAS} filas."
        )

    resumen = _leer_resumen(linea for p in paginas for linea in _lineas(p))
    if resumen is None:
        raise NominaRechazadaError(
            "nomina_sin_resumen",
            "No se encontró el «Resumen» de la nómina (Hombres, Mujeres, Total).",
        )

    # Filas idénticas repetidas: se cuentan una vez (N-19).
    # El mismo documento con datos distintos rechaza la nómina.
    unicas: list[FilaNomina] = []
    por_documento: dict[tuple[str | None, str], FilaNomina] = {}
    repetidas = 0
    for fila in filas:
        previa = (
            por_documento.get((fila.tipo_documento, fila.numero_documento))
            if fila.numero_documento
            else None
        )
        if previa is None:
            if fila.numero_documento:
                por_documento[(fila.tipo_documento, fila.numero_documento)] = fila
            unicas.append(fila)
        elif _clave(previa) == _clave(fila):
            previa.repetida_en.append(fila.orden)
            repetidas += 1
        else:
            raise NominaRechazadaError(
                "documento_repetido",
                f"Las filas {previa.orden} y {fila.orden} tienen el mismo documento "
                "con datos distintos. "
                "Revisa la nómina en SIAGIE.",
            )

    if resumen.hombres + resumen.mujeres != resumen.total:
        raise NominaRechazadaError(
            "conteo_no_coincide", "El «Resumen» de la nómina no suma: Hombres + Mujeres ≠ Total."
        )
    sexos = Counter(f.sexo for f in unicas)
    if len(unicas) != resumen.total or (
        sexos["H"] + sexos["M"] == len(unicas)
        and (sexos["H"], sexos["M"]) != (resumen.hombres, resumen.mujeres)
    ):
        raise NominaRechazadaError(
            "conteo_no_coincide",
            f"Se leyeron {len(unicas)} estudiantes y el «Resumen» indica {resumen.total} "
            f"({resumen.hombres} hombres y {resumen.mujeres} mujeres). "
            "La nómina no se puede importar.",
        )
    return Nomina(encabezado, unicas, resumen, len(paginas), repetidas)
