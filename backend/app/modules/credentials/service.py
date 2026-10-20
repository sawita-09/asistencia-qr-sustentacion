"""Emisión de carnets: tokens, huellas y coordinación con la RPC.

- El token en claro se genera aquí con `secrets`, se imprime en el PDF y se
  descarta: a la base solo llega su huella SHA-256 (RF-QR-01, Base §11.3).
- La RPC es idempotente sobre el contenido de negocio. Si un reintento devuelve
  un lote anterior (huella distinta de la de este intento), el PDF ya no se
  puede regenerar: se responde 409 y la persona debe reponer los carnets.
"""

import asyncio
import hashlib
import secrets
import string
from datetime import datetime
from typing import Any
from uuid import UUID

from app.core.errors import ApiError
from app.core.supabase import SupabaseClient
from app.modules.credentials.pdf import Carnet, generar_pdf
from app.modules.credentials.schemas import EmisionEntrada

# Solo mayúsculas y dígitos (lectores USB con cualquier distribución, RF-QR-01).
ALFABETO_TOKEN = string.ascii_uppercase + string.digits
# 25 caracteres de un alfabeto de 36 ≈ 129 bits de entropía (≥ 128).
LONGITUD_TOKEN = 25


def generar_token() -> str:
    return "".join(secrets.choice(ALFABETO_TOKEN) for _ in range(LONGITUD_TOKEN))


def huella_token(token: str) -> str:
    """La misma huella que calcula `api.credencial_resolver` (SHA-256 del token en UTF-8)."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def huella_lote(huellas: list[str]) -> str:
    return hashlib.sha256(",".join(sorted(huellas)).encode("utf-8")).hexdigest()


async def emitir_carnets(
    cliente: SupabaseClient, token: str, request_id: str, datos: EmisionEntrada
) -> tuple[bytes, dict[str, Any]]:
    """Registra la emisión en la base y devuelve el PDF (bytes) y el lote."""
    tokens: dict[UUID, str] = {estudiante: generar_token() for estudiante in datos.estudiantes}
    huellas = {estudiante: huella_token(t) for estudiante, t in tokens.items()}
    mi_huella = huella_lote(list(huellas.values()))

    lote = await cliente.rpc(
        "credenciales_emitir",
        {
            "p_operation_id": str(datos.operation_id),
            "p_items": [
                {"estudiante_id": str(estudiante), "token_hash": huellas[estudiante]}
                for estudiante in datos.estudiantes
            ],
            "p_reposicion": datos.reposicion,
            "p_motivo": datos.motivo,
            "p_huella_lote": mi_huella,
        },
        token,
        request_id,
    )

    if lote.get("huella_lote") != mi_huella:
        # Reintento de una emisión ya registrada: los tokens de aquel PDF no existen aquí.
        raise ApiError(
            409,
            "emision_sin_pdf",
            "Esta emisión ya se había registrado y su PDF no se puede volver a generar. "
            "Si no lo descargaste, repón los carnets para obtener uno nuevo.",
        )

    emitido_en = datetime.fromisoformat(str(lote["emitido_en"]))
    institucion = lote.get("institucion") or {}
    carnets = [
        Carnet(
            codigo=str(e["codigo"]),
            apellidos=str(e["apellidos"]),
            nombres=str(e["nombres"]),
            token=tokens[UUID(str(e["estudiante_id"]))],
            emitido_en=emitido_en,
            institucion=f"{institucion.get('nombre_ie', '')}".strip(),
            numero_ie=str(institucion.get("numero_ie", "")),
        )
        for e in lote.get("emitidas", [])
    ]
    pdf = await asyncio.to_thread(generar_pdf, carnets)
    tokens.clear()
    return pdf, lote
