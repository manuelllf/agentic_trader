"""Selección del día 1: qué empresas entran en la cartera de una estrategia, con qué peso y por qué.

Reproduce `pick()`, `reason()` y `explain()` de la maqueta B sobre datos reales (plan §8):

1. Fuera las que no cumplen alguna regla, las que el usuario quitó a mano y las que la IA no
   puntuó este mes (sin las 4 notas de Jev no hay nota).
2. Nota (de 0 a 10 por dentro, sobre 100 al enseñarla): media ponderada, con los pesos de la
   receta, de las 4 notas de Jev (su escala de 0 a 9 se pasa a 0-10) y de la respuesta a la
   pregunta propia, si pesa. Si pesa y una empresa no tiene respuesta (la pregunta se hace a
   todas las de `candidatas_pregunta`), no pasa: entraría sin que se le preguntara, por delante
   de las que contestaron que no.
3. Orden por nota; a igual nota, la de más capitalización (y el ticker, para que sea determinista).
4. Entran las N primeras, respetando el máximo por sector.
5. Pesos a partes iguales (100/N) o proporcionales a la nota. Si solo pasan k < N, entre todas
   pesan k/N del total en los dos repartos, y el resto se queda en caja al 0 %.

La nota se calcula exacta (fracciones): dos notas iguales empatan de verdad y decide la
capitalización. Los pesos se guardan con 4 decimales, nunca suman más de 100 y ninguno es 0
(`liga.posiciones` exige peso > 0): una elegida que pesaría 0 no entra (`sin_peso`).
"""

from __future__ import annotations

import math
import threading
from collections import Counter, OrderedDict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field, replace
from decimal import Decimal
from fractions import Fraction
from functools import cached_property
from typing import Any

from app.liga.motor.catalogo import (
    CATALOGO_VERSION,
    EmpresaFoto,
    RecetaNoValida,
    ReglaPreparada,
    comprobar,
    preparar,
    primer_fallo,
    solo_listas_cerradas,
    validar_reglas,
    version_de_datos,
)
from app.liga.motor.formato import a_decimal, redondear
from app.liga.motor.mensajes import (
    Cifra,
    Lista,
    Pct,
    Peso,
    Sector,
    Texto,
    TextoPerezoso,
)

PESOS = ("negocio", "precio", "deuda", "pronto", "pregunta")
ETIQUETAS_PESO = {
    "negocio": "Que el negocio vaya bien",
    "precio": "Que no esté cara",
    "deuda": "Que no dependa de pedir dinero",
    "pronto": "Que tenga algo a favor pronto",
    "pregunta": "Tu pregunta",
}
N_EMPRESAS = (3, 5, 7, 10)
REPARTOS = ("igual", "nota")
SEGURIDADES = ("alta", "media", "baja")
PESO_MAXIMO = 50
PASO_PESO = 5
MAX_POR_SECTOR = 10
MAX_EXCLUIDAS = 50
SIN_NOTAS = Texto("motor_sin_notas")
SIN_RESPUESTA = Texto("motor_sin_respuesta")

# Cada peso de la receta con su nota de Jev (`scan_audit.jev_*`).
_NOTA_DE_PESO = {
    "negocio": "fundamentals",
    "precio": "valuation",
    "deuda": "financing",
    "pronto": "catalyst",
}
_ESCALA_JEV = Fraction(10, 9)
_NOTA_RESPUESTA = {
    (True, "alta"): Decimal("9.2"),
    (True, "media"): Decimal("7.4"),
    (True, "baja"): Decimal("5.8"),
    (False, "alta"): Decimal("1.2"),
    (False, "media"): Decimal("2.8"),
    (False, "baja"): Decimal("4.2"),
}
# La nota de respuesta ×10 como entero exacto para evitar `Fraction` por empresa.
_NOTA_RESPUESTA_10 = {
    (True, "alta"): 92,
    (True, "media"): 74,
    (True, "baja"): 58,
    (False, "alta"): 12,
    (False, "media"): 28,
    (False, "baja"): 42,
}
_CIEN = Fraction(100)
_MAX_INT_EXACT = 1 << 53
_FALLOS_SIN_REGLA = (SIN_NOTAS, SIN_RESPUESTA)

# Caché acotada de máscaras de acierto por tupla `empresas` inmutable y regla.
_CACHE_CTX_MAX = 2
_CACHE_REGLAS_MAX = 64
_cache_mascaras_lock = threading.Lock()
_cache_mascaras: OrderedDict[int, _CacheContexto] = OrderedDict()


class _CacheContexto:
    __slots__ = ("empresas", "reglas")

    def __init__(self, empresas: tuple[EmpresaFoto, ...]) -> None:
        self.empresas = empresas
        self.reglas: OrderedDict[tuple, tuple[Any, int]] = OrderedDict()


def olvidar_cache_seleccion() -> None:
    """Vacía la caché de vectores de regla (pruebas o reinicio explícito)."""
    with _cache_mascaras_lock:
        _cache_mascaras.clear()


def _clave_valor_param(valor: Any) -> Any:
    if isinstance(valor, bool):
        return ("bool", valor)
    if isinstance(valor, Decimal):
        return ("num", valor)
    if isinstance(valor, (int, float)):
        return ("num", a_decimal(valor))
    if isinstance(valor, tuple):
        return ("tuple", valor)
    return (type(valor).__name__, valor)


def _clave_regla(preparada: ReglaPreparada) -> tuple:
    regla = preparada.regla
    params_clave = tuple(sorted((k, _clave_valor_param(v)) for k, v in preparada.params.items()))
    ver = version_de_datos() if regla.de_datos else 0
    return (regla.clave, params_clave, ver)


def _calcular_mascara(empresas: Sequence[EmpresaFoto], preparada: ReglaPreparada) -> int:
    # Por bloques de 64 bits evita desplazar un entero gigante en cada iteración.
    pasa_fn = preparada.compilar_pasa()
    n = len(empresas)
    mascara = 0
    for base in range(0, n, 64):
        bloque = 0
        for j, empresa in enumerate(empresas[base:base + 64]):
            if pasa_fn(empresa):
                bloque |= 1 << j
        mascara |= bloque << base
    return mascara


def mascaras_reglas(empresas: Sequence[EmpresaFoto],
                    reglas: Sequence[ReglaPreparada]) -> list[int]:
    """Devuelve una máscara entera por regla (bit i = 1 si `empresas[i]` la cumple).

    Solo cachea tuplas inmutables para evitar resultados viejos si alguien muta una lista."""
    if not reglas:
        return []
    if type(empresas) is not tuple:
        return [_calcular_mascara(empresas, r) for r in reglas]
    emp_id = id(empresas)
    with _cache_mascaras_lock:
        ctx = _cache_mascaras.get(emp_id)
        if ctx is not None and ctx.empresas is empresas:
            _cache_mascaras.move_to_end(emp_id)
        else:
            ctx = _CacheContexto(empresas)
            _cache_mascaras[emp_id] = ctx
            _cache_mascaras.move_to_end(emp_id)
            while len(_cache_mascaras) > _CACHE_CTX_MAX:
                _cache_mascaras.popitem(last=False)
    salida: list[int | None] = [None] * len(reglas)
    faltan: list[tuple[int, ReglaPreparada, tuple]] = []
    with _cache_mascaras_lock:
        for i, r in enumerate(reglas):
            clave = _clave_regla(r)
            guardada = ctx.reglas.get(clave)
            if guardada is not None and guardada[0] is r.regla:
                ctx.reglas.move_to_end(clave)
                salida[i] = guardada[1]
            else:
                faltan.append((i, r, clave))
    if faltan:
        calculadas = [(i, r, clave, _calcular_mascara(empresas, r)) for i, r, clave in faltan]
        with _cache_mascaras_lock:
            for i, r, clave, mascara in calculadas:
                ctx.reglas[clave] = (r.regla, mascara)
                ctx.reglas.move_to_end(clave)
                while len(ctx.reglas) > _CACHE_REGLAS_MAX:
                    ctx.reglas.popitem(last=False)
                salida[i] = mascara
    return [m for m in salida if m is not None]


@dataclass(frozen=True, kw_only=True)
class Receta:
    """Lo que la selección necesita de una versión de receta (`liga.recetas`).

    `reglas`: las del catálogo, en orden. `excluidas`: tickers que el usuario quitó a mano.
    `pesos`: las 5 claves de `PESOS`, de 0 a 50 de 5 en 5. `max_por_sector`: 0 es sin límite.
    `catalogo_version`: la del catálogo con que se escribieron las reglas."""

    reglas: list[dict[str, Any]]
    excluidas: tuple[str, ...] = ()
    pesos: dict[str, int]
    n_empresas: int
    reparto: str
    max_por_sector: int
    catalogo_version: int = CATALOGO_VERSION


def _dec_a_entero(valor: Decimal) -> tuple[int, int]:
    """Devuelve (mantisa_entera, exponente_negativo) tal que `valor == mantisa / 10**exp`."""
    signo, digitos, exp = valor.as_tuple()
    if not isinstance(exp, int):
        raise ValueError(f"nota de Jev no finita: {valor!r}")
    mantisa = int("".join(str(d) for d in digitos)) if digitos else 0
    if signo:
        mantisa = -mantisa
    if exp >= 0:
        return mantisa * (10 ** exp), 0
    return mantisa, -exp


@dataclass(frozen=True, slots=True)
class NotasJev:
    """Las 4 notas de Jev de una empresa en el escaneo de la jornada, en su escala de 0 a 9."""

    fundamentals: Decimal
    valuation: Decimal
    financing: Decimal
    catalyst: Decimal
    _neg_exp: int = field(init=False, repr=False, compare=False)
    _f: int = field(init=False, repr=False, compare=False)
    _v: int = field(init=False, repr=False, compare=False)
    _d: int = field(init=False, repr=False, compare=False)
    _c: int = field(init=False, repr=False, compare=False)

    def __post_init__(self) -> None:
        partes: list[tuple[int, int]] = []
        for campo in _NOTA_DE_PESO.values():
            valor = a_decimal(getattr(self, campo))
            if valor is None or not 0 <= valor <= 9:
                raise ValueError(f"nota de Jev fuera de 0-9: {campo}={getattr(self, campo)!r}")
            object.__setattr__(self, campo, valor)
            partes.append(_dec_a_entero(valor))
        neg_exp = max(exp for _, exp in partes)
        object.__setattr__(self, "_neg_exp", neg_exp)
        escalados = [m * (10 ** (neg_exp - exp)) for m, exp in partes]
        object.__setattr__(self, "_f", escalados[0])
        object.__setattr__(self, "_v", escalados[1])
        object.__setattr__(self, "_d", escalados[2])
        object.__setattr__(self, "_c", escalados[3])

    @classmethod
    def desde_bd(cls, fundamentals: int | None, valuation: int | None, financing: int | None,
                 catalyst: int | None) -> NotasJev | None:
        """Desde `scan_audit.jev_*` (nivel ×100). `None` si falta alguna: sin las 4 no hay nota."""
        if fundamentals is None or valuation is None or financing is None or catalyst is None:
            return None
        return cls(Decimal(fundamentals) / 100, Decimal(valuation) / 100,
                   Decimal(financing) / 100, Decimal(catalyst) / 100)


@dataclass(frozen=True)
class Respuesta:
    """Lo que contestó la IA a la pregunta propia sobre una empresa (`liga.respuestas_ia`)."""

    si: bool
    seguridad: str

    def __post_init__(self) -> None:
        if not isinstance(self.si, bool):
            raise TypeError("la respuesta es sí o no")
        if self.seguridad not in SEGURIDADES:
            raise ValueError(f"seguridad desconocida: {self.seguridad!r}")

    @property
    def nota(self) -> Decimal:
        """9,2 / 7,4 / 5,8 si es sí; 1,2 / 2,8 / 4,2 si es no (seguridad alta / media / baja)."""
        return _NOTA_RESPUESTA[(self.si, self.seguridad)]


_NO_CALCULADO = object()


class FilaSeleccion:
    """Una empresa de la foto frente a la receta.

    `nota`: de 0 a 10 con 4 decimales; falta si no se puede calcular. `fallo`: la primera regla
    que no cumple o, si las cumple todas, `SIN_NOTAS` o `SIN_RESPUESTA`. `excluida`: la quitó
    el usuario. `mejor_nota`: la clave de peso que más aporta (`best` en la maqueta).
    `respuesta`: la que contó en la nota."""

    __slots__ = (
        "empresa",
        "excluida",
        "respuesta",
        "_estado_fallo",
        "_fallo",
        "_reglas_fallo",
        "_nota",
        "_nota_exacta",
        "_nota_par",
        "_mejor_nota",
        "_notas_jev",
        "_pesos",
    )

    def __init__(self, empresa: EmpresaFoto, nota: Decimal | None, fallo: Any,
                 excluida: bool = False, mejor_nota: str | None = None,
                 respuesta: Respuesta | None = None,
                 nota_exacta: Fraction | None = None) -> None:
        self.empresa = empresa
        self.excluida = excluida
        self.respuesta = respuesta
        self._nota: Any = nota
        self._fallo: Any = fallo
        if fallo is None:
            self._estado_fallo = 0
        elif fallo == SIN_NOTAS:
            self._estado_fallo = 2
        elif fallo == SIN_RESPUESTA:
            self._estado_fallo = 3
        else:
            self._estado_fallo = 1
        self._reglas_fallo: tuple[ReglaPreparada, ...] | None = None
        self._nota_exacta: Any = nota_exacta
        self._nota_par: tuple[int, int] | None = None
        self._mejor_nota: Any = mejor_nota
        self._notas_jev: NotasJev | None = None
        self._pesos: Mapping[str, int] | None = None

    @classmethod
    def _perezosa(cls, empresa: EmpresaFoto, estado_fallo: int, excluida: bool,
                  reglas_fallo: tuple[ReglaPreparada, ...] | None,
                  notas_jev: NotasJev | None, pesos: Mapping[str, int] | None,
                  respuesta: Respuesta | None,
                  nota_par: tuple[int, int] | None = None) -> FilaSeleccion:
        obj = cls.__new__(cls)
        obj.empresa = empresa
        obj.excluida = excluida
        obj.respuesta = respuesta
        obj._estado_fallo = estado_fallo
        if estado_fallo == 0:
            obj._fallo = None
        elif estado_fallo == 2:
            obj._fallo = SIN_NOTAS
        elif estado_fallo == 3:
            obj._fallo = SIN_RESPUESTA
        else:
            obj._fallo = _NO_CALCULADO
        obj._reglas_fallo = reglas_fallo
        obj._notas_jev = notas_jev
        obj._pesos = pesos
        if notas_jev is None:
            obj._nota = None
            obj._nota_exacta = None
            obj._nota_par = None
            obj._mejor_nota = None
        else:
            obj._nota = _NO_CALCULADO
            obj._nota_exacta = _NO_CALCULADO
            obj._nota_par = nota_par
            obj._mejor_nota = _NO_CALCULADO
        return obj

    def _resolver_nota_exacta(self) -> Fraction | None:
        exacta = self._nota_exacta
        if exacta is _NO_CALCULADO:
            par = self._nota_par
            if par is not None:
                exacta = Fraction(par[0], par[1])
            elif self._notas_jev is not None and self._pesos is not None:
                exacta = _nota_exacta(self._notas_jev, self._pesos, self.respuesta)
            else:
                exacta = None
            self._nota_exacta = exacta
        return exacta

    @property
    def nota_exacta(self) -> Fraction | None:
        return self._resolver_nota_exacta()

    @property
    def nota(self) -> Decimal | None:
        val = self._nota
        if val is _NO_CALCULADO:
            exacta = self._resolver_nota_exacta()
            val = None if exacta is None else redondear(exacta, 4)
            self._nota = val
        return val

    @property
    def fallo(self) -> Any:
        val = self._fallo
        if val is _NO_CALCULADO:
            reglas = self._reglas_fallo or ()
            empresa = self.empresa
            val = TextoPerezoso(lambda: primer_fallo(empresa, reglas), no_es=_FALLOS_SIN_REGLA)
            self._fallo = val
        return val

    @property
    def mejor_nota(self) -> str | None:
        val = self._mejor_nota
        if val is _NO_CALCULADO:
            if self._notas_jev is not None and self._pesos is not None:
                val = _mejor_nota(self._notas_jev, self._pesos)
            else:
                val = None
            self._mejor_nota = val
        return val

    @property
    def ticker(self) -> str:
        return self.empresa.ticker

    @property
    def pasa(self) -> bool:
        return self._estado_fallo == 0 and not self.excluida

    def __eq__(self, other: object) -> bool:
        if not isinstance(other, FilaSeleccion):
            return NotImplemented
        return (self.empresa == other.empresa
                and self.nota == other.nota
                and self.fallo == other.fallo
                and self.excluida == other.excluida
                and self.mejor_nota == other.mejor_nota
                and self.respuesta == other.respuesta)

    def __hash__(self) -> int:
        return hash((self.empresa, self.nota, self.fallo, self.excluida,
                     self.mejor_nota, self.respuesta))

    def __repr__(self) -> str:
        return (f"FilaSeleccion(empresa={self.empresa!r}, nota={self.nota!r}, "
                f"fallo={self.fallo!r}, excluida={self.excluida!r}, "
                f"mejor_nota={self.mejor_nota!r}, respuesta={self.respuesta!r})")


@dataclass(frozen=True)
class Elegida:
    """Una empresa que entra: su peso en la cartera (%, 4 decimales) y el porqué para enseñarlo."""

    fila: FilaSeleccion
    peso: Decimal
    porque: str

    @property
    def ticker(self) -> str:
        return self.fila.ticker


@dataclass(frozen=True)
class Seleccion:
    """`filas`: todas, en el orden de la foto. `pasan`: las que pasan, por nota. `elegidas`: las
    que entran, en ese orden. `sin_peso`: las que entrarían pero su peso es 0 (nota 0 en un
    reparto por nota). `caja_pct`: 100 − Σ pesos, lo que se queda sin invertir."""

    filas: tuple[FilaSeleccion, ...]
    pasan: tuple[FilaSeleccion, ...]
    elegidas: tuple[Elegida, ...]
    saltadas_por_sector: tuple[FilaSeleccion, ...]
    sin_peso: tuple[FilaSeleccion, ...]
    caja_pct: Decimal

    @cached_property
    def _por_ticker(self) -> dict[str, FilaSeleccion]:
        return {f.ticker: f for f in self.filas}

    def fila(self, ticker: str) -> FilaSeleccion | None:
        return self._por_ticker.get(ticker)


# --- Validación ----------------------------------------------------------------------------------


def validar_receta(receta: Receta) -> list[Texto]:
    """Errores en castellano; vacía si la receta se puede aplicar."""
    if receta.catalogo_version != CATALOGO_VERSION:
        return [Texto("motor_val_version", version=receta.catalogo_version,
                      actual=CATALOGO_VERSION)]
    errores = validar_reglas(receta.reglas)
    errores += _validar_excluidas(receta.excluidas)
    errores += _validar_pesos(receta.pesos)
    n = receta.n_empresas
    if isinstance(n, bool) or (n not in N_EMPRESAS and not _cabe_la_lista(n, receta, errores)):
        errores.append(Texto("motor_val_n_empresas"))
    if receta.reparto not in REPARTOS:
        errores.append(Texto("motor_val_reparto"))
    # Mismo rango que la BD: un tope mayor que N es como no ponerlo.
    m = receta.max_por_sector
    if isinstance(m, bool) or not isinstance(m, int) or not 0 <= m <= MAX_POR_SECTOR:
        errores.append(Texto("motor_val_max_sector", maximo=MAX_POR_SECTOR))
    return errores


def _cabe_la_lista(n: object, receta: Receta, errores: list[Texto]) -> bool:
    """Fuera de 3, 5, 7 y 10 solo vale el tamaño justo de una lista cerrada, hasta 10."""
    if errores or not isinstance(n, int):
        return False
    tamano = solo_listas_cerradas(receta.reglas)
    return tamano is not None and n == min(tamano, max(N_EMPRESAS))


def _validar_excluidas(excluidas: object) -> list[Texto]:
    if not isinstance(excluidas, tuple | list):
        return [Texto("motor_val_excluidas_lista")]
    if len(excluidas) > MAX_EXCLUIDAS:
        return [Texto("motor_val_excluidas_max", maximo=MAX_EXCLUIDAS)]
    errores = []
    if any(not isinstance(t, str) or not t.strip() for t in excluidas):
        errores.append(Texto("motor_val_excluida_vacia"))
    repetidas = sorted({t for t in excluidas if isinstance(t, str) and excluidas.count(t) > 1})
    if repetidas:
        errores.append(Texto("motor_val_excluidas_repetidas", lista=Lista(tuple(repetidas))))
    return errores


def _validar_pesos(pesos: object) -> list[Texto]:
    if not isinstance(pesos, Mapping) or set(pesos) != set(PESOS):
        return [Texto("motor_val_pesos_cinco")]
    errores = [Texto("motor_val_peso", peso=Peso(k), maximo=PESO_MAXIMO, paso=PASO_PESO)
               for k in PESOS if not _peso_valido(pesos[k])]
    if not errores and sum(pesos.values()) == 0:
        errores.append(Texto("motor_val_peso_cero"))
    return errores


def _peso_valido(w: object) -> bool:
    return (isinstance(w, int) and not isinstance(w, bool) and 0 <= w <= PESO_MAXIMO
            and w % PASO_PESO == 0)


# --- Selección -----------------------------------------------------------------------------------


def _evaluar_filas(
    empresas: Sequence[EmpresaFoto],
    reglas: tuple[ReglaPreparada, ...],
    pesos: Mapping[str, int],
    notas: Mapping[str, NotasJev],
    respuestas: Mapping[str, Respuesta],
    excluidas: set[str],
) -> tuple[list[FilaSeleccion], list[FilaSeleccion]]:
    """Construye todas las filas y devuelve `(filas, pasan_ordenadas)` sin usar `Fraction`."""
    n = len(empresas)
    if reglas:
        mascaras = mascaras_reglas(empresas, reglas)
        pasan_exigidas = (1 << n) - 1
        suman_mascara = 0
        hay_suman = False
        for r, m in zip(reglas, mascaras, strict=True):
            if r.regla.suma:
                hay_suman = True
                suman_mascara |= m
            else:
                pasan_exigidas &= m
        pasan_reglas = (pasan_exigidas & suman_mascara) if hay_suman else pasan_exigidas
        bits = pasan_reglas.to_bytes((n + 7) // 8, "little") if n else b""
    else:
        bits = b""

    wf = pesos["negocio"]
    wv = pesos["precio"]
    wd = pesos["deuda"]
    wc = pesos["pronto"]
    wp = pesos["pregunta"]
    peso_total = wf + wv + wd + wc + wp
    usa_pregunta = wp > 0

    # Escala común mínima: 100 cubre las notas de la BD; si alguna trae más decimales, sube.
    neg_exp_comun = 2
    get_nota = notas.get
    get_resp = respuestas.get
    filas: list[FilaSeleccion] = [None] * n  # type: ignore[list-item]
    candidatas: list[tuple[int, EmpresaFoto, NotasJev, Respuesta | None]] = []
    crear_perezosa = FilaSeleccion._perezosa
    reglas_fallo = reglas if reglas else None

    # Primera pasada rápida: separa reglas, notas, respuestas y busca el exponente máximo.
    for i, e in enumerate(empresas):
        ticker = e.ticker
        pasa_regla = True if not reglas else bool((bits[i >> 3] >> (i & 7)) & 1)
        nota_jev = get_nota(ticker)
        excluida = ticker in excluidas
        if nota_jev is None:
            estado = 2 if pasa_regla else 1
            filas[i] = crear_perezosa(e, estado, excluida,
                                      reglas_fallo if estado == 1 else None,
                                      None, None, None)
            continue
        if usa_pregunta:
            resp = get_resp(ticker)
            if resp is None:
                estado = 3 if pasa_regla else 1
                filas[i] = crear_perezosa(e, estado, excluida,
                                          reglas_fallo if estado == 1 else None,
                                          None, None, None)
                continue
        else:
            resp = None
        if pasa_regla and not excluida:
            if nota_jev._neg_exp > neg_exp_comun:
                neg_exp_comun = nota_jev._neg_exp
            candidatas.append((i, e, nota_jev, resp))
        else:
            estado = 0 if pasa_regla else 1
            filas[i] = crear_perezosa(e, estado, excluida,
                                      reglas_fallo if estado == 1 else None,
                                      nota_jev, pesos, resp)

    escala = 10 ** neg_exp_comun
    denom = 9 * escala * peso_total
    escala_resp = escala // 10
    pares_nota: list[tuple[int, EmpresaFoto, FilaSeleccion]] = []
    todas_cap_float = True
    caps_float: list[float] = []
    for i, e, nj, resp in candidatas:
        exp_diff = neg_exp_comun - nj._neg_exp
        if exp_diff == 0:
            s_jev = wf * nj._f + wv * nj._v + wd * nj._d + wc * nj._c
        else:
            mult = 10 ** exp_diff
            s_jev = mult * (wf * nj._f + wv * nj._v + wd * nj._d + wc * nj._c)
        if usa_pregunta and resp is not None:
            r_int = _NOTA_RESPUESTA_10[(resp.si, resp.seguridad)] * escala_resp
            num = 10 * s_jev + 9 * wp * r_int
            score_clave = num
        else:
            num = 10 * s_jev
            score_clave = s_jev
        fila = crear_perezosa(e, 0, False, None, nj, pesos, resp, (num, denom))
        filas[i] = fila
        pares_nota.append((score_clave, e, fila))
        if todas_cap_float:
            raw_cap = e.market_cap_usd
            if raw_cap is None:
                caps_float.append(0.0)
            else:
                t = type(raw_cap)
                if t is float:
                    caps_float.append(raw_cap if math.isfinite(raw_cap) else 0.0)
                elif t is int and -_MAX_INT_EXACT <= raw_cap <= _MAX_INT_EXACT:
                    caps_float.append(float(raw_cap))
                else:
                    todas_cap_float = False

    if todas_cap_float:
        claves = []
        for (score_clave, e, fila), cap_f in zip(pares_nota, caps_float, strict=True):
            raw_cap = e.market_cap_usd
            cap_none = raw_cap is None or (type(raw_cap) is float and not math.isfinite(raw_cap))
            claves.append((-score_clave, cap_none, 0.0 if cap_none else -cap_f, e.ticker, fila))
        claves.sort()
        pasan = [item[4] for item in claves]
    else:
        claves_dec = []
        for score_clave, e, fila in pares_nota:
            cap = a_decimal(e.market_cap_usd)
            claves_dec.append((-score_clave, cap is None, -(cap or Decimal(0)), e.ticker, fila))
        claves_dec.sort()
        pasan = [item[4] for item in claves_dec]
    return filas, pasan


def seleccionar(empresas: Sequence[EmpresaFoto], receta: Receta, notas: Mapping[str, NotasJev],
                respuestas: Mapping[str, Respuesta] | None = None) -> Seleccion:
    """La cartera del día 1 de una receta sobre la foto del mes (`pick()` de la maqueta).

    `notas`: las de Jev del escaneo de la jornada, por ticker. `respuestas`: las de la pregunta
    propia, por ticker. `RecetaNoValida` si la receta no se puede aplicar; `ValueError` si un
    ticker sale dos veces en la foto."""
    reglas = _preparar(receta)
    _sin_repetidas(empresas)
    respuestas = respuestas or {}
    excluidas = set(receta.excluidas)
    filas, pasan = _evaluar_filas(empresas, reglas, receta.pesos, notas, respuestas, excluidas)
    entran, saltadas = _entran(pasan, receta)
    pesos = redondear_pesos(_pesos_exactos(entran, receta))
    elegidas = tuple(Elegida(f, p, _porque(f))
                     for f, p in zip(entran, pesos, strict=True) if p > 0)
    sin_peso = tuple(f for f, p in zip(entran, pesos, strict=True) if p == 0)
    caja = Decimal(100) - sum((e.peso for e in elegidas), Decimal(0))
    return Seleccion(tuple(filas), tuple(pasan), elegidas, tuple(saltadas), sin_peso,
                     redondear(caja, 4))


def candidatas_pregunta(empresas: Sequence[EmpresaFoto], receta: Receta,
                        notas: Mapping[str, NotasJev]) -> list[str]:
    """Los tickers a los que se hace la pregunta propia: todos los que pasan las reglas (también
    las quitadas a mano, para que recuperarlas no necesite IA), ordenados por las 4 notas y, a
    igual nota, por capitalización.

    Las 4 notas pesan como en la receta; si ninguna pesa (solo cuenta la pregunta), igual."""
    reglas = _preparar(receta)
    _sin_repetidas(empresas)
    pesos = dict(receta.pesos)
    if not any(pesos[k] for k in _NOTA_DE_PESO):
        pesos.update(dict.fromkeys(_NOTA_DE_PESO, 1))
    pesos["pregunta"] = 0
    _filas, pasan = _evaluar_filas(empresas, reglas, pesos, notas, {}, set())
    return [f.ticker for f in pasan]


def sin_pregunta(receta: Receta) -> Receta:
    """La misma receta sin el peso de la pregunta propia, para formar cuando faltan respuestas.
    Si era lo único que pesaba, las 4 notas se reparten a partes iguales (el peso mínimo válido)."""
    if not receta.pesos["pregunta"]:
        return receta
    pesos = {**receta.pesos, "pregunta": 0}
    if not any(pesos[k] for k in _NOTA_DE_PESO):
        pesos.update(dict.fromkeys(_NOTA_DE_PESO, PASO_PESO))
    return replace(receta, pesos=pesos)


def seleccionar_o_sin_pregunta(
        empresas: Sequence[EmpresaFoto], receta: Receta, notas: Mapping[str, NotasJev],
        respuestas: Mapping[str, Respuesta] | None = None,
        motivo: str = "incompleta") -> tuple[Seleccion, str | None]:
    """Todo o nada con la pregunta propia: cuenta solo si todas las candidatas tienen respuesta.
    Si falta alguna, la estrategia se forma sin ella y se devuelve el `motivo`; así ninguna
    empresa se cae por una respuesta que no llegó ni se mezclan unas con respuesta y otras sin."""
    respuestas = respuestas or {}
    if receta.pesos["pregunta"]:
        candidatas = candidatas_pregunta(empresas, receta, notas)
        if any(t not in respuestas for t in candidatas):
            return seleccionar(empresas, sin_pregunta(receta), notas), motivo
    return seleccionar(empresas, receta, notas, respuestas), None


def _preparar(receta: Receta) -> tuple[ReglaPreparada, ...]:
    errores = validar_receta(receta)
    if errores:
        raise RecetaNoValida(errores)
    return preparar(receta.reglas)


def _sin_repetidas(empresas: Sequence[EmpresaFoto]) -> None:
    if len({e.ticker for e in empresas}) == len(empresas):
        return
    vistos: set[str] = set()
    for e in empresas:
        if e.ticker in vistos:
            raise ValueError(f"{e.ticker} está dos veces en la foto")
        vistos.add(e.ticker)


def _nota_exacta(notas: NotasJev, pesos: Mapping[str, int],
                 respuesta: Respuesta | None) -> Fraction:
    """La media ponderada exacta de las notas que pesan, con la respuesta si contó."""
    suma, peso_total = Fraction(0), 0
    for clave, campo in _NOTA_DE_PESO.items():
        if pesos[clave] > 0:
            suma += pesos[clave] * Fraction(getattr(notas, campo)) * _ESCALA_JEV
            peso_total += pesos[clave]
    if respuesta is not None and pesos["pregunta"] > 0:
        suma += pesos["pregunta"] * Fraction(respuesta.nota)
        peso_total += pesos["pregunta"]
    return suma / peso_total


def _fila(empresa: EmpresaFoto, reglas: tuple[ReglaPreparada, ...], pesos: Mapping[str, int],
          notas: NotasJev | None, respuesta: Respuesta | None, excluida: bool) -> FilaSeleccion:
    motivo = primer_fallo(empresa, reglas)
    if notas is None:
        return FilaSeleccion(empresa, None, motivo or SIN_NOTAS, excluida)
    if pesos["pregunta"] > 0 and respuesta is None:
        return FilaSeleccion(empresa, None, motivo or SIN_RESPUESTA, excluida)
    usada = respuesta if pesos["pregunta"] > 0 else None
    exacta = _nota_exacta(notas, pesos, usada)
    return FilaSeleccion(empresa, redondear(exacta, 4), motivo, excluida,
                         _mejor_nota(notas, pesos), usada, exacta)


def notas_en_cien(notas: NotasJev) -> dict[str, int]:
    """Las 4 notas en la escala de la nota final (0-100), con las claves de peso."""
    return {clave: round(Fraction(getattr(notas, campo)) * _ESCALA_JEV * 10)
            for clave, campo in _NOTA_DE_PESO.items()}


def _mejor_nota(notas: NotasJev, pesos: Mapping[str, int]) -> str | None:
    """La nota que más aporta (peso × nota); a igualdad, la primera en el orden de `PESOS`."""
    mejor, aporte = None, None
    for clave, campo in _NOTA_DE_PESO.items():
        if pesos[clave] > 0:
            valor = pesos[clave] * getattr(notas, campo)
            if aporte is None or valor > aporte:
                mejor, aporte = clave, valor
    return mejor


def _clave_orden(empresa: EmpresaFoto,
                 exacta: Fraction | None) -> tuple[Fraction, bool, Decimal, str]:
    cap = a_decimal(empresa.market_cap_usd)
    return (-(exacta or Fraction(0)), cap is None, -(cap or Decimal(0)), empresa.ticker)


def _orden(f: FilaSeleccion) -> tuple[Fraction, bool, Decimal, str]:
    return _clave_orden(f.empresa, f.nota_exacta)


def _sector(empresa: EmpresaFoto) -> str | None:
    if not isinstance(empresa.sector, str):
        return None
    return empresa.sector.strip() or None


def _entran(pasan: list[FilaSeleccion],
            receta: Receta) -> tuple[list[FilaSeleccion], list[FilaSeleccion]]:
    """Las N primeras con el tope por sector, y las que se saltaron por él."""
    tope = receta.max_por_sector or None
    # Las que no tienen sector cuentan como uno solo: el tope es para repartir, y no sabemos más.
    por_sector: Counter[str | None] = Counter()
    entran: list[FilaSeleccion] = []
    saltadas: list[FilaSeleccion] = []
    for f in pasan:
        if len(entran) >= receta.n_empresas:
            break
        sector = _sector(f.empresa)
        if tope is not None and por_sector[sector] >= tope:
            saltadas.append(f)
            continue
        por_sector[sector] += 1
        entran.append(f)
    return entran, saltadas


def _pesos_exactos(entran: list[FilaSeleccion], receta: Receta) -> list[Fraction]:
    k, n = len(entran), receta.n_empresas
    if receta.reparto == "nota":
        notas = [f.nota_exacta or Fraction(0) for f in entran]
        total = sum(notas, Fraction(0))
        # Con todas las notas a 0 no hay proporción posible: a partes iguales.
        if total > 0:
            return [nota / total * _CIEN * k / n for nota in notas]
    return [_CIEN / n] * k


def redondear_pesos(exactos: Sequence[Fraction | Decimal | int]) -> list[Decimal]:
    """Pesos exactos (en %) a 4 decimales: todos hacia abajo y lo que falte, al mayor (el
    primero, si empatan).

    Así la suma es la real truncada a 4 decimales: nunca pasa de 100 y, con la cartera llena,
    es 100 justo (siete a partes iguales: la primera de 14,2858 y seis de 14,2857). Un peso
    exacto casi nulo puede quedar en 0; quien lo use decide qué hacer con él."""
    fracciones = [Fraction(x) for x in exactos]
    if not fracciones:
        return []
    if any(x < 0 for x in fracciones):
        raise ValueError("un peso no puede ser negativo")
    total = sum(fracciones, Fraction(0))
    if total > _CIEN:
        raise ValueError(f"los pesos suman más de 100: {float(total)}")
    pesos = [_truncar(x) for x in fracciones]
    mayor = max(range(len(fracciones)), key=fracciones.__getitem__)
    pesos[mayor] += _truncar(total) - sum(pesos, Decimal(0))
    return pesos


def _truncar(x: Fraction) -> Decimal:
    return Decimal(math.floor(x * 10_000)).scaleb(-4)


def _porque(f: FilaSeleccion) -> Texto:
    """El porqué de cada elegida, como `reason()` de la maqueta."""
    # La cuenta interna va de 0 a 10; al usuario se le enseña sobre 100, como el resto de la marca.
    nota = Texto("motor_porque_nota", nota=Cifra((f.nota_exacta or 0) * 10, 0))
    if f.respuesta is not None:
        return Texto("motor_porque_ia", si=Texto("motor_si" if f.respuesta.si else "motor_no"),
                     seguridad=Texto(f"motor_seguridad_{f.respuesta.seguridad}"), nota=nota)
    if f.mejor_nota is not None:
        return Texto("motor_porque_destaca", peso=Peso(f.mejor_nota, minusculas=True), nota=nota)
    return nota


@dataclass(frozen=True)
class ReglaVista:
    detalle: tuple[Texto, ...]
    cumple: bool
    motivo: Texto | None


@dataclass(frozen=True)
class EnCorte:
    """La última empresa que entra, para dibujar la línea de corte."""

    ticker: str
    nombre: str | None
    puesto: int
    nota: float | None
    peso: Decimal


@dataclass(frozen=True)
class Diagnostico:
    estado: str
    nombre: str | None
    puesto: int | None
    n: int
    nota: float | None
    peso: Decimal | None
    reglas: tuple[ReglaVista, ...]
    ultima: EnCorte | None


def _sobre_cien(fila: FilaSeleccion) -> float | None:
    return None if fila.nota_exacta is None else float(redondear(fila.nota_exacta * 10, 1))


def diagnosticar(ticker: str, seleccion: Seleccion, receta: Receta) -> Diagnostico:
    """Lo mismo que `explicar`, en datos: estado, puesto, regla a regla y corte."""
    n = receta.n_empresas
    fila = seleccion.fila(ticker)
    if fila is None:
        return Diagnostico("foto", None, None, n, None, None, (), None)
    reglas = tuple(ReglaVista(d, m is None, m)
                   for d, m in comprobar(fila.empresa, preparar(receta.reglas)))
    puesto, peso, ultima = None, None, None
    elegida = next(((i, e) for i, e in enumerate(seleccion.elegidas, 1) if e.ticker == ticker),
                   None)
    if fila.excluida:
        estado = "quitada"
    elif fila._estado_fallo in (2, 3):
        estado = "sin_dato"
    elif fila._estado_fallo != 0:
        estado = "regla"
    elif elegida is not None:
        estado, puesto, peso = "entra", elegida[0], elegida[1].peso
    elif any(f.ticker == ticker for f in seleccion.saltadas_por_sector):
        estado = "sector"
    elif any(f.ticker == ticker for f in seleccion.sin_peso):
        estado = "sin_peso"
    else:
        estado = "corte"
        puestos = {f.ticker: i for i, f in enumerate(seleccion.pasan, 1)}
        puesto = puestos[ticker]
        if seleccion.elegidas:
            u = seleccion.elegidas[-1]
            ultima = EnCorte(u.ticker, u.fila.empresa.nombre, puestos[u.ticker],
                             _sobre_cien(u.fila), u.peso)
    return Diagnostico(estado, fila.empresa.nombre, puesto, n, _sobre_cien(fila), peso, reglas,
                       ultima)


def explicar(ticker: str, seleccion: Seleccion, receta: Receta) -> Texto:
    """«¿Por qué no sale X?»: los mensajes de `explain()` de la maqueta, con la misma receta que
    dio la selección."""
    fila = seleccion.fila(ticker)
    if fila is None:
        return Texto("motor_exp_foto", ticker=ticker)
    nombre = fila.empresa.nombre or fila.ticker
    if fila.excluida:
        return Texto("motor_exp_quitada", nombre=nombre)
    if fila.fallo is not None:
        return Texto("motor_exp_no_entra", nombre=nombre, motivo=fila.fallo)
    for i, elegida in enumerate(seleccion.elegidas, 1):
        if elegida.ticker == ticker:
            return Texto("motor_exp_entra", nombre=nombre, puesto=i, peso=Pct(elegida.peso, 0))
    if any(f.ticker == ticker for f in seleccion.saltadas_por_sector):
        sector = _sector(fila.empresa)
        de_quien = (Texto("motor_de_sector", sector=Sector(sector)) if sector
                    else Texto("motor_sin_sector"))
        return Texto("motor_exp_sector", nombre=nombre, maximo=receta.max_por_sector,
                     de_quien=de_quien)
    if any(f.ticker == ticker for f in seleccion.sin_peso):
        return Texto("motor_exp_sin_peso", nombre=nombre)
    puesto = next(i for i, f in enumerate(seleccion.pasan, 1) if f.ticker == ticker)
    return Texto("motor_exp_puesto", nombre=nombre, puesto=puesto,
                 nota=Cifra(fila.nota_exacta or 0, 1), n=receta.n_empresas)
