# Locust no trae tipos: sus decoradores y HttpUser llegan como Any.
# mypy: disable-error-code="untyped-decorator,misc"
"""Prueba de carga de la DEMO (RNF-07, 09-12-2026): varios escáneres a la vez.

Cada usuario de Locust es un DISPOSITIVO que escanea carnets con la cuenta del auxiliar
(`POST /api/v1/asistencia/ingresos/qr`). Los carnets salen de una sola fila barajada y
compartida: cada carnet nuevo se escanea una vez. Además, 1 de cada 10 lecturas repite un
carnet ya escaneado (el estudiante pasa dos veces); la respuesta debe ser «DUPLICADO».

Cuenta como FALLO: un carnet nuevo que no queda «CONFIRMADO» y una repetición que no da
«DUPLICADO» (o cualquier respuesta que no sea 201). Al terminar, comparar los confirmados con
la cantidad de ingresos por QR de hoy en la base (sin pérdidas ni duplicados).

SÍ ESCRIBE: registra ingresos de hoy (datos ficticios). Requiere que el escaneo esté dentro
de la ventana de QR (06:30-13:00 en la demo, o una excepción de horario del día).
NUNCA contra el piloto: se niega si el host no es el sitio de la demo.

Los carnets de la demo de la nube tienen un código derivado de DEMO_TOKEN_BASE (ver
supabase/demo/semilla_demo.sql); los 5 carnets fijos del guion no se usan.

Uso (desde backend/; http://localhost:8089):
    uvx --from locust --with httpx locust -f scripts/carga/escaner.py
Ritmo: una lectura cada 1,5 a 3 s por dispositivo (cámara + ver el resultado). Con
ESCANER_SIN_PAUSA=1, sin pausa (prueba de esfuerzo).
"""

import hashlib
import itertools
import os
import secrets
import threading
import time
import uuid
from collections import deque
from pathlib import Path
from typing import Any

import httpx
from locust import HttpUser, between, constant, events, task
from locust.exception import StopUser

SITIO = "https://asistencia-qr-demo.pages.dev"
REF_DEMO = "oystxfivkjvnipcjwldb"
CONFIG = Path.home() / ".config" / "asistencia-qr"
AGENTE = "prueba-carga-demo/1.0"
# Carnets con token fijo en la semilla (guion): no se derivan de DEMO_TOKEN_BASE.
FIJOS = {"1A-01", "1B-01", "2A-01", "1A-03", "1A-06"}
REPETIR = 0.1
# Carnets ya escaneados hoy antes de la prueba, separados por comas (ej. «5D-07»).
OMITIR = {c.strip() for c in os.environ.get("ESCANER_OMITIR", "").split(",") if c.strip()}

_token: dict[str, str] = {}
_cola: deque[str] = deque()
_escaneados: deque[str] = deque(maxlen=200)
_candado = threading.Lock()
_contador = itertools.count()


def _leer_env(ruta: Path) -> dict[str, str]:
    valores = {}
    for linea in ruta.read_text(encoding="utf-8").splitlines():
        if "=" in linea and not linea.lstrip().startswith("#"):
            clave, _, valor = linea.partition("=")
            valores[clave.strip()] = valor.strip()
    return valores


def _get_json(cliente: httpx.Client, ruta: str, **params: str | int) -> Any:
    # Reintenta: dentro de Locust (gevent) la búsqueda del nombre a veces falla un momento.
    for intento in range(5):
        try:
            respuesta = cliente.get(f"{SITIO}/api/v1{ruta}", params=params or None)
            respuesta.raise_for_status()
            return respuesta.json()
        except httpx.TransportError:
            if intento == 4:
                raise
            time.sleep(2)
    return None


def codigo_carnet(base: str, clave: str) -> str:
    """El mismo código que la semilla: 'CARGA' + 24 hex de sha256(base:clave) en mayúsculas."""
    return "CARGA" + hashlib.sha256(f"{base}:{clave}".encode()).hexdigest()[:24].upper()


@events.test_start.add_listener
def _preparar(environment: Any, **_: object) -> None:
    """Una sola vez: ingresa como auxiliar y arma la fila de carnets de todas las aulas."""
    if environment.host and environment.host.rstrip("/") != SITIO:
        raise SystemExit(f"Solo contra la demo ({SITIO}); nunca contra el piloto.")
    if _cola:
        return
    claves = _leer_env(CONFIG / "sustentacion.env")
    base = claves.get("DEMO_TOKEN_BASE", "")
    if not base:
        raise SystemExit("Falta DEMO_TOKEN_BASE en sustentacion.env.")
    cuentas = {
        partes[0]: (partes[1], partes[2])
        for partes in (
            linea.split()
            for linea in (CONFIG / "sustentacion_cuentas.txt").read_text().splitlines()
        )
        if len(partes) >= 3
    }
    correo, clave = cuentas["auxiliar"]
    ingreso = httpx.post(
        f"https://{REF_DEMO}.supabase.co/auth/v1/token?grant_type=password",
        json={"email": correo, "password": clave},
        headers={"apikey": claves["SUPABASE_PUBLISHABLE_KEY"], "User-Agent": AGENTE},
        timeout=30,
    )
    ingreso.raise_for_status()
    _token["auxiliar"] = ingreso.json()["access_token"]
    codigos = []
    with httpx.Client(
        headers={"Authorization": f"Bearer {_token['auxiliar']}", "User-Agent": AGENTE},
        timeout=90,
    ) as cliente:
        anios = _get_json(cliente, "/anios")
        activo = next((a for a in anios if a.get("estado") == "ACTIVO"), anios[0])
        for aula in _get_json(cliente, f"/anios/{activo['id']}/aulas"):
            pagina = _get_json(cliente, "/estudiantes", aula_id=aula["id"], limite=1)
            for n in range(1, int(pagina["total"]) + 1):
                clave_carnet = f"{aula['grado']}{aula['seccion']}-{n:02d}"
                if clave_carnet not in FIJOS | OMITIR:
                    codigos.append(codigo_carnet(base, clave_carnet))
    secrets.SystemRandom().shuffle(codigos)
    _cola.extend(codigos)


class Escaner(HttpUser):
    host = SITIO
    wait_time = constant(0) if os.environ.get("ESCANER_SIN_PAUSA") else between(1.5, 3)

    def on_start(self) -> None:
        self.client.headers["Authorization"] = f"Bearer {_token['auxiliar']}"
        self.client.headers["User-Agent"] = AGENTE

    @task
    def escanear(self) -> None:
        with _candado:
            repetir = bool(_escaneados) and secrets.randbelow(100) < REPETIR * 100
            if repetir:
                codigo = secrets.choice(list(_escaneados))
            elif _cola:
                codigo = _cola.popleft()
            else:
                raise StopUser  # se acabaron los carnets: este dispositivo para
        esperado = "DUPLICADO" if repetir else "CONFIRMADO"
        nombre = "Escaneo · repetido" if repetir else "Escaneo · nuevo"
        with self.client.post(
            "/api/v1/asistencia/ingresos/qr",
            json={"operation_id": str(uuid.uuid4()), "token": codigo},
            name=nombre,
            catch_response=True,
        ) as respuesta:
            if respuesta.status_code != 201:
                respuesta.failure(f"HTTP {respuesta.status_code}")
                return
            resultado = respuesta.json().get("resultado")
            if resultado != esperado:
                respuesta.failure(f"esperaba {esperado}, llegó {resultado}")
                return
            respuesta.success()
        if not repetir:
            with _candado:
                _escaneados.append(codigo)
                next(_contador)


@events.test_stop.add_listener
def _resumen(**_: object) -> None:
    print(f"Carnets nuevos confirmados: {next(_contador)}; quedan en la fila: {len(_cola)}")


if os.environ.get("LOCUST_SOLO_COMPROBAR"):
    _preparar(type("E", (), {"host": SITIO})())
    print("ingreso ok; carnets en la fila:", len(_cola))
