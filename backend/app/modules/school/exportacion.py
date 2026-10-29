"""Exportación verificada de un año cerrado (N-191): un ZIP con el Excel definitivo de
cada aula y mes más `resumen.json`, y la huella SHA-256 del conjunto. El archivo no se
guarda en el servidor; la base registra la huella."""

import hashlib
import json
from dataclasses import dataclass
from datetime import UTC, date, datetime
from io import BytesIO
from typing import Any
from zipfile import ZIP_DEFLATED, ZipFile

from app.modules.reports.excel import construir_excel, nombre_archivo
from app.modules.reports.schemas import ReporteMensual


@dataclass(frozen=True)
class ArchivoExportado:
    archivo: str
    huella: str
    bytes: int


@dataclass(frozen=True)
class Exportado:
    contenido: bytes
    huella: str
    archivos: list[ArchivoExportado]


def meses_del_anio(inicio: date, fin: date) -> list[date]:
    """Primer día de cada mes entre el inicio y el fin del año escolar."""
    meses: list[date] = []
    mes = inicio.replace(day=1)
    while mes <= fin:
        meses.append(mes)
        mes = (mes.replace(day=28) + (date.resolution * 4)).replace(day=1)
    return meses


def armar_zip(anio: int, reportes: list[ReporteMensual]) -> Exportado:
    """Un Excel por reporte (ya filtrados: solo los que tienen aulas) y el resumen."""
    archivos: list[ArchivoExportado] = []
    cuerpo = BytesIO()
    with ZipFile(cuerpo, "w", ZIP_DEFLATED) as zip_:
        for reporte in reportes:
            contenido = construir_excel(reporte)
            nombre = nombre_archivo(reporte, "AULA")
            zip_.writestr(nombre, contenido)
            archivos.append(
                ArchivoExportado(nombre, hashlib.sha256(contenido).hexdigest(), len(contenido))
            )
        resumen: dict[str, Any] = {
            "anio": anio,
            "generado_en": datetime.now(UTC).isoformat(),
            "archivos": [a.__dict__ for a in archivos],
        }
        zip_.writestr("resumen.json", json.dumps(resumen, ensure_ascii=False, indent=2))
    contenido_zip = cuerpo.getvalue()
    return Exportado(contenido_zip, hashlib.sha256(contenido_zip).hexdigest(), archivos)
