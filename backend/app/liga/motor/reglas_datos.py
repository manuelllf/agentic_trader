"""Reglas que son solo datos (`liga.reglas_catalogo`): cifras de la foto, temas, listas
y empresas sueltas. Aquí se convierten en `ReglaCatalogo` y se evalúan; sin BD ni red."""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from decimal import Decimal
from typing import Any

from app.liga.motor.catalogo import EmpresaFoto, Parametro, ReglaCatalogo, texto_limpio
from app.liga.motor.formato import a_decimal
from app.liga.motor.mensajes import Bilingue, Cifra, ListaCorta, Texto

MAX_EMPRESAS = 50
SUMAN = frozenset({"industria", "lista", "empresas"})


@dataclass(frozen=True)
class FilaRegla:
    """Una fila de `liga.reglas_catalogo`."""

    clave: str
    tipo: str
    grupo: str
    titulo_es: str
    titulo_en: str
    frase_es: str
    frase_en: str
    frase_parcial_es: str | None
    frase_parcial_en: str | None
    ayuda_es: str
    ayuda_en: str
    definicion: Mapping[str, Any]
    pistas: str = ""
    activa: bool = True
    orden: int = 0


def construir(f: FilaRegla) -> ReglaCatalogo:
    """La regla lista para evaluar; `ValueError` o `KeyError` si su definición no vale."""
    parametros, detalle, evaluar = _FORMAS[f.tipo](f)
    d = f.definicion
    return ReglaCatalogo(
        clave=f.clave, titulo=f.titulo_es, titulo_en=f.titulo_en, fn_detalle=detalle,
        fn_evaluar=evaluar, parametros=parametros, grupo=f.grupo, ofrecida=f.activa,
        suma=f.tipo in SUMAN, campo=d.get("campo"), unidad=d.get("unidad", ""),
        tope=d.get("mayor") is False, empresas=tuple(d.get("empresas", ())),
        industrias=tuple(d.get("industrias", ())), pistas=f.pistas, de_datos=True,
        frases=(f.frase_es, f.frase_en),
        frases_parcial=((f.frase_parcial_es, f.frase_parcial_en)
                        if f.frase_parcial_es and f.frase_parcial_en else None),
        ayudas=(f.ayuda_es, f.ayuda_en))


Forma = tuple[tuple[Parametro, ...], Callable[[Mapping[str, Any]], Texto],
              Callable[[EmpresaFoto, Mapping[str, Any]], Texto | None]]


def _titulo(f: FilaRegla) -> Bilingue:
    return Bilingue(f.titulo_es, f.titulo_en)


def _numero(f: FilaRegla) -> Forma:
    d = f.definicion
    campo, mayor, unidad = d["campo"], bool(d["mayor"]), d.get("unidad", "")
    _exigir_campo(campo)
    minimo, maximo, paso = (Decimal(str(d[k])) for k in ("minimo", "maximo", "paso"))
    if not minimo < maximo or paso <= 0:
        raise ValueError(f"{f.clave}: rango no válido")

    def cantidad(v: Any, frente_a: tuple = ()) -> Cifra:
        return Cifra(v, 1, frente_a, unidad)

    def detalle(p: Mapping[str, Any]) -> Texto:
        return Texto("motor_datos_minimo" if mayor else "motor_datos_maximo",
                     titulo=_titulo(f), umbral=cantidad(a_decimal(p["p"])))

    def evaluar(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
        valor, umbral = a_decimal(getattr(e, campo)), a_decimal(p["p"])
        if valor is None:
            return Texto("motor_sin_dato_de", titulo=_titulo(f))
        if valor >= umbral if mayor else valor <= umbral:
            return None
        return Texto("motor_datos_bajo" if mayor else "motor_datos_alto", titulo=_titulo(f),
                     valor=cantidad(valor, (umbral,)), umbral=cantidad(umbral))

    return (Parametro("p", "el umbral", minimo, maximo, paso, d["defecto"]),), detalle, evaluar


def _positivo(f: FilaRegla) -> Forma:
    campo = f.definicion["campo"]
    _exigir_campo(campo)

    def evaluar(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
        valor = a_decimal(getattr(e, campo))
        if valor is None:
            return Texto("motor_sin_dato_de", titulo=_titulo(f))
        return None if valor > 0 else Texto("motor_no_positivo", titulo=_titulo(f))

    return (), lambda p: Texto("motor_literal", texto=Bilingue(f.ayuda_es, f.ayuda_en)), evaluar


def _por_industria(dentro: bool) -> Callable[[FilaRegla], Forma]:
    def forma(f: FilaRegla) -> Forma:
        industrias = frozenset(f.definicion["industrias"])
        if not industrias:
            raise ValueError(f"{f.clave}: sin industrias")

        def evaluar(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
            industria = texto_limpio(e.industria)
            if industria is None:
                return Texto("motor_sin_dato_industria")
            if (industria in industrias) is dentro:
                return None
            return Texto("motor_tema_fuera" if dentro else "motor_tema_excluido",
                         titulo=_titulo(f))

        return (), lambda p: Texto("motor_literal", texto=_titulo(f)), evaluar

    return forma


def _por_empresas(dentro: bool) -> Callable[[FilaRegla], Forma]:
    def forma(f: FilaRegla) -> Forma:
        # Lo que cuenta es lo que guardó la receta: si una lista cambia después, la estrategia no.
        de_la_lista = list(f.definicion.get("empresas", [])) or None

        def evaluar(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
            if (e.ticker in p["empresas"]) is dentro:
                return None
            return Texto("motor_empresa_fuera" if dentro else "motor_empresa_excluida")

        return ((Parametro("empresas", "las empresas", tipo="empresas", defecto=de_la_lista),),
                lambda p: Texto("motor_literal", texto=ListaCorta(tuple(p["empresas"]))), evaluar)

    return forma


_FORMAS: dict[str, Callable[[FilaRegla], Forma]] = {
    "numero": _numero, "positivo": _positivo,
    "industria": _por_industria(True), "sin_industria": _por_industria(False),
    "lista": _por_empresas(True), "empresas": _por_empresas(True),
    "sin_empresas": _por_empresas(False),
}


def _exigir_campo(campo: str) -> None:
    if campo not in EmpresaFoto.__dataclass_fields__:
        raise ValueError(f"la foto no tiene «{campo}»")


def construir_todas(filas: Sequence[FilaRegla]) -> tuple[dict[str, ReglaCatalogo], list[str]]:
    """Las reglas por clave y las claves con una definición que no vale (no tumban al resto)."""
    buenas: dict[str, ReglaCatalogo] = {}
    malas: list[str] = []
    for f in sorted(filas, key=lambda x: (x.orden, x.clave)):
        try:
            buenas[f.clave] = construir(f)
        except (KeyError, TypeError, ValueError, ArithmeticError):
            malas.append(f.clave)
    return buenas, malas
