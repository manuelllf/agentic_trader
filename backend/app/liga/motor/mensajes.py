"""Textos del motor: llevan su código y sus cifras para redactarse en español o en inglés.

`Texto` es un `str` ya redactado en español, así que se compara y se concatena como siempre;
`presentar` lo vuelve a redactar en otro idioma sin recalcular nada. Las cifras y los nombres
llegan como valores (`Cifra`, `Pct`, `Usd`...) que se escriben según el idioma.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from typing import Any

from app.i18n import MESSAGES
from app.liga.motor import formato


@dataclass(frozen=True)
class Cifra:
    valor: Any
    decimales: int = 1
    frente_a: tuple = ()
    unidad: str = ""   # «" %"», «" M$"», «" $"»: cada idioma la coloca en su sitio

    def redactar(self, locale: str) -> str:
        t = formato.cifra(self.valor, self.decimales, self.frente_a, locale)
        u = self.unidad.strip()
        if not u:
            return t
        if locale == "en":
            return {"%": f"{t}%", "M$": f"${t}M", "$": f"${t}"}.get(u, f"{t} {u}")
        return f"{t}{formato.NBSP}{u}"


@dataclass(frozen=True)
class Bilingue:
    """Un texto que ya viene escrito en los dos idiomas (las reglas que viven en la BD)."""

    es: str
    en: str

    def redactar(self, locale: str) -> str:
        return self.en if locale == "en" else self.es


@dataclass(frozen=True)
class ListaCorta:
    """Empresas por su nombre de andar por casa; las que no están en la tabla, por su ticker."""

    tickers: tuple

    def redactar(self, locale: str) -> str:
        from app.liga.nombres_empresas import CORTOS

        nombres = [CORTOS.get(t, t) for t in self.tickers]
        if len(nombres) < 2:
            return "".join(nombres)
        return f"{', '.join(nombres[:-1])} {'and' if locale == 'en' else 'y'} {nombres[-1]}"


@dataclass(frozen=True)
class Pct:
    valor: Any
    decimales: int = 1
    frente_a: tuple = ()

    def redactar(self, locale: str) -> str:
        return formato.porcentaje(self.valor, self.decimales, self.frente_a, locale)


@dataclass(frozen=True)
class Usd:
    millones: Any
    frente_a: tuple = ()

    def redactar(self, locale: str) -> str:
        return formato.millones_usd(self.millones, self.frente_a, locale)


@dataclass(frozen=True)
class UsdAbierto:
    """Cota que en castellano va sin unidad si le sigue otra («entre 300 y 2.000 M$»)."""

    millones: Any

    def redactar(self, locale: str) -> str:
        if locale == "en":
            return formato.millones_usd(self.millones, (), locale)
        return formato.cifra(self.millones, 0, (), locale)


@dataclass(frozen=True)
class Veces:
    valor: Any
    frente_a: tuple = ()

    def redactar(self, locale: str) -> str:
        t = formato.cifra(self.valor, 1, self.frente_a, locale)
        if locale == "en":
            return f"{t}x"
        return f"{t} {'vez' if t == '1' else 'veces'}"


@dataclass(frozen=True)
class Regla:
    """Título de una regla del catálogo."""

    clave: str

    def redactar(self, locale: str) -> str:
        propio = MESSAGES[locale].get(f"liga_catalogo_regla_{self.clave}")
        if propio is not None:
            return propio
        from app.liga.motor.catalogo import regla_de

        regla = regla_de(self.clave)
        if regla is None:
            return self.clave
        return (regla.titulo_en if locale == "en" else None) or regla.titulo


@dataclass(frozen=True)
class Ajuste:
    """Etiqueta de un ajuste de regla."""

    nombre: str

    def redactar(self, locale: str) -> str:
        return MESSAGES[locale][f"liga_catalogo_parametro_{self.nombre}"]


@dataclass(frozen=True)
class Peso:
    """Etiqueta de uno de los cinco pesos, en minúsculas o tal cual."""

    clave: str
    minusculas: bool = False

    def redactar(self, locale: str) -> str:
        texto = MESSAGES[locale][f"liga_catalogo_peso_{self.clave}"]
        return texto.lower() if self.minusculas else texto


@dataclass(frozen=True)
class Sector:
    """Nombre de un sector de Yahoo en minúsculas; en inglés es el propio nombre de Yahoo."""

    nombre: str

    def redactar(self, locale: str) -> str:
        if locale == "en":
            return self.nombre.lower()
        from app.liga.motor.catalogo import sector_es

        return sector_es(self.nombre).lower()


@dataclass(frozen=True)
class ListaSectores:
    sectores: tuple

    def redactar(self, locale: str) -> str:
        from app.liga.motor.catalogo import SECTORES_ES

        nombres = [Sector(s).redactar(locale) for s in SECTORES_ES if s in self.sectores]
        if len(nombres) == 1:
            return nombres[0]
        if locale == "en":
            return (f"{nombres[0]} and {nombres[1]}" if len(nombres) == 2
                    else f"{', '.join(nombres[:-1])}, and {nombres[-1]}")
        # «tecnología e industria»: la «y» pasa a «e» ante el sonido «i».
        y = "e" if nombres[-1].startswith("i") else "y"
        return f"{', '.join(nombres[:-1])} {y} {nombres[-1]}"


@dataclass(frozen=True)
class Lista:
    """Elementos sueltos separados por comas (tickers, campos)."""

    elementos: tuple

    def redactar(self, locale: str) -> str:
        return ", ".join(str(e) for e in self.elementos)


def _valor(v: Any, locale: str) -> Any:
    if isinstance(v, (Texto, TextoPerezoso)):
        return v.en(locale)
    if hasattr(v, "redactar"):
        return v.redactar(locale)
    return v


def _redactar(codigo: str, params: Mapping[str, Any], locale: str) -> str:
    return MESSAGES[locale][codigo].format(**{k: _valor(v, locale) for k, v in params.items()})


class Texto(str):
    """Texto en español con su código y sus parámetros para redactarlo en otro idioma."""

    codigo: str
    params: Mapping[str, Any]

    def __new__(cls, codigo: str, **params: Any) -> Texto:
        obj = super().__new__(cls, _redactar(codigo, params, "es"))
        obj.codigo = codigo
        obj.params = params
        return obj

    def en(self, locale: str) -> str:
        return _redactar(self.codigo, self.params, locale)

    def __reduce__(self) -> tuple:
        return (_reconstruir, (self.codigo, dict(self.params)))

    @property
    def sin_dato(self) -> bool:
        """Que no se pueda saber si la cumple porque falta un dato, no porque no la cumpla."""
        return self.codigo.startswith("motor_sin_dato")


class TextoPerezoso:
    """Retrasa el redactado de un fallo de regla hasta que alguien lee o compara su texto."""

    __slots__ = ("_fn", "_no_es_codigos", "_no_es_textos", "_resuelto")

    def __init__(self, fn: Any, no_es: tuple[Texto, ...] = ()) -> None:
        self._fn = fn
        self._no_es_codigos = frozenset(t.codigo for t in no_es)
        self._no_es_textos = frozenset(str(t) for t in no_es)
        self._resuelto: Texto | None = None

    def _materializar(self) -> Texto:
        resuelto = self._resuelto
        if resuelto is None:
            resuelto = self._fn()
            self._resuelto = resuelto
        return resuelto

    def en(self, locale: str) -> str:
        return self._materializar().en(locale)

    def redactar(self, locale: str) -> str:
        return self._materializar().en(locale)

    @property
    def sin_dato(self) -> bool:
        return self._materializar().sin_dato

    @property
    def codigo(self) -> str:
        return self._materializar().codigo

    @property
    def params(self) -> Mapping[str, Any]:
        return self._materializar().params

    def __eq__(self, other: object) -> bool:
        if other is None:
            return False
        if self._resuelto is None:
            if other is self:
                return True
            if isinstance(other, Texto) and other.codigo in self._no_es_codigos:
                return False
            if type(other) is str and other in self._no_es_textos:
                return False
            if type(other) is TextoPerezoso:
                return self._materializar() == other._materializar()
        return self._materializar() == other

    def __ne__(self, other: object) -> bool:
        return not self.__eq__(other)

    def __hash__(self) -> int:
        return hash(self._materializar())

    def __str__(self) -> str:
        return str(self._materializar())

    def __repr__(self) -> str:
        return repr(self._materializar())

    def __bool__(self) -> bool:
        return bool(self._materializar())

    def __len__(self) -> int:
        return len(self._materializar())

    def __iter__(self) -> Any:
        return iter(self._materializar())

    def __getitem__(self, item: Any) -> Any:
        return self._materializar()[item]

    def __contains__(self, item: object) -> bool:
        return item in self._materializar()

    def __add__(self, other: str) -> str:
        return self._materializar() + other

    def __radd__(self, other: str) -> str:
        return other + self._materializar()

    def __reduce__(self) -> tuple:
        t = self._materializar()
        return (_reconstruir, (t.codigo, dict(t.params)))

    def __getattr__(self, name: str) -> Any:
        return getattr(self._materializar(), name)


def _reconstruir(codigo: str, params: dict) -> Texto:
    return Texto(codigo, **params)


def presentar(valor: Any, locale: str) -> Any:
    """El texto en el idioma pedido; lo que no es un `Texto` pasa tal cual."""
    return valor.en(locale) if isinstance(valor, (Texto, TextoPerezoso)) else valor


def presentar_lista(valores: Iterable[Any], locale: str) -> str:
    return " ".join(str(presentar(v, locale)) for v in valores)
