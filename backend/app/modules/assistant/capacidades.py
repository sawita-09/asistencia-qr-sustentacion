"""«¿Qué puedo hacer?»: un resumen corto y concreto de lo que hace cada rol (pedido de la
responsable, 07-12-2026: la pregunta caía en una pantalla cualquiera).

Es una guía para la persona; los permisos reales los aplica la base. Si cambia lo que puede un
rol, cambiar también aquí (la prueba compara con los capítulos de la ayuda que ve cada rol).
"""

import re

from app.modules.assistant.extraer import normalizar

# «¿qué cosas puedo hacer?», «¿qué me deja hacer el sistema?», «¿para qué me sirve mi cuenta?»
_Q = r"(?:que|q|k)"
_PREGUNTA = re.compile(
    rf"\b(?:{_Q} (?:cosas |mas )?(?:puedo|podemos|se puede) hacer"
    rf"|{_Q} (?:me|nos) (?:deja|permite) hacer"
    r"|(?:para|pa) (?:que|q) (?:me )?sirve (?:mi cuenta|el sistema)"
    rf"|{_Q} (?:funciones|opciones|permisos) tengo"
    rf"|{_Q} puede hacer (?:un|el|la) (?:auxiliar|docente|administrador|tutor|tutora))\b"
)

PERFILES: dict[str, tuple[str, tuple[str, ...]]] = {
    "ADMIN": (
        "Como administrador puedes hacer todo lo del auxiliar y, además:",
        (
            "Invitar al personal y darle sus roles (Personal).",
            "Asignar a cada docente sus aulas y su tutoría (Docentes y sus aulas).",
            "Configurar el colegio: datos de la institución, años escolares y aulas, y bloqueos"
            " y habilitaciones del registro.",
            "Ver la auditoría de todos los cambios y lo que preguntan al asistente (Asistente IA).",
        ),
    ),
    "AUXILIAR": (
        "Como auxiliar puedes:",
        (
            "Registrar ingresos y salidas: con el Escáner QR o el Registro manual.",
            "Salidas antes de hora, regresos y permanencias (Salidas y regresos, Sin salida"
            " registrada).",
            "Cerrar el día y el mes; corregir asistencia, justificar faltas y registrar"
            " suspensiones.",
            "Revisar alertas, riesgo estimado y registros por revisar.",
            "Estudiantes: registrarlos, importar nóminas, imprimir carnets y aprobar a los"
            " apoderados.",
            "Ver y descargar la asistencia del día, el reporte mensual y las estadísticas.",
            "Cambiar el calendario, los horarios y las tareas automáticas.",
        ),
    ),
    "DOCENTE": (
        "Como docente puedes:",
        (
            "Ver la asistencia de hoy de las aulas donde dictas (Asistencia del día).",
            "Ver a los estudiantes de tus aulas y su ficha.",
            "Reportar una incidencia a los auxiliares (Incidencias).",
            "Si eres tutora o tutor de un aula, además: su historial y estadísticas, sus"
            " alertas y riesgo, los carnets y las solicitudes de sus apoderados.",
        ),
    ),
}

SOLO_ADMIN = (
    "Lo hace el administrador: crear años y aulas, cambiar los datos de la institución, poner"
    " bloqueos y habilitaciones, invitar al personal y asignar docentes."
)


def pregunta_que_puedo_hacer(frase: str) -> bool:
    return bool(_PREGUNTA.search(normalizar(frase)))


DEL_AUXILIAR = (
    "Y todo lo del auxiliar: registrar asistencia, cerrar el día y el mes, corregir y justificar,"
    " alertas y riesgo, estudiantes y carnets, reportes, calendario, horarios y tareas automáticas."
)


def que_puedo_hacer(roles: frozenset[str]) -> tuple[str, list[str]]:
    """El texto y las líneas para quien pregunta, según sus roles (el más amplio primero)."""
    if "ADMIN" in roles:
        titulo, lineas = PERFILES["ADMIN"]
        return titulo, [*lineas, DEL_AUXILIAR]
    if "AUXILIAR" in roles:
        titulo, lineas = PERFILES["AUXILIAR"]
        return titulo, [*lineas, SOLO_ADMIN]
    titulo, lineas = PERFILES["DOCENTE"]
    return titulo, list(lineas)
