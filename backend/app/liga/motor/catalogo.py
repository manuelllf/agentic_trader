"""Catálogo de reglas de la liga: los filtros exactos que una estrategia aplica a la foto del mes.

Una regla se guarda en la receta como `{"clave": "deuda", "params": {"anios": 2}}` (jsonb) y la
receta lleva una lista de ellas, en orden. Cada regla sabe describirse y explicar en castellano
por qué una empresa no la cumple, con sus cifras: «vale 1.900 M$ y pides más de 2.000 M$». Un
dato que falta nunca pasa, y la regla lo dice («no hay dato de deuda»).

Es código versionado: si una regla cambia de significado, sube `CATALOGO_VERSION`.
"""

from __future__ import annotations

import math
import re
import threading
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any

from app.liga.motor.formato import a_decimal, cifra
from app.liga.motor.mensajes import (
    Ajuste,
    Cifra,
    Lista,
    ListaSectores,
    Pct,
    Regla,
    Sector,
    Texto,
    Usd,
    UsdAbierto,
    Veces,
)
from app.per import per_desconocido

CATALOGO_VERSION = 1

# Los 11 sectores de Yahoo, con su nombre para los textos.
SECTORES_ES: dict[str, str] = {
    "Basic Materials": "Materiales básicos",
    "Communication Services": "Comunicaciones",
    "Consumer Cyclical": "Consumo cíclico",
    "Consumer Defensive": "Consumo básico",
    "Energy": "Energía",
    "Financial Services": "Servicios financieros",
    "Healthcare": "Salud",
    "Industrials": "Industria",
    "Real Estate": "Inmobiliario",
    "Technology": "Tecnología",
    "Utilities": "Servicios públicos",
}

_CHIPS = frozenset({"Semiconductors", "Semiconductor Equipment & Materials"})
_MILLON = Decimal(1_000_000)
_GRANDE = Decimal(10_000)
_MEDIANA = Decimal(2_000)
_PEQUENA = Decimal(300)
_CAIDA = Decimal(30)


class RecetaNoValida(ValueError):
    """Una receta o sus reglas no se pueden aplicar; `errores` dice por qué, en castellano."""

    def __init__(self, errores: list[str]) -> None:
        super().__init__(" ".join(errores))
        self.errores = errores


@dataclass(frozen=True)
class EmpresaFoto:
    """Una empresa de la foto del mes, tal como la lee el motor.

    Unidades: `market_cap_usd`, `deuda_total`, `caja_total` y `ebitda` en dólares (no millones);
    `dividend_yield_pct` ya en % (2.5 es un 2,5 %); `crecimiento_ventas`, `margen_operativo` y
    `roe`, `roa` y `margen_neto` en tanto por uno (0.05 es un 5 %); `per`, el de los últimos
    doce meses; `pb`, `ev_ebitda` y `liquidez_corriente` en veces; `fcf_pct` en % sobre la
    capitalización; `deuda_pn_pct`, `payout_pct`, `directivos_pct` y `cortos_pct` en %;
    `vs_sp_52s` en puntos porcentuales; `volumen_usd_dia` en millones de dólares al día;
    `beta` sin unidad; `max_52s`, el máximo del último año. `sector` e `industria`, los de
    Yahoo en inglés. Lo que acaba en `_pct` va en %; `ventas_musd`, en millones de dólares."""

    ticker: str
    nombre: str | None = None
    sector: str | None = None
    industria: str | None = None
    market_cap_usd: float | None = None
    precio: float | None = None
    max_52s: float | None = None
    per: float | None = None
    dividend_yield_pct: float | None = None
    crecimiento_ventas: float | None = None
    margen_operativo: float | None = None
    roe: float | None = None
    deuda_total: float | None = None
    caja_total: float | None = None
    ebitda: float | None = None
    pb: float | None = None
    ev_ebitda: float | None = None
    fcf_pct: float | None = None
    roa: float | None = None
    margen_neto: float | None = None
    deuda_pn_pct: float | None = None
    liquidez_corriente: float | None = None
    payout_pct: float | None = None
    beta: float | None = None
    vs_sp_52s: float | None = None
    volumen_usd_dia: float | None = None
    directivos_pct: float | None = None
    cortos_pct: float | None = None
    crecimiento_beneficio_pct: float | None = None
    fondos_pct: float | None = None
    margen_bruto_pct: float | None = None
    caida_maximo_pct: float | None = None
    subida_52s_pct: float | None = None
    ventas_musd: float | None = None
    precio_ventas: float | None = None
    per_futuro: float | None = None
    peg: float | None = None
    dividendo_5a_pct: float | None = None
    beneficio_neto: float | None = None


@dataclass(frozen=True)
class Parametro:
    """Un ajuste de una regla. Los numéricos van de `minimo` a `maximo`, de `paso` en `paso`;
    los de sectores (`tipo="sectores"`) son una lista no vacía de `SECTORES_ES`, sin defecto."""

    nombre: str
    etiqueta: str
    minimo: Decimal | None = None
    maximo: Decimal | None = None
    paso: Decimal | None = None
    defecto: int | float | None = None
    tipo: str = "numero"
    opcional: bool = False
    valores: tuple = ()


@dataclass(frozen=True)
class ReglaCatalogo:
    clave: str
    titulo: str
    fn_detalle: Callable[[Mapping[str, Any]], str] = field(repr=False)
    fn_evaluar: Callable[[EmpresaFoto, Mapping[str, Any]], str | None] = field(repr=False)
    parametros: tuple[Parametro, ...] = ()
    grupo: str = ""
    ofrecida: bool = True
    # Las que suman (temas, listas, sectores) se cumplen entre todas: basta con una.
    suma: bool = False
    # Lo de abajo solo lo llevan las reglas que viven en la BD (`reglas_datos`).
    titulo_en: str | None = None
    campo: str | None = None
    unidad: str = ""
    tope: bool = False
    empresas: tuple[str, ...] = ()
    industrias: tuple[str, ...] = ()
    pistas: str = ""
    de_datos: bool = False
    frases: tuple[str, str] | None = None
    frases_parcial: tuple[str, str] | None = None
    ayudas: tuple[str, str] | None = None

    def params_por_defecto(self) -> dict[str, Any]:
        return {p.nombre: p.defecto for p in self.parametros if p.defecto is not None}

    def detalle(self, params: Mapping[str, Any] | None = None) -> str:
        """La regla contada en una línea: «deuda neta inferior a 2 veces el EBITDA»."""
        return self.fn_detalle(self._con_defectos(params))

    def evaluar(self, empresa: EmpresaFoto, params: Mapping[str, Any] | None = None) -> str | None:
        """`None` si la empresa la cumple; si no, el motivo en castellano, sin punto final."""
        return self.fn_evaluar(empresa, self._con_defectos(params))

    def _con_defectos(self, params: Mapping[str, Any] | None) -> dict[str, Any]:
        todos = {**self.params_por_defecto(), **(params or {})}
        faltan = [p.nombre for p in self.parametros if p.nombre not in todos]
        if faltan:
            raise ValueError(f"«{self.titulo}» necesita {', '.join(faltan)}")
        return todos


@dataclass(frozen=True)
class ReglaPreparada:
    """Una regla ya validada, con sus ajustes: se evalúa miles de veces sin revalidar."""

    regla: ReglaCatalogo
    params: Mapping[str, Any]
    _pasa: Callable[[EmpresaFoto], bool] | None = field(default=None, init=False,
                                                        repr=False, compare=False)

    def evaluar(self, empresa: EmpresaFoto) -> str | None:
        return self.regla.fn_evaluar(empresa, self.params)

    def compilar_pasa(self) -> Callable[[EmpresaFoto], bool]:
        fn = self._pasa
        if fn is None:
            fn = _compilar_pasa(self.regla, self.params)
            object.__setattr__(self, "_pasa", fn)
        return fn

    def pasa(self, empresa: EmpresaFoto) -> bool:
        return self.compilar_pasa()(empresa)


# Tope de enteros exactos en float64 y margen muy por encima del error de redondeo.
_MAX_INT_EXACT = 1 << 53
_TOL_FLOAT = 1e-11
_MIN_NORMAL = 1e-290


def _como_float_seguro(valor: Any) -> float | None:
    tipo = type(valor)
    if tipo is float:
        if math.isfinite(valor) and (valor == 0.0 or abs(valor) >= _MIN_NORMAL):
            return valor
        return None
    if tipo is int and -_MAX_INT_EXACT <= valor <= _MAX_INT_EXACT:
        return float(valor)
    return None


def _umbral_float(valor: Any) -> tuple[float, float] | None:
    dec = a_decimal(valor)
    if dec is None:
        return None
    f = float(dec)
    if not math.isfinite(f) or (f != 0.0 and abs(f) < _MIN_NORMAL) or abs(f) > 1e100:
        return None
    return f, _TOL_FLOAT * max(1.0, abs(f))


_REGLAS_COMPARAR: dict[str, tuple[str, bool, int]] = {
    "pb": ("pb", False, 1),
    "ev_ebitda": ("ev_ebitda", False, 1),
    "fcf": ("fcf_pct", True, 1),
    "roa": ("roa", True, 100),
    "margen_neto": ("margen_neto", True, 100),
    "deuda_pn": ("deuda_pn_pct", False, 1),
    "liquidez_corriente": ("liquidez_corriente", True, 1),
    "payout": ("payout_pct", False, 1),
    "beta": ("beta", False, 1),
    "fuerza_sp": ("vs_sp_52s", True, 1),
    "liquidez": ("volumen_usd_dia", True, 1),
    "directivos": ("directivos_pct", True, 1),
    "cortos": ("cortos_pct", False, 1),
}


def _compilar_pasa(regla: ReglaCatalogo,
                   params: Mapping[str, Any]) -> Callable[[EmpresaFoto], bool]:
    """Evalúa solo si cumple sin redactar mensajes; cae al exacto con Decimal cerca del borde."""
    clave = regla.clave
    fallback = regla.fn_evaluar

    def exacto(e: EmpresaFoto) -> bool:
        return fallback(e, params) is None

    if regla.de_datos:
        return exacto
    if clave in ("grandes", "medianas"):
        umbral_f = 10_000.0 if clave == "grandes" else 2_000.0
        tol = _TOL_FLOAT * umbral_f

        def pasa_cap_mayor(e: EmpresaFoto) -> bool:
            raw = e.market_cap_usd
            if raw is None:
                return False
            f = _como_float_seguro(raw)
            if f is not None:
                if f <= 0.0:
                    return False
                cap_m = f / 1_000_000.0
                if abs(cap_m - umbral_f) > tol:
                    return cap_m > umbral_f
            return exacto(e)

        return pasa_cap_mayor
    if clave == "pequenas":
        def pasa_pequenas(e: EmpresaFoto) -> bool:
            raw = e.market_cap_usd
            if raw is None:
                return False
            f = _como_float_seguro(raw)
            if f is not None:
                if f <= 0.0:
                    return False
                cap_m = f / 1_000_000.0
                if abs(cap_m - 300.0) > 1e-8 and abs(cap_m - 2_000.0) > 1e-8:
                    return 300.0 <= cap_m <= 2_000.0
            return exacto(e)

        return pasa_pequenas
    if clave == "tamano":
        desde_par = _umbral_float(params["desde"])
        hasta_dec = a_decimal(params["hasta"])
        hasta_par = _umbral_float(hasta_dec) if hasta_dec is not None else None
        if desde_par is None or hasta_par is None:
            return exacto
        desde_f, desde_tol = desde_par
        hasta_f, hasta_tol = hasta_par
        abierto = hasta_dec == 5_000_000

        def pasa_tamano(e: EmpresaFoto) -> bool:
            raw = e.market_cap_usd
            if raw is None:
                return False
            f = _como_float_seguro(raw)
            if f is not None:
                if f <= 0.0:
                    return False
                cap_m = f / 1_000_000.0
                if abs(cap_m - desde_f) > desde_tol:
                    if cap_m < desde_f:
                        return False
                    if abierto:
                        return True
                    if abs(cap_m - hasta_f) > hasta_tol:
                        return cap_m < hasta_f
            return exacto(e)

        return pasa_tamano
    if clave == "deuda":
        maximo_par = _umbral_float(params["anios"])
        if maximo_par is None:
            return exacto
        maximo_f, _ = maximo_par

        def pasa_deuda(e: EmpresaFoto) -> bool:
            deuda_raw, caja_raw = e.deuda_total, e.caja_total
            if deuda_raw is None or caja_raw is None:
                return False
            deuda = _como_float_seguro(deuda_raw)
            caja = _como_float_seguro(caja_raw)
            if deuda is not None and caja is not None:
                escala_dc = abs(deuda) + abs(caja)
                if escala_dc == 0.0:
                    return True
                neta = deuda - caja
                if abs(neta) > _TOL_FLOAT * escala_dc:
                    if neta < 0.0:
                        return True
                    ebitda_raw = e.ebitda
                    if ebitda_raw is None:
                        return False
                    ebitda = _como_float_seguro(ebitda_raw)
                    if ebitda is not None:
                        if ebitda <= 0.0:
                            return False
                        limite = maximo_f * ebitda
                        if (math.isfinite(limite)
                                and abs(neta - limite) > _TOL_FLOAT * (escala_dc + abs(limite))):
                            return neta < limite
            return exacto(e)

        return pasa_deuda
    if clave == "caja_neta":
        def pasa_caja_neta(e: EmpresaFoto) -> bool:
            deuda_raw, caja_raw = e.deuda_total, e.caja_total
            if deuda_raw is None or caja_raw is None:
                return False
            deuda = _como_float_seguro(deuda_raw)
            caja = _como_float_seguro(caja_raw)
            if deuda is not None and caja is not None:
                escala_dc = abs(deuda) + abs(caja)
                if escala_dc == 0.0:
                    return False
                diff = caja - deuda
                if abs(diff) > _TOL_FLOAT * escala_dc:
                    return diff > 0.0
            return exacto(e)

        return pasa_caja_neta
    if clave == "barata":
        maximo_par = _umbral_float(params["per"])
        if maximo_par is None:
            return exacto
        maximo_f, tol = maximo_par

        def pasa_barata(e: EmpresaFoto) -> bool:
            raw = e.per
            if raw is None:
                return False
            f = _como_float_seguro(raw)
            if f is not None:
                if f < 1.0:
                    return False
                if abs(f - maximo_f) > tol:
                    return f < maximo_f
            return exacto(e)

        return pasa_barata
    if clave == "dividendo":
        par = _umbral_float(params["dividendo_pct"])
        return _compilar_campo("dividend_yield_pct", True, 1, par, False, exacto)
    if clave == "crecen":
        par = _umbral_float(params["crecimiento_pct"])
        return _compilar_campo("crecimiento_ventas", True, 100, par, False, exacto)
    if clave == "margen":
        par = _umbral_float(params["margen_pct"])
        return _compilar_campo("margen_operativo", True, 100, par, False, exacto)
    if clave == "rentables":
        par = _umbral_float(params["roe_pct"])
        return _compilar_campo("roe", True, 100, par, False, exacto)
    if clave in ("castigadas", "castigadas_pct"):
        umbral_raw = _CAIDA if clave == "castigadas" else params["p"]
        par = _umbral_float(umbral_raw)
        if par is None:
            return exacto
        umbral_f, _ = par

        def pasa_castigada(e: EmpresaFoto) -> bool:
            p_raw, m_raw = e.precio, e.max_52s
            if p_raw is None or m_raw is None:
                return False
            precio = _como_float_seguro(p_raw)
            maximo = _como_float_seguro(m_raw)
            if precio is not None and maximo is not None:
                if precio <= 0.0 or maximo <= 0.0:
                    return False
                caida = (1.0 - precio / maximo) * 100.0
                if math.isfinite(caida):
                    tol = _TOL_FLOAT * max(100.0, abs(caida), abs(umbral_f))
                    if abs(caida - umbral_f) > tol:
                        return caida >= umbral_f
            return exacto(e)

        return pasa_castigada
    if clave == "sin_energia":
        return lambda e: (s := texto_limpio(e.sector)) is not None and s != "Energy"
    if clave == "sin_bancos":
        return lambda e: (i := texto_limpio(e.industria)) is not None and not i.startswith("Banks")
    if clave == "sin_tabaco":
        return lambda e: (i := texto_limpio(e.industria)) is not None and i != "Tobacco"
    if clave == "solo_chips":
        return lambda e: texto_limpio(e.industria) in _CHIPS
    if clave == "solo_sectores":
        sectores = frozenset(params["sectores"])
        return lambda e: texto_limpio(e.sector) in sectores
    if clave == "sin_sectores":
        sectores = frozenset(params["sectores"])
        return lambda e: (s := texto_limpio(e.sector)) is not None and s not in sectores
    spec = _REGLAS_COMPARAR.get(clave)
    if spec is not None:
        campo, mayor, escala = spec
        par = _umbral_float(params["p"])
        return _compilar_campo(campo, mayor, escala, par, clave == "ev_ebitda", exacto)
    return exacto


def _compilar_campo(campo: str, mayor: bool, escala: int, par: tuple[float, float] | None,
                    exigir_positivo: bool,
                    exacto: Callable[[EmpresaFoto], bool]) -> Callable[[EmpresaFoto], bool]:
    if par is None:
        return exacto
    umbral_f, base_tol = par

    def pasa(e: EmpresaFoto) -> bool:
        raw = getattr(e, campo)
        if raw is None:
            return False
        f = _como_float_seguro(raw)
        if f is not None:
            val = f * 100.0 if escala == 100 else f
            if math.isfinite(val):
                if exigir_positivo and val <= 0.0:
                    return False
                tol = base_tol if escala == 1 else _TOL_FLOAT * max(1.0, abs(umbral_f), abs(val))
                if abs(val - umbral_f) > tol:
                    return val > umbral_f if mayor else val < umbral_f
        return exacto(e)

    return pasa


def sector_es(sector: str) -> str:
    """Nombre en castellano de un sector de Yahoo; si no es de los 11, tal cual."""
    return SECTORES_ES.get(sector, sector)


# --- Evaluación: None si pasa; si no, el motivo -------------------------------------------------


def texto_limpio(valor: str | None) -> str | None:
    if not isinstance(valor, str):
        return None
    return valor.strip() or None


_texto = texto_limpio


def _capitalizacion(e: EmpresaFoto) -> Decimal | None:
    """En millones de dólares, que es como se habla de ella."""
    cap = a_decimal(e.market_cap_usd)
    return cap / _MILLON if cap is not None and cap > 0 else None


def _mas_de(e: EmpresaFoto, umbral: Decimal) -> Texto | None:
    cap = _capitalizacion(e)
    if cap is None:
        return Texto("motor_sin_dato_capitalizacion")
    if cap > umbral:
        return None
    return Texto("motor_cap_mayor", cap=Usd(cap, (umbral,)), umbral=Usd(umbral))


def _grandes(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
    return _mas_de(e, _GRANDE)


def _medianas(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
    return _mas_de(e, _MEDIANA)


def _pequenas(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
    cap = _capitalizacion(e)
    if cap is None:
        return Texto("motor_sin_dato_capitalizacion")
    if _PEQUENA <= cap <= _MEDIANA:
        return None
    return Texto("motor_cap_entre", cap=Usd(cap, (_PEQUENA, _MEDIANA)), desde=UsdAbierto(_PEQUENA),
                 hasta=Usd(_MEDIANA))


def _deuda_y_caja(e: EmpresaFoto) -> tuple[Decimal, Decimal] | Texto:
    deuda, caja = a_decimal(e.deuda_total), a_decimal(e.caja_total)
    if deuda is None:
        return Texto("motor_sin_dato_deuda")
    if caja is None:
        return Texto("motor_sin_dato_caja")
    return deuda, caja


def _deuda(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
    datos = _deuda_y_caja(e)
    if isinstance(datos, Texto):
        return datos
    deuda, caja = datos
    neta = deuda - caja
    if neta <= 0:
        return None
    ebitda = a_decimal(e.ebitda)
    if ebitda is None:
        return Texto("motor_sin_dato_ebitda")
    if ebitda <= 0:
        return Texto("motor_ebitda_no_positivo")
    maximo = a_decimal(p["anios"])
    ratio = neta / ebitda
    if ratio < maximo:
        return None
    return Texto("motor_deuda_ratio", ratio=Veces(ratio, (maximo,)), maximo=Veces(maximo))


def _caja_neta(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
    datos = _deuda_y_caja(e)
    if isinstance(datos, Texto):
        return datos
    deuda, caja = datos
    if caja > deuda:
        return None
    return Texto("motor_caja_igual" if caja == deuda else "motor_caja_menor")


def _barata(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
    per = a_decimal(e.per)
    maximo = a_decimal(p["per"])
    # El absurdo positivo menor de 1 no es una empresa barata: es un PER que no sabemos.
    if per_desconocido(per):
        return Texto("motor_per_desconocido")
    if per is None or per == 0:
        return Texto("motor_sin_dato_per")
    if per < 0:
        return Texto("motor_per_negativo")
    if per < maximo:
        return None
    return Texto("motor_per_alto", per=Cifra(per, 1, (maximo,)), maximo=Cifra(maximo))


def _dividendo(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
    rentabilidad = a_decimal(e.dividend_yield_pct)
    if rentabilidad is None:
        return Texto("motor_sin_dato_dividendo")
    minimo = a_decimal(p["dividendo_pct"])
    if rentabilidad > minimo:
        return None
    return Texto("motor_dividendo_bajo", dividendo=Pct(rentabilidad, 1, (minimo,)),
                 minimo=Pct(minimo))


def _crecen(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
    ratio = a_decimal(e.crecimiento_ventas)
    if ratio is None:
        return Texto("motor_sin_dato_crecimiento")
    minimo = a_decimal(p["crecimiento_pct"])
    pct = ratio * 100
    if pct > minimo:
        return None
    if pct < 0 and cifra(-pct) != "0":
        return Texto("motor_crecimiento_caida", caida=Pct(-pct), minimo=Pct(minimo))
    return Texto("motor_crecimiento_bajo", pct=Pct(pct, 1, (minimo,)), minimo=Pct(minimo))


def _margen(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
    ratio = a_decimal(e.margen_operativo)
    if ratio is None:
        return Texto("motor_sin_dato_margen")
    minimo = a_decimal(p["margen_pct"])
    pct = ratio * 100
    if pct > minimo:
        return None
    return Texto("motor_margen_bajo", pct=Pct(pct, 1, (minimo,)), minimo=Pct(minimo))


def _rentables(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
    ratio = a_decimal(e.roe)
    if ratio is None:
        return Texto("motor_sin_dato_roe")
    minimo = a_decimal(p["roe_pct"])
    pct = ratio * 100
    if pct > minimo:
        return None
    if pct < 0 and cifra(-pct) != "0":
        return Texto("motor_roe_perdida", pct=Pct(-pct), minimo=Pct(minimo))
    return Texto("motor_roe_bajo", pct=Pct(pct, 1, (minimo,)), minimo=Pct(minimo))


def _castigadas(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
    precio, maximo = a_decimal(e.precio), a_decimal(e.max_52s)
    if precio is None or precio <= 0:
        return Texto("motor_sin_dato_precio")
    if maximo is None or maximo <= 0:
        return Texto("motor_sin_dato_maximo")
    caida = (1 - precio / maximo) * 100
    if caida >= _CAIDA:
        return None
    if caida <= 0 or cifra(caida) == "0":
        return Texto("motor_castigada_en_maximo", umbral=Pct(_CAIDA))
    return Texto("motor_castigada_distancia", caida=Pct(caida, 1, (_CAIDA,)), umbral=Pct(_CAIDA))


def _sin_energia(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
    sector = _texto(e.sector)
    if sector is None:
        return Texto("motor_sin_dato_sector")
    return Texto("motor_energia") if sector == "Energy" else None


def _sin_bancos(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
    industria = _texto(e.industria)
    if industria is None:
        return Texto("motor_sin_dato_industria")
    return Texto("motor_banco") if industria.startswith("Banks") else None


def _sin_tabaco(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
    industria = _texto(e.industria)
    if industria is None:
        return Texto("motor_sin_dato_industria")
    return Texto("motor_tabaco") if industria == "Tobacco" else None


def _solo_chips(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
    industria = _texto(e.industria)
    if industria is None:
        return Texto("motor_sin_dato_industria")
    return None if industria in _CHIPS else Texto("motor_no_chips")


def _solo_sectores(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
    sector = _texto(e.sector)
    if sector is None:
        return Texto("motor_sin_dato_sector")
    if sector in p["sectores"]:
        return None
    return Texto("motor_sector_fuera", sector=Sector(sector))


def _sin_sectores(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
    sector = _texto(e.sector)
    if sector is None:
        return Texto("motor_sin_dato_sector")
    if sector in p["sectores"]:
        return Texto("motor_sector_dejado", sector=Sector(sector))
    return None


def _tamano(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
    cap = _capitalizacion(e)
    if cap is None:
        return Texto("motor_sin_dato_capitalizacion")
    desde, hasta = a_decimal(p["desde"]), a_decimal(p["hasta"])
    if cap >= desde and (hasta == 5_000_000 or cap < hasta):
        return None
    if cap < desde:
        return Texto("motor_tamano_minimo", cap=Usd(cap, (desde,)), desde=Usd(desde))
    return Texto("motor_tamano_maximo", cap=Usd(cap, (hasta,)), hasta=Usd(hasta))


def _detalle_tamano(p: Mapping[str, Any]) -> Texto:
    desde, hasta = a_decimal(p["desde"]), a_decimal(p["hasta"])
    if hasta == 5_000_000:
        return Texto("motor_det_tamano_abierto", desde=Usd(desde))
    return Texto("motor_det_tamano", desde=Usd(desde), hasta=Usd(hasta))


def _comparar(e: EmpresaFoto, p: Mapping[str, Any], clave: str, campo: str,
              mayor: bool, formato: type, escala: int = 1) -> Texto | None:
    valor = a_decimal(getattr(e, campo))
    if valor is None:
        return Texto(f"motor_sin_dato_{campo}")
    umbral = a_decimal(p["p"])
    valor *= escala
    if clave == "ev_ebitda" and valor <= 0:
        return Texto("motor_ev_ebitda_no_positivo", valor=formato(valor))
    cumple = valor > umbral if mayor else valor < umbral
    if cumple:
        return None
    return Texto(f"motor_{clave}_fallo", valor=formato(valor, frente_a=(umbral,)),
                 umbral=formato(umbral))


def _castigadas_pct(e: EmpresaFoto, p: Mapping[str, Any]) -> Texto | None:
    precio, maximo = a_decimal(e.precio), a_decimal(e.max_52s)
    if precio is None or precio <= 0:
        return Texto("motor_sin_dato_precio")
    if maximo is None or maximo <= 0:
        return Texto("motor_sin_dato_maximo")
    caida = (1 - precio / maximo) * 100
    umbral = a_decimal(p["p"])
    if caida >= umbral:
        return None
    return Texto("motor_castigada_distancia", caida=Pct(caida, 1, (umbral,)), umbral=Pct(umbral))


_ANIOS = Parametro("anios", "el ratio deuda neta/EBITDA máximo (veces)",
                   Decimal("0.5"), Decimal(5), Decimal("0.5"), 2)
_PER = Parametro("per", "el PER máximo", Decimal(8), Decimal(40), Decimal(1), 18)
_CRECIMIENTO_PCT = Parametro("crecimiento_pct", "el crecimiento interanual mínimo (%)",
                             Decimal(0), Decimal(100), Decimal(1), 5, opcional=True)
_MARGEN_PCT = Parametro("margen_pct", "el margen operativo mínimo (%)",
                        Decimal(0), Decimal(100), Decimal(1), 15, opcional=True)
_ROE_PCT = Parametro("roe_pct", "el ROE mínimo (%)", Decimal(0), Decimal(100), Decimal(1), 15,
                     opcional=True)
_DIVIDENDO_PCT = Parametro("dividendo_pct", "la rentabilidad por dividendo mínima (%)",
                           Decimal(0), Decimal(30), Decimal("0.5"), Decimal("2.5"),
                           opcional=True)
_SECTORES = Parametro("sectores", "los sectores", tipo="sectores")

CATALOGO: dict[str, ReglaCatalogo] = {r.clave: r for r in (
    ReglaCatalogo("grandes", "Empresas grandes",
                  lambda p: Texto("motor_det_cap_mayor", umbral=Usd(_GRANDE)), _grandes,
                  grupo="tamano", ofrecida=False),
    ReglaCatalogo("medianas", "Medianas o grandes",
                  lambda p: Texto("motor_det_cap_mayor", umbral=Usd(_MEDIANA)), _medianas,
                  grupo="tamano", ofrecida=False),
    ReglaCatalogo("pequenas", "Pequeñas",
                  lambda p: Texto("motor_det_cap_entre", desde=UsdAbierto(_PEQUENA),
                                  hasta=Usd(_MEDIANA)),
                  _pequenas, grupo="tamano", ofrecida=False),
    ReglaCatalogo("deuda", "Poca deuda",
                  lambda p: Texto("motor_det_deuda", veces=Veces(a_decimal(p["anios"]))),
                  _deuda, (_ANIOS,), grupo="deuda"),
    ReglaCatalogo("caja_neta", "Más caja que deuda", lambda p: Texto("motor_det_caja_neta"),
                  _caja_neta, grupo="deuda"),
    ReglaCatalogo("barata", "Que no esté cara",
                  lambda p: Texto("motor_det_per", per=Cifra(a_decimal(p["per"]))), _barata,
                  (_PER,), grupo="precio"),
    ReglaCatalogo("dividendo", "Reparte dividendo",
                  lambda p: Texto("motor_det_dividendo",
                                  pct=Pct(a_decimal(p["dividendo_pct"]))),
                  _dividendo, (_DIVIDENDO_PCT,), grupo="dividendo"),
    ReglaCatalogo("crecen", "Crecimiento interanual de ventas",
                  lambda p: Texto("motor_det_crecimiento",
                                  pct=Pct(a_decimal(p["crecimiento_pct"]))),
                  _crecen, (_CRECIMIENTO_PCT,), grupo="crecimiento"),
    ReglaCatalogo("margen", "Buen margen",
                  lambda p: Texto("motor_det_margen", pct=Pct(a_decimal(p["margen_pct"]))),
                  _margen, (_MARGEN_PCT,), grupo="rentabilidad"),
    ReglaCatalogo("rentables", "Muy rentables",
                  lambda p: Texto("motor_det_roe", pct=Pct(a_decimal(p["roe_pct"]))),
                  _rentables, (_ROE_PCT,), grupo="rentabilidad"),
    ReglaCatalogo("castigadas", "Castigadas",
                  lambda p: Texto("motor_det_castigadas", pct=Pct(_CAIDA)), _castigadas,
                  grupo="riesgo", ofrecida=False),
    ReglaCatalogo("sin_energia", "Sin energía", lambda p: Texto("motor_det_sin_energia"),
                  _sin_energia, grupo="sectores"),
    ReglaCatalogo("sin_bancos", "Sin bancos", lambda p: Texto("motor_det_sin_bancos"),
                  _sin_bancos, grupo="sectores"),
    ReglaCatalogo("sin_tabaco", "Sin tabaco", lambda p: Texto("motor_det_sin_tabaco"),
                  _sin_tabaco, grupo="sectores"),
    ReglaCatalogo("solo_chips", "Solo chips", lambda p: Texto("motor_det_chips"),
                  _solo_chips, grupo="sectores", suma=True),
    ReglaCatalogo("solo_sectores", "Solo estos sectores",
                  lambda p: Texto("motor_det_sectores", lista=ListaSectores(tuple(p["sectores"]))),
                  _solo_sectores, (_SECTORES,), grupo="sectores", suma=True),
    ReglaCatalogo("sin_sectores", "Sin estos sectores",
                  lambda p: Texto("motor_det_sectores", lista=ListaSectores(tuple(p["sectores"]))),
                  _sin_sectores, (_SECTORES,), grupo="sectores"),
    ReglaCatalogo("pb", "Precio sobre valor contable",
                  lambda p: Texto("motor_det_pb", umbral=Veces(a_decimal(p["p"]))),
                  lambda e, p: _comparar(e, p, "pb", "pb", False, Veces, 1),
                  (Parametro("p", "el umbral", Decimal("0.5"), Decimal("10"),
                             Decimal("0.5"), 3),), grupo="precio"),
    ReglaCatalogo("ev_ebitda", "EV/EBITDA",
                  lambda p: Texto("motor_det_ev_ebitda", umbral=Veces(a_decimal(p["p"]))),
                  lambda e, p: _comparar(e, p, "ev_ebitda", "ev_ebitda", False, Veces, 1),
                  (Parametro("p", "el umbral", Decimal("2"), Decimal("40"),
                             Decimal("1"), 12),), grupo="precio"),
    ReglaCatalogo("fcf", "Flujo de caja libre",
                  lambda p: Texto("motor_det_fcf", umbral=Pct(a_decimal(p["p"]))),
                  lambda e, p: _comparar(e, p, "fcf", "fcf_pct", True, Pct, 1),
                  (Parametro("p", "el umbral", Decimal("-10"), Decimal("20"),
                             Decimal("0.5"), 4),), grupo="precio"),
    ReglaCatalogo("roa", "Rentabilidad de los activos",
                  lambda p: Texto("motor_det_roa", umbral=Pct(a_decimal(p["p"]))),
                  lambda e, p: _comparar(e, p, "roa", "roa", True, Pct, 100),
                  (Parametro("p", "el umbral", Decimal("0"), Decimal("30"),
                             Decimal("1"), 6),), grupo="rentabilidad"),
    ReglaCatalogo("margen_neto", "Margen neto",
                  lambda p: Texto("motor_det_margen_neto", umbral=Pct(a_decimal(p["p"]))),
                  lambda e, p: _comparar(e, p, "margen_neto", "margen_neto", True, Pct, 100),
                  (Parametro("p", "el umbral", Decimal("0"), Decimal("50"),
                             Decimal("1"), 10),), grupo="rentabilidad"),
    ReglaCatalogo("deuda_pn", "Deuda sobre patrimonio neto",
                  lambda p: Texto("motor_det_deuda_pn", umbral=Pct(a_decimal(p["p"]))),
                  lambda e, p: _comparar(e, p, "deuda_pn", "deuda_pn_pct", False, Pct, 1),
                  (Parametro("p", "el umbral", Decimal("0"), Decimal("300"),
                             Decimal("10"), 100),), grupo="deuda"),
    ReglaCatalogo("liquidez_corriente", "Liquidez corriente",
                  lambda p: Texto("motor_det_liquidez_corriente", umbral=Veces(a_decimal(p["p"]))),
                  lambda e, p: _comparar(e, p, "liquidez_corriente", "liquidez_corriente",
                                         True, Veces, 1),
                  (Parametro("p", "el umbral", Decimal("0.5"), Decimal("4"),
                             Decimal("0.1"), 1.5),), grupo="deuda"),
    ReglaCatalogo("payout", "Porcentaje del beneficio repartido",
                  lambda p: Texto("motor_det_payout", umbral=Pct(a_decimal(p["p"]))),
                  lambda e, p: _comparar(e, p, "payout", "payout_pct", False, Pct, 1),
                  (Parametro("p", "el umbral", Decimal("10"), Decimal("150"),
                             Decimal("5"), 70),), grupo="dividendo"),
    ReglaCatalogo("beta", "Sensibilidad al mercado (beta)",
                  lambda p: Texto("motor_det_beta", umbral=Cifra(a_decimal(p["p"]))),
                  lambda e, p: _comparar(e, p, "beta", "beta", False, Cifra, 1),
                  (Parametro("p", "el umbral", Decimal("0.2"), Decimal("2.5"),
                             Decimal("0.1"), 1.2),), grupo="riesgo"),
    ReglaCatalogo("fuerza_sp", "Fuerza frente al S&P 500",
                  lambda p: Texto("motor_det_fuerza_sp", umbral=Cifra(a_decimal(p["p"]))),
                  lambda e, p: _comparar(e, p, "fuerza_sp", "vs_sp_52s", True, Cifra, 1),
                  (Parametro("p", "el umbral", Decimal("-50"), Decimal("100"),
                             Decimal("5"), 0),), grupo="riesgo"),
    ReglaCatalogo("liquidez", "Volumen diario en dólares",
                  lambda p: Texto("motor_det_liquidez", umbral=Usd(a_decimal(p["p"]))),
                  lambda e, p: _comparar(e, p, "liquidez", "volumen_usd_dia", True, Usd, 1),
                  (Parametro("p", "el umbral", defecto=1, tipo="lista",
                             valores=(0.1, 0.25, 0.5, 1, 2, 5, 10, 25, 50, 100)),), grupo="riesgo"),
    ReglaCatalogo("directivos", "Participación de directivos",
                  lambda p: Texto("motor_det_directivos", umbral=Pct(a_decimal(p["p"]))),
                  lambda e, p: _comparar(e, p, "directivos", "directivos_pct", True, Pct, 1),
                  (Parametro("p", "el umbral", Decimal("0"), Decimal("50"),
                             Decimal("1"), 5),), grupo="propiedad"),
    ReglaCatalogo("cortos", "Posiciones cortas",
                  lambda p: Texto("motor_det_cortos", umbral=Pct(a_decimal(p["p"]))),
                  lambda e, p: _comparar(e, p, "cortos", "cortos_pct", False, Pct, 1),
                  (Parametro("p", "el umbral", Decimal("0"), Decimal("40"),
                             Decimal("1"), 10),), grupo="propiedad"),
    ReglaCatalogo("castigadas_pct", "Caída desde el máximo",
                  lambda p: Texto("motor_det_castigadas_pct", pct=Pct(a_decimal(p["p"]))),
                  _castigadas_pct,
                  (Parametro("p", "el umbral", Decimal(10), Decimal(80), Decimal(5), 30),),
                  grupo="riesgo"),
    ReglaCatalogo("tamano", "Tamaño", _detalle_tamano, _tamano,
                  tuple(Parametro(nombre, etiqueta, defecto=defecto, tipo="lista",
                                  valores=(20, 50, 100, 300, 500, 1000, 2000, 5000, 10000,
                                           20000, 50000, 100000, 200000, 500000, 1000000,
                                           5000000))
                        for nombre, etiqueta, defecto in (("desde", "desde (M$)", 20),
                                                         ("hasta", "hasta (M$)", 5000000))),
                  grupo="tamano"),
)}

# Las reglas que son datos llegan de fuera (`catalogo_bd`): el motor no abre la BD.
_DE_DATOS: dict[str, ReglaCatalogo] = {}
_version_de_datos = 0
_lock_de_datos = threading.Lock()
_cargador: Callable[[], None] | None = None


def registrar_de_datos(reglas: Mapping[str, ReglaCatalogo]) -> None:
    global _DE_DATOS, _version_de_datos
    with _lock_de_datos:
        _DE_DATOS = {k: r for k, r in reglas.items() if k not in CATALOGO}
        _version_de_datos += 1


def version_de_datos() -> int:
    with _lock_de_datos:
        return _version_de_datos


def usar_cargador(cargador: Callable[[], None] | None) -> None:
    """Quién trae las reglas de datos cuando aparece una clave que aún no se conoce."""
    global _cargador
    _cargador = cargador


def regla_de(clave: object) -> ReglaCatalogo | None:
    """La regla de esa clave, sea del código o de la BD."""
    if not isinstance(clave, str):
        return None
    regla = CATALOGO.get(clave) or _DE_DATOS.get(clave)
    if regla is None and _cargador is not None:
        _cargador()
        regla = _DE_DATOS.get(clave)
    return regla


def reglas_de_datos() -> dict[str, ReglaCatalogo]:
    return dict(_DE_DATOS)


# Rangos de tamaño que no se solapan: juntas no dejan pasar a nadie.
_INCOMPATIBLES = (("grandes", "pequenas"), ("medianas", "pequenas"))


# --- Validación ----------------------------------------------------------------------------------


def validar_reglas(reglas: object) -> list[Texto]:
    """Errores de una lista de reglas, redactados en castellano; vacía si se puede aplicar."""
    if not isinstance(reglas, list):
        return [Texto("motor_val_lista")]
    errores: list[Texto] = []
    validas: dict[str, Mapping[str, Any]] = {}
    vistas: set[str] = set()
    for i, regla in enumerate(reglas, 1):
        if not isinstance(regla, Mapping) or not isinstance(regla.get("clave"), str):
            errores.append(Texto("motor_val_regla_forma", i=i))
            continue
        sobran = sorted(str(k) for k in set(regla) - {"clave", "params"})
        if sobran:
            errores.append(Texto("motor_val_campos_sobran", i=i, campos=Lista(tuple(sobran))))
        clave = regla["clave"]
        entrada = regla_de(clave)
        if entrada is None:
            errores.append(Texto("motor_val_regla_desconocida", clave=clave))
            continue
        if clave in vistas:
            errores.append(Texto("motor_val_repetida", regla=Regla(clave)))
            continue
        vistas.add(clave)
        params = regla.get("params", {})
        if not isinstance(params, Mapping):
            errores.append(Texto("motor_val_ajustes_objeto", regla=Regla(clave)))
            continue
        propios = _validar_params(entrada, params)
        errores += propios
        if not propios:
            validas[clave] = params
    return errores + _contradicciones(validas)


def _validar_params(entrada: ReglaCatalogo, params: Mapping[str, Any]) -> list[Texto]:
    sobran = sorted(str(k) for k in set(params) - {p.nombre for p in entrada.parametros})
    errores = [Texto("motor_val_ajuste_sobra", regla=Regla(entrada.clave), extra=extra)
               for extra in sobran]
    for p in entrada.parametros:
        if p.nombre not in params:
            if not p.opcional:
                errores.append(Texto("motor_val_ajuste_falta", regla=Regla(entrada.clave),
                                     ajuste=p.nombre))
        elif p.tipo == "sectores":
            errores += _validar_sectores(entrada, params[p.nombre])
        elif p.tipo == "empresas":
            errores += _validar_empresas(entrada, params[p.nombre])
        elif p.tipo == "lista":
            valor = params[p.nombre]
            if (isinstance(valor, bool) or not isinstance(valor, int | float | Decimal)
                    or a_decimal(valor) is None or valor not in p.valores):
                errores.append(Texto("motor_val_lista_valor", regla=Regla(entrada.clave),
                                     etiqueta=Ajuste(p.nombre)))
        else:
            errores += _validar_numero(entrada, p, params[p.nombre])
    if entrada.clave == "tamano" and not errores:
        if a_decimal(params["desde"]) >= a_decimal(params["hasta"]):
            errores.append(Texto("motor_val_tamano_orden"))
    return errores


def _validar_numero(entrada: ReglaCatalogo, p: Parametro, valor: Any) -> list[Texto]:
    donde = {"regla": Regla(entrada.clave), "etiqueta": Ajuste(p.nombre)}
    if isinstance(valor, bool) or not isinstance(valor, int | float | Decimal):
        return [Texto("motor_val_numero", **donde)]
    d = a_decimal(valor)
    if d is None:
        return [Texto("motor_val_numero", **donde)]
    if p.minimo is None or p.maximo is None or p.paso is None:
        raise TypeError(f"el ajuste numérico «{p.nombre}» no tiene rango")
    if not p.minimo <= d <= p.maximo:
        return [Texto("motor_val_rango", **donde, desde=Cifra(p.minimo), hasta=Cifra(p.maximo))]
    if (d - p.minimo) % p.paso != 0:
        return [Texto("motor_val_paso", **donde, paso=Cifra(p.paso))]
    return []


def _validar_sectores(entrada: ReglaCatalogo, valor: Any) -> list[Texto]:
    regla = Regla(entrada.clave)
    if not isinstance(valor, list | tuple) or not valor:
        return [Texto("motor_val_sector_minimo", regla=regla)]
    errores: list[Texto] = []
    vistos: set[str] = set()
    for s in valor:
        if not isinstance(s, str) or s not in SECTORES_ES:
            errores.append(Texto("motor_val_sector_invalido", regla=regla, sector=s))
        elif s in vistos:
            errores.append(Texto("motor_val_sector_repetido", regla=regla, sector=Sector(s)))
        else:
            vistos.add(s)
    return errores


_TICKER = re.compile(r"[A-Z0-9][A-Z0-9.\-]{0,15}")
MAX_EMPRESAS_REGLA = 50


def _validar_empresas(entrada: ReglaCatalogo, valor: Any) -> list[Texto]:
    regla = Regla(entrada.clave)
    if not isinstance(valor, list | tuple) or not valor:
        return [Texto("motor_val_empresas_minimo", regla=regla)]
    if len(valor) > MAX_EMPRESAS_REGLA:
        return [Texto("motor_val_empresas_maximo", regla=regla, maximo=MAX_EMPRESAS_REGLA)]
    if any(not isinstance(t, str) or not _TICKER.fullmatch(t) for t in valor):
        return [Texto("motor_val_empresa_invalida", regla=regla)]
    if len(set(valor)) != len(valor):
        return [Texto("motor_val_empresa_repetida", regla=regla)]
    return []


def _contradicciones(validas: Mapping[str, Mapping[str, Any]]) -> list[Texto]:
    errores = [Texto("motor_val_incompatibles", a=Regla(a), b=Regla(b))
               for a, b in _INCOMPATIBLES if a in validas and b in validas]
    permitidos = set(SECTORES_ES)
    # Con más de una regla que suma, ninguna cierra la puerta por sí sola.
    suman = [k for k in validas if (r := regla_de(k)) is not None and r.suma]
    if "solo_sectores" in validas and len(suman) == 1:
        permitidos &= set(validas["solo_sectores"]["sectores"])
    if "sin_sectores" in validas:
        permitidos -= set(validas["sin_sectores"]["sectores"])
    if "sin_energia" in validas:
        permitidos.discard("Energy")
    if not permitidos:
        errores.append(Texto("motor_val_sin_sectores"))
    elif suman == ["solo_chips"] and "Technology" not in permitidos:
        errores.append(Texto("motor_val_chips", regla=Regla("solo_chips"),
                             sector=Sector("Technology")))
    return errores


# --- Aplicación ----------------------------------------------------------------------------------


def preparar(reglas: list[dict[str, Any]]) -> tuple[ReglaPreparada, ...]:
    """Valida las reglas y las deja listas para evaluar; `RecetaNoValida` si alguna no vale."""
    errores = validar_reglas(reglas)
    if errores:
        raise RecetaNoValida(errores)
    preparadas = []
    for regla in reglas:
        definicion = regla_de(regla["clave"])
        params = {k: tuple(v) if isinstance(v, list) else v
                  for k, v in definicion._con_defectos(
                      regla.get("params") or {}).items()}
        preparadas.append(ReglaPreparada(definicion, params))
    return tuple(preparadas)


def primer_fallo(empresa: EmpresaFoto, preparadas: tuple[ReglaPreparada, ...]) -> str | None:
    """El motivo de la primera regla que no cumple. Las que suman cuentan como una sola, en el
    sitio de la primera: basta con cumplir una de ellas."""
    suman = [r for r in preparadas if r.regla.suma]
    vistas = False
    for regla in preparadas:
        if not regla.regla.suma:
            motivo = regla.evaluar(empresa)
        elif vistas:
            continue
        else:
            vistas = True
            motivo = _fallo_de_las_que_suman(empresa, suman)
        if motivo is not None:
            return motivo
    return None


def _fallo_de_las_que_suman(empresa: EmpresaFoto, suman: list[ReglaPreparada]) -> Texto | None:
    motivos = []
    for regla in suman:
        motivo = regla.evaluar(empresa)
        if motivo is None:
            return None
        motivos.append(motivo)
    return motivos[0] if len(motivos) == 1 else Texto("motor_fuera_de_todas")


def comprobar(empresa: EmpresaFoto, preparadas: tuple[ReglaPreparada, ...]
              ) -> list[tuple[tuple[str, ...], str | None]]:
    """Cada regla con su detalle y su motivo de fallo; las que suman van juntas en una línea."""
    suman = [r for r in preparadas if r.regla.suma]
    resultado, vistas = [], False
    for regla in preparadas:
        if not regla.regla.suma:
            resultado.append(((regla.regla.detalle(regla.params),), regla.evaluar(empresa)))
        elif not vistas:
            vistas = True
            resultado.append((tuple(r.regla.detalle(r.params) for r in suman),
                              _fallo_de_las_que_suman(empresa, suman)))
    return resultado


def solo_listas_cerradas(reglas: list[dict[str, Any]]) -> int | None:
    """Cuántas empresas hay como mucho si todo lo que suma son empresas con nombre; si no, None."""
    suman = [r for r in reglas if (d := regla_de(r.get("clave"))) is not None and d.suma]
    listas = [(r.get("params") or {}).get("empresas") for r in suman]
    if not suman or any(not isinstance(x, list | tuple) for x in listas):
        return None
    return len({t for x in listas for t in x})


def fallo(empresa: EmpresaFoto, reglas: list[dict[str, Any]]) -> str | None:
    """El motivo de la primera regla que no cumple, en el orden de la receta; `None` si pasa."""
    return primer_fallo(empresa, preparar(reglas))


def regla_por_defecto(clave: str) -> dict[str, Any]:
    """La regla con sus ajustes por defecto, lista para guardar. Las de sectores no tienen
    defecto: hay que elegirlos."""
    return {"clave": clave, "params": CATALOGO[clave].params_por_defecto()}
