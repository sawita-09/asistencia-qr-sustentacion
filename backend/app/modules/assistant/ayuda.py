"""Preguntas sobre el sistema: «¿para qué sirve…?», «¿cómo uso…?» (pedido de la responsable,
04-12-2026).

El asistente responde con lo que YA dice la ayuda (frontend/src/ayuda/capitulos, exportado a
ayuda_capitulos.json con scripts/exportar_ayuda_asistente.py): para qué sirve la pantalla y sus
pasos. Nada se inventa. El capítulo se busca por parecido entre la pregunta y el título, los
sinónimos y la descripción de cada capítulo (palabras y fragmentos de 4 letras, que toleran
errores de tipeo).
"""

import json
import math
import re
from collections import Counter
from dataclasses import dataclass
from functools import cache
from pathlib import Path

from app.modules.assistant.extraer import normalizar

ARCHIVO = Path(__file__).with_name("ayuda_capitulos.json")

# Cómo llama el personal a cada pantalla, además de su título.
SINONIMOS: dict[str, str] = {
    "acceso": "ingresar entrar contraseña clave olvide mi contraseña recuperar cuenta login",
    "inicio": "inicio pantalla principal resumen de hoy",
    "avisos": "avisos campana notificaciones",
    "avisos-celular": "avisos en el celular notificaciones push telefono",
    "escaner": "escaner escanear qr camara lector marcar ingreso pasar carnet",
    "registro-manual": "registro manual a mano sin carnet sin escaner marcar manualmente",
    "movimientos": "movimientos salidas retornos permiso salida anticipada retiro",
    "pendientes-salida": "pendientes de salida no marcaron salida",
    "cierre-dia": "cierre del dia cerrar el dia cerrar asistencia",
    "cierre-mensual": "cierre mensual cerrar el mes",
    "corregir-asistencia": "corregir asistencia cambiar marca error editar asistencia",
    "justificaciones": "justificaciones justificar falta justificada justificante",
    "suspensiones": "suspensiones suspender suspendidos suspension",
    "casos-revision": "casos en revision lecturas dudosas escaner dudas",
    "alertas": "alertas de asistencia riesgo rachas patrones seguimiento",
    "reporte-mensual": "reporte mensual excel del mes registro auxiliar letras",
    "estadisticas": "estadisticas porcentajes graficos comparar aulas grados",
    "actividad": "actividad quien hizo que historial de acciones del personal",
    "auditoria": "auditoria registro de cambios quien cambio",
    "estudiantes": "estudiantes alumnos lista registrar estudiante matricula nuevo alumno",
    "estudiantes-sin-aula": "estudiantes sin aula sin seccion",
    "ficha-estudiante": "ficha del estudiante datos del alumno calendario del estudiante",
    "importar-nominas": "importar nomina siagie pdf cargar alumnos subir lista",
    "carnets": "carnets qr imprimir credencial fotocheck",
    "solicitudes-apoderados": "solicitudes apoderados padres vincular aprobar familia",
    "personal": "personal cuentas docentes invitar usuario auxiliares",
    "asignacion-docente": "asignacion docente tutor tutoria cursos aulas del docente",
    "ficha-personal": "mi cuenta mis datos perfil",
    "incidencias": "incidencias reportar problema reporte de docente",
    "calendario": "calendario feriados dias no laborables vacaciones dias sin clases",
    "horarios": "horario hora de entrada tolerancia hora de salida",
    "bloqueos": "bloqueos bloquear dias",
    "anios-aulas": "año escolar años aulas secciones crear aula",
    "institucion": "institucion colegio datos del colegio logo",
    "configuracion": "configuracion ajustes",
    "tareas-automaticas": "tareas automaticas cierre automatico procesos",
    "asistente": "asistente ia chat preguntas inteligencia artificial",
    "mi-familia": "mi familia hijos",
    "asistencia-hijo": "asistencia de mi hijo",
    "registro-familia": "registro de familia crear cuenta padre",
}

# «¿Para qué sirve…?», «¿cómo uso…?»: preguntas sobre el sistema, no sobre los datos.
EXPLICAR = re.compile(
    r"^(?:y )?(?:para que (?:sirve|sirven|es|son|se usa)|que (?:es|son|hace|significa)"
    r"|como (?:funciona|funcionan|uso|se usa|usar|hago|se hace|lleno|reviso|realizo|creo|registro"
    r"|agrego|pongo|cambio|configuro|anulo|elimino|borro|edito|corrijo|justifico|imprimo"
    r"|descargo|apruebo|invito|asigno|importo|subo|cierro|abro|genero|activo|desactivo"
    r"|suspendo|levanto|marco|escaneo|reporto|veo|saco|puedo|se puede|podria|debo)"
    r"|en que consiste|explicame|explica|ensename|enseñame|donde (?:veo|esta|encuentro)"
    r"|ayudame (?:con|a usar)|como puedo (?:usar|ver))\b"
)
_RELLENO = re.compile(
    r"\b(?:para|que|sirve|sirven|es|son|se|usa|como|funciona|uso|usar|hago|hace|la|el|los|las"
    r"|de|del|en|un|una|me|mi|explicame|pantalla|opcion|modulo|sistema|donde|veo|esta|y|a|al"
    r"|lo|por|favor|paso)\b"
)
MINIMO = 0.18
# Sin «para qué sirve…», solo si se parece mucho («relación de presenciales»): las frases ajenas
# al colegio quedan por debajo (0,26 la más alta con las de prueba).
MINIMO_SIN_PREGUNTA = 0.3


@dataclass(frozen=True)
class Capitulo:
    id: str
    titulo: str
    roles: tuple[str, ...] | None  # None = todo el personal; () = solo familia
    rutas: tuple[str, ...]
    para_que: str
    quien: str
    pasos: tuple[str, ...]
    recorrido: bool

    def lo_usa(self, roles: frozenset[str]) -> bool:
        return self.roles is None or bool(set(self.roles) & roles)

    @property
    def pantalla(self) -> str | None:
        """La ruta para abrirla (sin parámetros como «:id»)."""
        return next((r for r in self.rutas if ":" not in r), None)


def _rasgos(texto: str) -> Counter[str]:
    palabras = [p for p in re.findall(r"[a-zñ0-9]+", texto) if len(p) > 1]
    cuenta: Counter[str] = Counter(f"w:{p}" for p in palabras)
    for palabra in palabras:
        relleno = f" {palabra} "
        cuenta.update(f"c:{relleno[i : i + 4]}" for i in range(len(relleno) - 3))
    return cuenta


class Buscador:
    def __init__(self, capitulos: list[Capitulo]) -> None:
        self.capitulos = capitulos
        documentos = []
        for c in capitulos:
            # El título y los sinónimos pesan más que la descripción.
            texto = normalizar(
                f"{c.titulo} {c.titulo} {c.titulo} {SINONIMOS.get(c.id, '')} "
                f"{SINONIMOS.get(c.id, '')} {c.id.replace('-', ' ')} {c.para_que}"
            )
            documentos.append(_rasgos(texto))
        aparece: Counter[str] = Counter()
        for documento in documentos:
            aparece.update(documento.keys())
        total = len(documentos)
        self._idf = {r: math.log((1 + total) / (1 + n)) + 1 for r, n in aparece.items()}
        self._vectores = [self._vector(d) for d in documentos]

    def _vector(self, cuenta: Counter[str]) -> dict[str, float]:
        valores = {r: (1 + math.log(n)) * self._idf[r] for r, n in cuenta.items() if r in self._idf}
        norma = math.sqrt(sum(v * v for v in valores.values())) or 1.0
        return {r: v / norma for r, v in valores.items()}

    def buscar(self, frase: str, minimo: float = MINIMO) -> Capitulo | None:
        consulta = _RELLENO.sub(" ", normalizar(frase))
        vector = self._vector(_rasgos(consulta))
        if not vector:
            return None
        puntajes = [
            sum(v * documento.get(r, 0.0) for r, v in vector.items())
            for documento in self._vectores
        ]
        mejor = max(range(len(puntajes)), key=puntajes.__getitem__)
        return self.capitulos[mejor] if puntajes[mejor] >= minimo else None


@cache
def buscador() -> Buscador:
    crudos = json.loads(ARCHIVO.read_text(encoding="utf-8"))
    return Buscador(
        [
            Capitulo(
                id=c["id"],
                titulo=c["titulo"],
                roles=None if c["roles"] is None else tuple(c["roles"]),
                rutas=tuple(c["rutas"]),
                para_que=c["para_que"],
                quien=c["quien"],
                pasos=tuple(c["pasos"]),
                recorrido=bool(c["recorrido"]),
            )
            for c in crudos
            if c["roles"] != []  # los de solo familia no se ofrecen al personal
        ]
    )


def es_pregunta_sobre_el_sistema(frase: str) -> bool:
    return bool(EXPLICAR.match(normalizar(frase).lstrip("¿¡ ")))
