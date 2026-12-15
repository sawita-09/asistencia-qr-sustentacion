"""Filtro de la frase antes de enviarla al modelo (Base §6.17, RF-ASE-01 y 02; ADR-18).

El personal escribe el nombre del estudiante en la pregunta. Aquí se reconoce, **dentro del
sistema**, y se reemplaza por [ESTUDIANTE]: se tapan los nombres de **todos** los estudiantes de
la institución (aunque la persona no pueda verlos, no deben salir), pero solo se ofrecen como
candidatos los que ella puede ver. Los
números de 7 o más dígitos, por [DOCUMENTO], y los correos, por [CORREO]. Tolera tildes,
mayúsculas y un error de tipeo por palabra (dos en palabras largas). Las palabras del dominio
(«tarde», «falta», «quinto»…) nunca se tapan, aunque un estudiante se llame así: no identifican a
nadie y el modelo las necesita.

La frase que se GUARDA (90 días, RF-ASE-13) tapa además los nombres del personal y de los
apoderados con [PERSONA] (frase_para_guardar; hallazgo 22, 15-12-2026). El modelo los sigue
recibiendo: las preguntas sobre el personal («¿qué aulas tiene el profe Ramírez?») los necesitan
y el modelo propio no saca la frase del sistema.
"""

import re
import unicodedata
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date
from uuid import UUID

MARCA_ESTUDIANTE = "[ESTUDIANTE]"
MARCA_DOCUMENTO = "[DOCUMENTO]"
MARCA_CORREO = "[CORREO]"
MARCA_PERSONA = "[PERSONA]"

# 7 o más dígitos (DNI antiguos, teléfonos fijos), aunque vengan separados por espacios, puntos
# o guiones. Las fechas con año se protegen antes (_FECHA_CON_ANIO).
_DOCUMENTO = re.compile(r"(?<!\d)(?:\d[ .-]?){6,}\d(?!\d)")
_CORREO = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
# Una fecha con año («08-11-2026», «08.11.2026», «8/11/2026», «2026-11-08»): no es un documento.
# Antes se tapaba y el asistente respondía por hoy sin avisar (hallazgo 19, 12-12-2026).
_FECHA_CON_ANIO = re.compile(
    r"(?<![\d.\-/])(?:"
    r"(?P<d>[0-3]?\d)(?P<s1>[-./])(?P<m>[01]?\d)(?P=s1)(?P<a>\d{4})"
    r"|(?P<a2>\d{4})(?P<s2>[-./])(?P<m2>[01]?\d)(?P=s2)(?P<d2>[0-3]?\d)"
    r")(?![\d]|[.\-/]\d)"
)


def _es_fecha(coincide: re.Match[str]) -> bool:
    if coincide.group("a"):
        anio, mes, dia = coincide.group("a", "m", "d")
    else:
        anio, mes, dia = coincide.group("a2", "m2", "d2")
    try:
        date(int(anio), int(mes), int(dia))
    except ValueError:
        return False
    return True


def tapar_documentos(frase: str) -> str:
    """Tapa los correos y los números de 7 o más dígitos, salvo las fechas válidas: un DNI de
    7 u 8 dígitos seguidos sigue tapándose, «08-11-2026» no."""
    frase = _CORREO.sub(MARCA_CORREO, frase)
    fechas: list[str] = []

    def guardar(coincide: re.Match[str]) -> str:
        if not _es_fecha(coincide):
            return coincide.group(0)
        fechas.append(coincide.group(0))
        return f"{chr(0xE100 + len(fechas) - 1)}"

    protegido = _FECHA_CON_ANIO.sub(guardar, frase)
    tapado = _DOCUMENTO.sub(MARCA_DOCUMENTO, protegido)
    return re.sub("(.)", lambda m: fechas[ord(m.group(1)) - 0xE100], tapado)


_PALABRA = re.compile(r"[^\W\d_]+(?:'[^\W\d_]+)?")
# Partículas de los nombres compuestos («De la Cruz»): no identifican por sí solas.
_PARTICULAS = frozenset({"de", "del", "la", "las", "los", "y", "e", "da", "di", "san", "santa"})


def _union(marca: str) -> re.Pattern[str]:
    """Marcas seguidas del mismo tipo («[ESTUDIANTE] de la [ESTUDIANTE]») se juntan en una."""
    return re.compile(
        re.escape(marca)
        + r"(?:[\s,]+(?:(?:"
        + "|".join(sorted(_PARTICULAS))
        + r")\s+)*"
        + re.escape(marca)
        + r")+",
        re.IGNORECASE,
    )


_UNION = _union(MARCA_ESTUDIANTE)
_UNION_PERSONA = _union(MARCA_PERSONA)

# Palabras del dominio y de uso común en las preguntas: no se tapan nunca.
_VOCABULARIO_TEXTO = """
    hoy ayer manana tarde temprano ahora ahorita hora horas dia dias semana semanas mes meses ano
    lunes martes miercoles jueves viernes sabado domingo enero febrero marzo abril mayo junio julio
    agosto septiembre setiembre octubre noviembre diciembre
    falta faltas falto faltaron faltan faltado faltando faltante faltantes inasistencia
    inasistencias asistencia asistencias asistio asistieron vino vinieron viene vienen llego
    llegaron llega llegan marco marcaron marca marcan marcado registro registrar registrado
    tardanza tardanzas tardon tardones puntual puntuales justificacion justificaciones justificar
    justifica justificado justificada justifico corregir correccion
    alumno alumnos alumna alumnas estudiante estudiantes chico chicos chica chicas nino ninos nina
    ninas joven jovenes hijo hija colegio escuela aula aulas grado grados seccion secciones
    primero primer segundo tercero tercer cuarto quinto secundaria
    reporte reportes carnet carnets alerta alertas salida salidas salio salieron fuera dentro
    cerrar cierre cierres cerrado cerro horario entrada tolerancia feriado clases clase
    apoderado apoderados papa papas mama mamas padre padres madre madres familia familias
    solicitud solicitudes ayuda porcentaje suspendido suspendida suspension activo activa caso
    casos revision lista dame ver mostrar muestra quiero saber descargar todos todas cuantos
    cuantas cuanto quien quienes que cual cuales como donde cuando esta estan este estos hay tiene
    tienen tuvo mas menos muy del los las el la de en por para con sin su sus mi mis un una unos
    unas al se le lo es son fue ya aun todavia algun alguno alguna algunos nuevo nueva nuevas
    nuevos pendiente pendientes internet buenos buenas dias hola gracias
    """
VOCABULARIO = frozenset(_VOCABULARIO_TEXTO.split())


@dataclass(frozen=True)
class EstudianteNombre:
    id: UUID
    apellidos: str
    nombres: str


@dataclass(frozen=True)
class FraseFiltrada:
    texto: str
    """Lo único que se envía al modelo."""
    candidatos: tuple[UUID, ...]
    """Estudiantes que coinciden con el nombre escrito: ninguno, uno o varios (pedir elegir)."""
    completo: bool = True
    """False si nadie reúne todas las palabras del nombre escrito («Juan Pérez» y solo hay
    Juanes y Pérez sueltos): entonces los candidatos son solo parecidos."""
    nombre_desconocido: bool = False
    """True si la frase parece nombrar a alguien que no está en la institución («faltas de Juan
    Pérez» sin ningún Juan ni Pérez): mejor decirlo que responder por toda la secundaria."""

    @property
    def menciona_estudiante(self) -> bool:
        return MARCA_ESTUDIANTE in self.texto


def normalizar(texto: str) -> str:
    sin_tildes = "".join(
        c for c in unicodedata.normalize("NFD", texto) if unicodedata.category(c) != "Mn"
    )
    return sin_tildes.lower()


def _distancia(a: str, b: str, maximo: int) -> int:
    """Distancia de edición con transposiciones (Damerau); se corta en maximo + 1."""
    if abs(len(a) - len(b)) > maximo:
        return maximo + 1
    anterior2: list[int] = []
    anterior = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        actual = [i] + [0] * len(b)
        for j in range(1, len(b) + 1):
            costo = 0 if a[i - 1] == b[j - 1] else 1
            actual[j] = min(anterior[j] + 1, actual[j - 1] + 1, anterior[j - 1] + costo)
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                actual[j] = min(actual[j], anterior2[j - 2] + 1)
        if min(actual) > maximo:
            return maximo + 1
        anterior2, anterior = anterior, actual
    return anterior[-1]


def _tolerancia(palabra: str) -> int:
    if len(palabra) >= 8:
        return 2
    if len(palabra) >= 4:
        return 1
    return 0


def _parecida(palabra: str, otra: str) -> bool:
    tolerancia = min(_tolerancia(palabra), _tolerancia(otra))
    return palabra == otra or (
        tolerancia > 0 and _distancia(palabra, otra, tolerancia) <= tolerancia
    )


def _palabras_de(estudiante: EstudianteNombre) -> set[str]:
    texto = normalizar(f"{estudiante.apellidos} {estudiante.nombres}")
    return {p for p in _PALABRA.findall(texto) if len(p) >= 3 and p not in _PARTICULAS}


class IndiceNombres:
    """Nombres y apellidos de los estudiantes que una persona puede ver, para buscar rápido.
    También sirve para las cuentas del personal y de los apoderados (de_personas)."""

    def __init__(self, estudiantes: Iterable[EstudianteNombre]) -> None:
        self._por_palabra: dict[str, set[UUID]] = {}
        self._palabras: dict[UUID, set[str]] = {}
        for estudiante in estudiantes:
            palabras = _palabras_de(estudiante)
            self._palabras[estudiante.id] = palabras
            for palabra in palabras:
                self._por_palabra.setdefault(palabra, set()).add(estudiante.id)

    @classmethod
    def de_personas(cls, personas: Iterable[tuple[str, str]]) -> "IndiceNombres":
        """(nombres, apellidos) de las cuentas, sin id: se numeran aquí solo para agruparlas."""
        return cls(
            EstudianteNombre(UUID(int=i), apellidos, nombres)
            for i, (nombres, apellidos) in enumerate(personas, start=1)
        )

    def junto_a(self, palabra: str, ids: set[UUID]) -> set[UUID]:
        """Junto a un nombre ya reconocido, otra palabra con hasta 2 errores («Dekgadi Galvez»),
        pero solo entre esos estudiantes: así no se confunde con palabras comunes."""
        if len(palabra) < 5 or palabra in VOCABULARIO or palabra in _PARTICULAS:
            return set()
        return {
            i
            for i in ids
            if any(
                abs(len(w) - len(palabra)) <= 2 and _distancia(palabra, w, 2) <= 2
                for w in self._palabras.get(i, ())
            )
        }

    def exactos(self, palabra: str) -> set[UUID]:
        """Estudiantes con ese nombre o apellido tal cual (aunque sea una palabra común)."""
        return set(self._por_palabra.get(palabra, ()))

    def buscar(self, palabra: str) -> set[UUID]:
        """Estudiantes con un nombre o apellido igual o parecido a la palabra."""
        if len(palabra) < 3 or palabra in VOCABULARIO or palabra in _PARTICULAS:
            return set()
        exactos = self._por_palabra.get(palabra)
        if exactos:
            return set(exactos)
        if _tolerancia(palabra) == 0:
            return set()
        # Una palabra mal escrita que se parece a una del vocabulario no se tapa («fatlaron»).
        if any(
            _parecida(palabra, comun)
            for comun in VOCABULARIO
            if abs(len(comun) - len(palabra)) <= 2
        ):
            return set()
        encontrados: set[UUID] = set()
        for nombre, ids in self._por_palabra.items():
            if abs(len(nombre) - len(palabra)) <= 2 and _parecida(palabra, nombre):
                encontrados |= ids
        return encontrados


def _reconocer(
    texto: str, indice: IndiceNombres
) -> tuple[list[re.Match[str]], list[str], dict[int, set[UUID]]]:
    """Las palabras de la frase (sin las marcas ya puestas), normalizadas, y cuáles son parte de
    un nombre del índice, con a quiénes corresponden."""
    palabras = [
        p for p in _PALABRA.finditer(texto) if texto[max(0, p.start() - 1) : p.start()] != "["
    ]
    normales = [normalizar(p.group(0)) for p in palabras]
    # Fuerte: nombre o apellido que no es una palabra común. Débil: palabra común que también
    # es un nombre («Marco», «Mayo»): solo se tapa pegada a otro nombre («Marco Quispe»).
    tapadas: dict[int, set[UUID]] = {}
    debiles: dict[int, set[UUID]] = {}
    for posicion, palabra in enumerate(normales):
        if ids := indice.buscar(palabra):
            tapadas[posicion] = ids
        elif palabra in VOCABULARIO and (ids := indice.exactos(palabra)):
            debiles[posicion] = ids
    # Una palabra con más errores pegada a un nombre reconocido, si es de esos mismos estudiantes.
    for posicion, palabra in enumerate(normales):
        if posicion in tapadas:
            continue
        for vecina in _vecinas(posicion, normales):
            if vecina in tapadas and (ids := indice.junto_a(palabra, tapadas[vecina])):
                tapadas[posicion] = ids
                break
    # Una palabra común se tapa solo pegada a un nombre del MISMO estudiante («Marco Huaman»;
    # no «Luis Mamani marco»), y cada palabra una sola vez por estudiante («Marco Huaman marco»).
    usadas: set[tuple[str, UUID]] = set()
    cambio = True
    while cambio:
        cambio = False
        for posicion in sorted(debiles):
            vecinos: set[UUID] = set()
            for vecina in _vecinas(posicion, normales):
                vecinos |= tapadas.get(vecina, set())
            comunes = {
                i for i in debiles[posicion] & vecinos if (normales[posicion], i) not in usadas
            }
            if comunes:
                tapadas[posicion] = comunes
                usadas |= {(normales[posicion], i) for i in comunes}
                del debiles[posicion]
                cambio = True
    return palabras, normales, tapadas


def _marcar(
    texto: str, palabras: Sequence[re.Match[str]], posiciones: Iterable[int], marca: str
) -> str:
    partes: list[str] = []
    ultimo = 0
    for posicion in sorted(posiciones):
        encontrada = palabras[posicion]
        partes += [texto[ultimo : encontrada.start()], marca]
        ultimo = encontrada.end()
    partes.append(texto[ultimo:])
    return "".join(partes)


def filtrar(
    frase: str, indice: IndiceNombres, visibles: frozenset[UUID] | None = None
) -> FraseFiltrada:
    """visibles: estudiantes que la persona puede ver (None = todos, administrador)."""
    texto = tapar_documentos(frase)
    palabras, normales, tapadas = _reconocer(texto, indice)
    filtrado = _UNION.sub(MARCA_ESTUDIANTE, _marcar(texto, palabras, tapadas, MARCA_ESTUDIANTE))
    # Se tapan los nombres de todos, pero quien no ve a todos (docente) recibe la MISMA respuesta
    # exista o no el nombre fuera de sus aulas (hallazgo 12, 12-12-2026): los candidatos y los
    # «parecidos» se buscan solo entre los que ve, y una palabra que solo es de estudiantes que
    # no ve cuenta como una palabra que no es de nadie.
    menciones = list(tapadas.values())
    if visibles is not None:
        # Una palabra que solo es de estudiantes que no ve cuenta como una del nombre que no
        # coincide con nadie (vacía), igual que una palabra con mayúscula que no es de nadie
        # junto al nombre («Rosa García» con Rosa en otra aula o sin ninguna Rosa): en los dos
        # casos se ofrecen los parecidos que sí ve, o nada.
        menciones = [ids & visibles for ids in menciones]
        menciones += [
            set()
            for posicion, original in enumerate(palabras)
            if posicion not in tapadas
            and any(v in tapadas for v in _vecinas(posicion, normales))
            and _otra_parte_del_nombre(original.group(0), normales[posicion])
        ]
    candidatos, completo = _candidatos(menciones)
    return FraseFiltrada(
        texto=filtrado,
        candidatos=candidatos,
        completo=completo,
        nombre_desconocido=not any(menciones) and _parece_un_nombre([p.group(0) for p in palabras]),
    )


def tapar_personas(texto: str, personas: IndiceNombres) -> str:
    """Tapa con [PERSONA] los nombres del personal y de los apoderados que queden en la frase,
    con la misma tolerancia que los de los estudiantes. Lo ya tapado no se toca: un nombre que
    también es de un estudiante sigue siendo [ESTUDIANTE]."""
    palabras, _, tapadas = _reconocer(texto, personas)
    if not tapadas:
        return texto
    return _UNION_PERSONA.sub(MARCA_PERSONA, _marcar(texto, palabras, tapadas, MARCA_PERSONA))


def frase_para_guardar(frase: str, indice: IndiceNombres, personas: IndiceNombres) -> str:
    """La frase que se guarda 90 días (RF-ASE-13): sin nombres de estudiantes, del personal ni de
    los apoderados, sin correos ni números de 7 cifras o más (hallazgo 22, 15-12-2026)."""
    return tapar_personas(filtrar(frase, indice).texto, personas)


# Verbos y muletillas con que suele empezar una pregunta («Dime García…»): no son un nombre.
_NO_SON_NOMBRE = frozenset(
    {
        "dime",
        "oye",
        "revisa",
        "busca",
        "buscame",
        "muestrame",
        "ensename",
        "necesito",
        "quisiera",
        "podrias",
        "puedes",
        "sabes",
        "consulta",
        "verifica",
        "cuentame",
        "mira",
        "porfa",
        "favor",
        "profe",
    }
)


def _otra_parte_del_nombre(original: str, palabra: str) -> bool:
    """Una palabra con mayúscula que no es de nadie, junto a un nombre reconocido: parte de un
    nombre que no coincide (no un verbo ni una palabra del dominio mal escrita)."""
    return (
        original[:1].isupper()
        and _desconocida(palabra)
        and palabra not in _ANTES_DE_ESTUDIANTE
        and palabra not in _NO_SON_NOMBRE
        and not any(
            _parecida(palabra, comun)
            for comun in VOCABULARIO
            if abs(len(comun) - len(palabra)) <= 2
        )
    )


# Antes de un nombre de estudiante, aunque esté en minúsculas («la alumna juana perez»).
_ANTES_DE_ESTUDIANTE = frozenset({"alumno", "alumna", "estudiante", "hijo", "hija"})
# Antes de un nombre del personal: «aulas del profe Juan Pérez» no es un estudiante.
_ANTES_DE_PERSONAL = frozenset(
    {
        "profe",
        "profesor",
        "profesora",
        "docente",
        "auxiliar",
        "tutor",
        "tutora",
        "director",
        "directora",
        "senor",
        "senora",
        "sr",
        "sra",
        "srta",
        "miss",
        "lic",
        "licenciado",
        "licenciada",
        "coordinador",
        "coordinadora",
        "personal",
    }
)


def _desconocida(palabra: str) -> bool:
    return (
        palabra.isalpha()
        and len(palabra) >= 3
        and palabra not in VOCABULARIO
        and palabra not in _PARTICULAS
        and palabra not in _ANTES_DE_PERSONAL
    )


def _parece_un_nombre(originales: Sequence[str]) -> bool:
    """Dos palabras seguidas que no son del vocabulario y escritas como nombre propio (con
    mayúscula, no al empezar la frase), o después de «alumno», «alumna»…"""
    normales = [normalizar(p) for p in originales]
    for i in range(1, len(normales) - 1):
        if not (_desconocida(normales[i]) and _desconocida(normales[i + 1])):
            continue
        if normales[i - 1] in _ANTES_DE_PERSONAL:
            continue
        mayusculas = originales[i][:1].isupper() and originales[i + 1][:1].isupper()
        if mayusculas or normales[i - 1] in _ANTES_DE_ESTUDIANTE:
            return True
    return False


def _vecinas(posicion: int, normales: Sequence[str]) -> list[int]:
    """La palabra anterior y la siguiente, saltando partículas («Cruz de la Vega»)."""
    vecinas = []
    for paso in (-1, 1):
        otra = posicion + paso
        while 0 <= otra < len(normales) and normales[otra] in _PARTICULAS:
            otra += paso
        if 0 <= otra < len(normales):
            vecinas.append(otra)
    return vecinas


def _candidatos(menciones: Sequence[set[UUID]]) -> tuple[tuple[UUID, ...], bool]:
    """Quienes reúnen más palabras escritas («Ana Quispe» → Ana Quispe, no toda Ana) y si
    alguno las reúne todas."""
    cuenta: dict[UUID, int] = {}
    for ids in menciones:
        for estudiante_id in ids:
            cuenta[estudiante_id] = cuenta.get(estudiante_id, 0) + 1
    if not cuenta:
        return (), True
    mejor = max(cuenta.values())
    elegidos = tuple(sorted((i for i, n in cuenta.items() if n == mejor), key=str))
    return elegidos, mejor >= len(menciones)
