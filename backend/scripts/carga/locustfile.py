# Locust no trae tipos: sus decoradores y HttpUser llegan como Any.
# mypy: disable-error-code="untyped-decorator,misc"
"""Prueba de carga de la DEMO de la sustentación (RNF-07, 08-12-2026): personas abriendo el sistema.

Cada «persona» simulada es una cuenta del personal (administración, auxiliar o docente, por
turnos) que abre Inicio (las mismas consultas que hace la pantalla), la lista de Estudiantes y
la Asistencia del día de un aula, con una pausa de 3 a 8 s entre pantallas, como una persona.
Solo LEE: no cambia ningún dato.

NUNCA contra el piloto: se niega si el host no es el sitio de la demo.

Uso (desde backend/; abre http://localhost:8089 con gráficos en vivo):
    uvx --from locust --with httpx locust -f scripts/carga/locustfile.py
Sin ventana, con informe HTML:
    uvx --from locust --with httpx locust -f scripts/carga/locustfile.py \
        --headless -u 25 -r 5 -t 2m --html /tmp/carga_25.html

Claves y cuentas: ~/.config/asistencia-qr/sustentacion.env y sustentacion_cuentas.txt (600);
nunca se imprimen.
"""

import itertools
import os
import secrets
from datetime import datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import httpx
from locust import HttpUser, between, events, task

SITIO = "https://asistencia-qr-demo.pages.dev"
REF_DEMO = "oystxfivkjvnipcjwldb"
CONFIG = Path.home() / ".config" / "asistencia-qr"
ROLES = ("admin", "auxiliar", "docente")

_tokens: dict[str, str] = {}
_anio: dict[str, str] = {}
_aulas: list[str] = []
_turno = itertools.cycle(ROLES)
# Cloudflare rechaza (403) el identificador por defecto de Python (urllib).
AGENTE = "prueba-carga-demo/1.0"


def _leer_env(ruta: Path) -> dict[str, str]:
    valores = {}
    for linea in ruta.read_text(encoding="utf-8").splitlines():
        if "=" in linea and not linea.lstrip().startswith("#"):
            clave, _, valor = linea.partition("=")
            valores[clave.strip()] = valor.strip()
    return valores


def _post_json(url: str, cuerpo: dict[str, str], cabeceras: dict[str, str]) -> Any:
    respuesta = httpx.post(
        url, json=cuerpo, headers={"User-Agent": AGENTE, **cabeceras}, timeout=30
    )
    respuesta.raise_for_status()
    return respuesta.json()


def _get_json(ruta: str, token: str) -> Any:
    respuesta = httpx.get(
        f"{SITIO}/api/v1{ruta}",
        headers={"Authorization": f"Bearer {token}", "User-Agent": AGENTE},
        timeout=60,
    )
    respuesta.raise_for_status()
    return respuesta.json()


@events.test_start.add_listener
def _ingresar(environment: Any, **_: object) -> None:
    """Una sola vez: ingresa con las 3 cuentas (Auth limita los ingresos seguidos)."""
    if environment.host and environment.host.rstrip("/") != SITIO:
        raise SystemExit(f"Solo contra la demo ({SITIO}); nunca contra el piloto.")
    claves = _leer_env(CONFIG / "sustentacion.env")
    cuentas = {
        partes[0]: (partes[1], partes[2])
        for partes in (
            linea.split()
            for linea in (CONFIG / "sustentacion_cuentas.txt").read_text().splitlines()
        )
        if len(partes) >= 3
    }
    for rol in ROLES:
        correo, clave = cuentas[rol]
        datos = _post_json(
            f"https://{REF_DEMO}.supabase.co/auth/v1/token?grant_type=password",
            {"email": correo, "password": clave},
            {"apikey": claves["SUPABASE_PUBLISHABLE_KEY"]},
        )
        _tokens[rol] = datos["access_token"]
    anios = _get_json("/anios", _tokens["admin"])
    if not isinstance(anios, list) or not anios:
        raise SystemExit("La demo no tiene años escolares.")
    activo = next((a for a in anios if a.get("estado") == "ACTIVO"), anios[0])
    _anio["id"] = activo["id"]
    aulas = _get_json(f"/anios/{activo['id']}/aulas", _tokens["admin"])
    if not isinstance(aulas, list):
        raise SystemExit("No se pudieron leer las aulas de la demo.")
    _aulas.extend(a["id"] for a in aulas)


class PersonaDelPersonal(HttpUser):
    host = SITIO
    wait_time = between(3, 8)

    def on_start(self) -> None:
        self.rol = next(_turno)
        self.client.headers["Authorization"] = f"Bearer {_tokens[self.rol]}"
        self.client.headers["User-Agent"] = AGENTE

    def _get(self, ruta: str, nombre: str, **params: object) -> None:
        self.client.get(f"/api/v1{ruta}", params=params or None, name=nombre)

    @task(3)
    def abrir_inicio(self) -> None:
        hoy = datetime.now(ZoneInfo("America/Lima")).date().isoformat()
        anio = _anio["id"]
        self._get("/sesion/yo", "Inicio · sesión")
        self._get("/anios", "Inicio · años")
        for grado in range(1, 6):
            self._get(
                "/estudiantes",
                "Inicio · matriculados por grado",
                anio_id=anio,
                grado=grado,
                limite=1,
            )
        self._get(f"/anios/{anio}/calendario", "Inicio · calendario")
        self._get("/avisos", "Inicio · avisos", solo_no_leidos="false")
        if self.rol != "docente":
            self._get(
                "/reportes/estadisticas",
                "Inicio · asistencia de hoy",
                desde=hoy,
                hasta=hoy,
                alcance="SECUNDARIA",
            )
            self._get("/asistencia/suspensiones/vigentes", "Inicio · suspendidos", fecha=hoy)
            self._get(
                "/asistencia/casos-revision",
                "Inicio · casos",
                estado="ABIERTO",
                limite=1,
                desplazamiento=0,
            )
            self._get(
                "/asistencia/alertas",
                "Inicio · alertas",
                estado="ABIERTA",
                limite=1,
                desplazamiento=0,
            )

    @task(2)
    def abrir_estudiantes(self) -> None:
        self._get("/estudiantes", "Estudiantes · lista", anio_id=_anio["id"], limite=20)

    @task(2)
    def abrir_asistencia_del_dia(self) -> None:
        if self.rol == "docente" or not _aulas:
            return
        hoy = datetime.now(ZoneInfo("America/Lima")).date().isoformat()
        self._get(
            "/asistencia/relacion",
            "Asistencia del día · un aula",
            fecha=hoy,
            aula_id=secrets.choice(_aulas),
        )


if os.environ.get("LOCUST_SOLO_COMPROBAR"):
    _ingresar(type("E", (), {"host": SITIO})())
    print("ingreso ok:", sorted(_tokens), "aulas:", len(_aulas))
