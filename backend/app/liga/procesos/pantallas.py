"""Pantallas públicas de datos: registro declarativo y evaluación determinista al vuelo.

Cada pantalla es una regla exacta sobre el escaneo de decisión guardado. El cálculo corre en Python
puro (sin LLM, sin red) desde scan_runs, scan_audit, fundamentals_snapshot y las tablas de la liga,
sin copias ni escrituras al cerrar el escaneo. La API pública cachea el resultado en memoria.
"""

from __future__ import annotations

import json
import logging
import re
import threading
import time
from collections import OrderedDict
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from statistics import median
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import settings
from app.liga.nombres_empresas import nombre_completo, nombres_referencia
from app.liga.procesos import datos as procesos_datos
from app.liga.procesos.componentes import tickers_componentes_sp500
from app.liga.procesos.comun import TZ_BOLSA, ErrorProceso, ProcesoOcupado
from app.per import PER_MINIMO_CONOCIDO

logger = logging.getLogger(__name__)

FILAS_PUBLICAS = 25          # filas que sirve la API pública (el snapshot guarda hasta 50)
TOPE_FILAS = 50
TOPE_MOVIMIENTOS = 50
PER_MINIMO = float(PER_MINIMO_CONOCIDO)  # bajo 1 la fuente deja absurdos: no es dato
PER_MAXIMO = 200.0           # fuera de [1, 200] el PER no entra en medianas ni percentiles
PER_BAJO_TOPE = 70.0
ROE_MIN = Decimal("0.15")
DEUDA_PN_MAX = Decimal("0.5")
CAP_PEQUENA_MIN = Decimal("300000000")
CAP_PEQUENA_MAX = Decimal("2000000000")
CAP_MEDIANA_MIN = Decimal("2000000000")
CAP_MEDIANA_MAX = Decimal("10000000000")
CLAVES_JEV = ("fundamentals", "valuation", "financing", "catalyst")
# Únicas claves del jsonb que leen la foto y la exclusión de fondos: el resto no sale nunca.
CLAVES_METRICAS = ("returnOnEquity", "debtToEquity", "totalCash", "totalDebt",
                   "netIncomeToCommon", "profitMargins", "revenueGrowth", "floatShares",
                   "ebitda")
MARGEN_NETO_MAX = Decimal("1")       # sobre el 100 % el margen es dato roto, no dato
CRECIMIENTO_MAX = Decimal("10")      # sobre el 1.000 % el crecimiento es dato roto
# Sin comparación de pertenencia: en subidas y bajadas el conjunto es el cambio de nota,
# y en más usadas no hay foto anterior de posiciones que comparar.
SIN_MOVIMIENTO = frozenset({
    "mayores-subidas-nota-mes", "mayores-bajadas-nota-mes", "mas-usadas-estrategias-vennett",
})
_FUERA_ES = ("Quedan fuera los fondos, los trusts inversores y las sociedades pantalla; "
             "los REIT operativos se quedan.")
_FUERA_EN = ("Funds, investment trusts and shell companies are excluded; "
             "operating REITs stay.")


def _dec(valor: object, exp: str | None = None) -> Decimal | None:
    if valor is None or isinstance(valor, bool):
        return None
    try:
        numero = valor if isinstance(valor, Decimal) else Decimal(str(valor))
    except (InvalidOperation, ValueError):
        return None
    if not numero.is_finite():
        return None
    return numero.quantize(Decimal(exp), rounding=ROUND_HALF_UP) if exp else numero


def _float(valor: object, digits: int = 2) -> float | None:
    numero = _dec(valor)
    return round(float(numero), digits) if numero is not None else None


def _fecha_bolsa(momento: datetime) -> date:
    if momento.tzinfo is None:
        momento = momento.replace(tzinfo=UTC)
    return momento.astimezone(TZ_BOLSA).date()


def _mediana(valores: Sequence[float]) -> float | None:
    return float(median(valores)) if valores else None


def _percentil(valores: Sequence[float], cuantil: float) -> float | None:
    if not valores:
        return None
    orden = sorted(valores)
    if len(orden) == 1:
        return orden[0]
    pos = (len(orden) - 1) * cuantil
    i = int(pos)
    j = min(i + 1, len(orden) - 1)
    return orden[i] + (orden[j] - orden[i]) * (pos - i)


# ---- Registro declarativo ------------------------------------------------------------------------

@dataclass(frozen=True)
class Pantalla:
    slug_es: str
    slug_en: str
    familia: str
    titulo_es: str
    titulo_en: str
    regla_es: str
    regla_en: str
    orden_es: str
    orden_en: str
    disponible: bool = True
    motivo_es: str | None = None
    motivo_en: str | None = None
    relacionadas: tuple[str, ...] = ()

    @property
    def clave(self) -> str:
        return self.slug_es

    def meta(self) -> dict[str, Any]:
        return {
            "clave": self.clave, "slug_es": self.slug_es, "slug_en": self.slug_en,
            "familia": self.familia, "titulo_es": self.titulo_es, "titulo_en": self.titulo_en,
            "regla_es": self.regla_es, "regla_en": self.regla_en,
            "orden_es": self.orden_es, "orden_en": self.orden_en,
            "disponible": self.disponible, "motivo_es": self.motivo_es,
            "motivo_en": self.motivo_en, "relacionadas": list(self.relacionadas),
        }


def _p(slug_es: str, slug_en: str, familia: str, titulo_es: str, titulo_en: str,
       regla_es: str, regla_en: str, orden_es: str, orden_en: str, *,
       disponible: bool = True, motivo_es: str | None = None, motivo_en: str | None = None,
       relacionadas: tuple[str, ...]) -> Pantalla:
    return Pantalla(slug_es=slug_es, slug_en=slug_en, familia=familia, titulo_es=titulo_es,
                    titulo_en=titulo_en, regla_es=f"{regla_es} {_FUERA_ES}",
                    regla_en=f"{regla_en} {_FUERA_EN}",
                    orden_es=orden_es, orden_en=orden_en, disponible=disponible,
                    motivo_es=motivo_es, motivo_en=motivo_en, relacionadas=relacionadas)


REGISTRO: tuple[Pantalla, ...] = (
    _p(
        "semiconductores-baratas-sector", "cheapest-semiconductor-stocks-vs-sector", "sector",
        "Semiconductores baratos frente a su sector",
        "Cheap semiconductor stocks versus their sector",
        "Empresas de la foto cuya industria de Yahoo es Semiconductors o Semiconductor Equipment "
        "& Materials. Pasa si su PER es al menos 1, como mucho 200 y queda por debajo de la "
        "mediana de PER de ese grupo de semiconductores en la misma foto.",
        "Companies in the photo whose Yahoo industry is Semiconductors or Semiconductor "
        "Equipment & Materials. Passes if its P/E is at least 1, at most 200 and below the median "
        "P/E of that semiconductor group in the same photo.",
        "PER ascendente; a igualdad, ticker.", "Ascending P/E; ticker breaks ties.",
        relacionadas=("software-infravalorado-por-per", "salud-infravalorada",
                      "industriales-infravaloradas"),
    ),
    _p(
        "software-infravalorado-por-per", "undervalued-software-stocks-by-pe", "sector",
        "Software infravalorado por PER",
        "Undervalued software stocks by P/E",
        "Empresas de la foto cuya industria de Yahoo empieza por Software. Pasa si su PER es "
        "al menos 1, como mucho 200 y queda por debajo de la mediana de PER del grupo de "
        "software en la misma foto.",
        "Companies in the photo whose Yahoo industry starts with Software. Passes if its P/E is "
        "at least 1, at most 200 and below the median P/E of the software group in the same photo.",
        "PER ascendente; a igualdad, ticker.", "Ascending P/E; ticker breaks ties.",
        relacionadas=("semiconductores-baratas-sector", "salud-infravalorada",
                      "crecimiento-rapido-rentable"),
    ),
    _p(
        "salud-infravalorada", "undervalued-healthcare-stocks", "sector",
        "Salud infravalorada", "Undervalued healthcare stocks",
        "Empresas del sector Healthcare de la foto. Pasa si su PER es al menos 1, como mucho "
        "200 y queda por debajo de la mediana de PER del sector Healthcare en la misma foto.",
        "Companies in the Healthcare sector of the photo. Passes if its P/E is at least 1, at most "
        "200 and below the median P/E of the Healthcare sector in the same photo.",
        "PER ascendente; a igualdad, ticker.", "Ascending P/E; ticker breaks ties.",
        relacionadas=("industriales-infravaloradas", "energia-infravalorada",
                      "financieras-infravaloradas"),
    ),
    _p(
        "industriales-infravaloradas", "undervalued-industrial-stocks", "sector",
        "Industriales infravaloradas", "Undervalued industrial stocks",
        "Empresas del sector Industrials de la foto. Pasa si su PER es al menos 1, como mucho "
        "200 y queda por debajo de la mediana de PER del sector Industrials en la misma foto.",
        "Companies in the Industrials sector of the photo. Passes if its P/E is at least 1, "
        "at most 200 and below the median P/E of the Industrials sector in the same photo.",
        "PER ascendente; a igualdad, ticker.", "Ascending P/E; ticker breaks ties.",
        relacionadas=("energia-infravalorada", "financieras-infravaloradas",
                      "alta-rentabilidad-baja-deuda"),
    ),
    _p(
        "energia-infravalorada", "undervalued-energy-stocks", "sector",
        "Energía infravalorada", "Undervalued energy stocks",
        "Empresas del sector Energy de la foto. Pasa si su PER es al menos 1, como mucho 200 y "
        "queda por debajo de la mediana de PER del sector Energy en la misma foto.",
        "Companies in the Energy sector of the photo. Passes if its P/E is at least 1, at most 200 "
        "and below the median P/E of the Energy sector in the same photo.",
        "PER ascendente; a igualdad, ticker.", "Ascending P/E; ticker breaks ties.",
        relacionadas=("financieras-infravaloradas", "pequenas-rentables",
                      "mucho-caja-poca-deuda"),
    ),
    _p(
        "financieras-infravaloradas", "undervalued-financial-stocks", "sector",
        "Financieras infravaloradas", "Undervalued financial stocks",
        "Empresas del sector Financial Services de la foto. Pasa si su PER es al menos 1, como "
        "mucho 200 y queda por debajo de la mediana de PER del sector Financial Services en la "
        "misma foto.",
        "Companies in the Financial Services sector of the photo. Passes if its P/E is at least 1, "
        "at most 200 and below the median P/E of the Financial Services sector in the same photo.",
        "PER ascendente; a igualdad, ticker.", "Ascending P/E; ticker breaks ties.",
        relacionadas=("salud-infravalorada", "industriales-infravaloradas",
                      "acciones-per-bajo-eeuu"),
    ),
    _p(
        "acciones-per-bajo-eeuu", "low-pe-us-stocks", "combinada",
        "Acciones de EE. UU. con PER bajo (incluidas financieras)",
        "Low P/E US stocks (financials included)",
        "Empresas puntuadas de la foto con PER al menos 1 y menor que 70, sin excluir "
        "financieras ni ningún sector.",
        "Scored companies in the photo with P/E at least 1 and below 70, without excluding "
        "financials or any sector.",
        "PER ascendente; a igualdad, ticker.", "Ascending P/E; ticker breaks ties.",
        relacionadas=("alta-rentabilidad-baja-deuda", "per-bajo-margen-alto",
                      "mayores-subidas-nota-mes"),
    ),
    _p(
        "alta-rentabilidad-baja-deuda", "high-roe-low-debt-us-stocks", "combinada",
        "Alta rentabilidad y poca deuda en EE. UU.",
        "High ROE and low debt US stocks",
        "Empresas con ROE superior al 15% y deuda sobre patrimonio (Debt/Equity) inferior a 0,5 "
        "veces en la foto.",
        "Companies with ROE above 15% and debt-to-equity below 0.5 times in the photo.",
        "Nota combinada descendente; capitalización y ticker desempatan.",
        "Descending Vennett score; market cap and ticker break ties.",
        relacionadas=("pequenas-rentables", "mucho-caja-poca-deuda",
                      "medianas-de-calidad"),
    ),
    _p(
        "pequenas-rentables", "profitable-small-cap-stocks", "combinada",
        "Pequeñas ya rentables", "Profitable small caps",
        "Empresas con capitalización entre 300 y 2.000 millones de dólares (el tramo de pequeñas "
        "del motor de la liga) y beneficio neto positivo en la foto.",
        "Companies with market cap between $300 million and $2 billion (the league engine's small "
        "cap band) and positive net income in the photo.",
        "Nota combinada descendente; capitalización y ticker desempatan.",
        "Descending Vennett score; market cap and ticker break ties.",
        relacionadas=("medianas-de-calidad", "crecimiento-rapido-rentable",
                      "mucho-caja-poca-deuda"),
    ),
    _p(
        "medianas-de-calidad", "high-quality-mid-cap-stocks", "combinada",
        "Medianas de calidad", "Quality mid caps",
        "Empresas con capitalización superior a 2.000 y hasta 10.000 millones de dólares, nota "
        "de valoración y nota de financiación del sistema por encima de la mediana de la foto "
        "cada una.",
        "Companies with market cap above $2 billion and up to $10 billion, with the system "
        "valuation and financing scores above their photo medians.",
        "Nota combinada descendente; capitalización y ticker desempatan.",
        "Descending Vennett score; market cap and ticker break ties.",
        relacionadas=("alta-rentabilidad-baja-deuda", "per-bajo-margen-alto",
                      "mayores-subidas-nota-mes"),
    ),
    _p(
        "per-bajo-margen-alto", "low-pe-high-margin-stocks", "combinada",
        "PER bajo y margen alto", "Low P/E and high margin",
        "Empresas con PER al menos 1, como mucho 200 y por debajo de la mediana de PER de su "
        "sector, y margen neto por encima de la mediana de margen neto de la foto.",
        "Companies with P/E at least 1, at most 200 and below their sector median P/E, and net "
        "margin above the photo median net margin.",
        "Nota combinada descendente; capitalización y ticker desempatan.",
        "Descending Vennett score; market cap and ticker break ties.",
        relacionadas=("acciones-per-bajo-eeuu", "alta-rentabilidad-baja-deuda",
                      "crecimiento-rapido-rentable"),
    ),
    _p(
        "crecimiento-rapido-rentable", "fast-growing-profitable-us-stocks", "combinada",
        "Crecimiento rápido y rentable en EE. UU.",
        "Fast-growing and profitable US stocks",
        "Empresas con crecimiento interanual de ingresos en el cuarto superior de la foto "
        "(percentil 75 o más) y beneficio neto positivo.",
        "Companies with year-over-year revenue growth in the top quarter of the photo (75th "
        "percentile or above) and positive net income.",
        "Nota de fundamentales del sistema descendente; nota combinada, capitalización y ticker "
        "desempatan.",
        "Descending fundamentals score from the system; Vennett score, market cap and ticker "
        "break ties.",
        relacionadas=("pequenas-rentables", "per-bajo-margen-alto",
                      "medianas-de-calidad"),
    ),
    _p(
        "mucho-caja-poca-deuda", "cash-rich-low-debt-stocks", "combinada",
        "Mucha caja y poca deuda", "Cash-rich and low-debt stocks",
        "Empresas con caja y equivalentes por encima de la deuda total en la foto.",
        "Companies with cash and equivalents above total debt in the photo.",
        "Nota combinada descendente; capitalización y ticker desempatan.",
        "Descending Vennett score; market cap and ticker break ties.",
        relacionadas=("alta-rentabilidad-baja-deuda", "medianas-de-calidad",
                      "pequenas-rentables"),
    ),
    _p(
        "mejores-sp500", "top-rated-sp500-stocks", "ranking",
        "Mejores notas del S&P 500", "Top-rated S&P 500 stocks",
        "Las notas combinadas más altas de las empresas del S&P 500.",
        "The highest combined scores of S&P 500 companies.",
        "Nota combinada descendente.", "Descending Vennett score.",
        relacionadas=("mayores-subidas-nota-mes", "mayores-bajadas-nota-mes",
                      "mas-usadas-estrategias-vennett"),
    ),
    _p(
        "peores-sp500", "lowest-rated-sp500-stocks", "ranking",
        "Peores notas del S&P 500", "Lowest-rated S&P 500 stocks",
        "Las notas combinadas más bajas de las empresas del S&P 500.",
        "The lowest combined scores of S&P 500 companies.",
        "Nota combinada ascendente.", "Ascending Vennett score.",
        relacionadas=("mayores-subidas-nota-mes", "mayores-bajadas-nota-mes",
                      "mas-usadas-estrategias-vennett"),
    ),
    _p(
        "mayores-subidas-nota-mes", "biggest-score-upgrades-this-month", "ranking",
        "Mayores subidas de nota este mes", "Biggest score upgrades this month",
        "Para cada empresa puntuada en el escaneo de decisión actual y en el anterior, diferencia "
        "entre la nota combinada actual y la del escaneo anterior. Pasan las que suben.",
        "For each company scored in the current and previous decision scans, difference between "
        "the current combined score and the previous scan's score. Those that rise pass.",
        "Cambio descendente; a igualdad, ticker.", "Descending change; ticker breaks ties.",
        relacionadas=("mayores-bajadas-nota-mes", "mas-usadas-estrategias-vennett",
                      "acciones-per-bajo-eeuu"),
    ),
    _p(
        "mayores-bajadas-nota-mes", "biggest-score-downgrades-this-month", "ranking",
        "Mayores bajadas de nota este mes", "Biggest score downgrades this month",
        "Para cada empresa puntuada en el escaneo de decisión actual y en el anterior, diferencia "
        "entre la nota combinada actual y la del escaneo anterior. Pasan las que bajan.",
        "For each company scored in the current and previous decision scans, difference between "
        "the current combined score and the previous scan's score. Those that fall pass.",
        "Cambio ascendente (la caída mayor primero); a igualdad, ticker.",
        "Ascending change (largest fall first); ticker breaks ties.",
        relacionadas=("mayores-subidas-nota-mes", "mas-usadas-estrategias-vennett",
                      "acciones-per-bajo-eeuu"),
    ),
    _p(
        "mas-usadas-estrategias-vennett", "most-used-stocks-in-vennett-strategies", "ranking",
        "Más usadas en las estrategias de Vennett",
        "Most used stocks in Vennett strategies",
        "Recuento de filas de posiciones de la liga en la jornada en juego por empresa, sin "
        "identificar cuentas. Pasan las presentes en al menos una cartera.",
        "Count of league position rows by company in the current game week, with no account "
        "identities. Those present in at least one portfolio pass.",
        "Veces presente descendente; estrategias distintas, nota y ticker desempatan.",
        "Descending times present; distinct strategies, score and ticker break ties.",
        relacionadas=("mayores-subidas-nota-mes", "mayores-bajadas-nota-mes",
                      "acciones-per-bajo-eeuu"),
    ),
)

_POR_SLUG: dict[str, Pantalla] = {}
for _pantalla in REGISTRO:
    _POR_SLUG[_pantalla.slug_es] = _pantalla
    _POR_SLUG[_pantalla.slug_en] = _pantalla


def registro_publico() -> list[dict[str, Any]]:
    return [p.meta() for p in REGISTRO]


def meta_por_slug(slug: str) -> dict[str, Any] | None:
    p = _POR_SLUG.get(slug)
    return p.meta() if p is not None else None


def pantalla_por_slug(slug: str) -> Pantalla | None:
    return _POR_SLUG.get(slug)


# ---- Foto pública: nota, percentil y rango ------------------------------------------------------

def calcular_nota(notas: Mapping[str, Decimal], pesos: Mapping[str, Any]) -> Decimal:
    """Media ponderada de las 4 notas (0-9) llevada a la escala 1-100 de la nota de Vennett."""
    pesos_dec = {k: Decimal(str(pesos[k])) for k in CLAVES_JEV}
    total = sum((p for p in pesos_dec.values() if p > 0), Decimal(0))
    if total <= 0:
        raise ErrorProceso("Los pesos del sistema no suman; "
                           "no se puede calcular la nota combinada.")
    nivel = sum((pesos_dec[k] * Decimal(notas[k]) for k in CLAVES_JEV
                 if pesos_dec[k] > 0), Decimal(0)) / total
    return (Decimal(1) + nivel / Decimal(9) * Decimal(99)).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP)


def _nota_bd(centesimas: object) -> Decimal | None:
    valor = _dec(centesimas)
    if valor is None:
        return None
    return (valor / Decimal(100)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _conf_bd(milesimas: object) -> Decimal | None:
    valor = _dec(milesimas)
    if valor is None:
        return None
    return (valor / Decimal(1000)).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)


def _metrica_decimal(metricas: Mapping[str, Any], clave: str, exp: str) -> Decimal | None:
    return _dec(metricas.get(clave), exp)


def _metricas_dict(metricas: object) -> Mapping[str, Any]:
    # Las rutas guardan las métricas como dict o como JSON en cadena; ahí se leen.
    if isinstance(metricas, Mapping):
        return metricas
    if isinstance(metricas, str) and metricas.strip():
        try:
            bruto = json.loads(metricas)
        except ValueError:
            return {}
        return bruto if isinstance(bruto, Mapping) else {}
    return {}


def _clave_con_dato(datos: Mapping[str, Any], clave: str) -> bool:
    valor = datos.get(clave)
    return valor is not None and valor != ""


def _fuera_del_screener(nombre: str | None, sector: str | None, industria: str | None,
                        metricas: object) -> bool:
    """Fondos fuera: Asset Management sin floatShares ni ebitda o sin nombre legible,
    luego la industria guardada y el nombre. Los REIT se quedan."""
    ind = (industria or "").strip().casefold()
    datos = _metricas_dict(metricas)
    sin_nombre_legible = not any(c.isalpha() for c in (nombre or ""))
    if ind == "asset management" and (
            sin_nombre_legible
            or (not _clave_con_dato(datos, "floatShares")
                and not _clave_con_dato(datos, "ebitda"))):
        return True
    if "closed-end" in ind or "exchange-traded fund" in ind or "shell compan" in ind:
        return True
    nom = (nombre or "").casefold()
    if "royalty trust" in nom or "closed-end" in nom or "closed end fund" in nom:
        return True
    # Un REIT se queda aunque el nombre lleve Trust.
    if ind.startswith("reit") or " reit" in ind or (sector or "").casefold() == "real estate":
        return False
    # El nombre completo manda sobre la industria: hay fondos cerrados guardados como
    # Asset Management y solo el nombre dice Term Trust o Fund.
    if re.search(r"\bterm trust\b", nom) or re.search(r"\bfund\b", nom):
        return True
    if "blank check" in nom:
        return True
    patron_spac = (r"\bacquisition\b[^.;]{0,40}\b"
                   r"(corp|corporation|company|co|inc|holdings|partners)\b")
    if re.search(patron_spac, nom):
        return True
    if re.search(r"\b(capital|equity) partners\b", nom):
        return True
    # Una gestora o un banco se queda aunque el nombre lleve Trust a secas.
    return False


def construir_foto(escaneadas: Sequence[Mapping[str, Any]],
                   fundamentales: Mapping[str, Mapping[str, Any]],
                   pesos: Mapping[str, Any]) -> list[dict[str, Any]]:
    """Filas canónicas de la foto pública: notas, nota combinada, métricas y PER percentil."""
    filas: list[dict[str, Any]] = []
    for e in escaneadas:
        ticker = str(e.get("ticker") or "").strip()
        if not ticker:
            continue
        notas = {k: _nota_bd(e.get(f"jev_{k}")) for k in CLAVES_JEV}
        if any(v is None for v in notas.values()):
            continue
        f = fundamentales.get(ticker) or {}
        metricas = f.get("metricas")
        precio = f.get("price")
        capitalizacion = _dec(f.get("capitalizacion_usd"), "0.01")
        base = procesos_datos._metricas_catalogo(metricas, precio)
        derivadas = procesos_datos._derivadas(
            metricas, precio, float(capitalizacion) if capitalizacion else None)
        datos = {**base, **derivadas}
        nombre_crudo = (f.get("nombre") or "").strip()
        # Sin letras no hay nombre enseñable: la fila sale con el ticker una sola vez.
        nombre = nombre_crudo if any(c.isalpha() for c in nombre_crudo) else None
        sector = ((f.get("sector") or e.get("sector") or "").strip() or None)
        industria = ((f.get("industria") or "").strip() or None)
        if _fuera_del_screener(nombre_crudo or None, sector, industria, metricas):
            continue
        beneficio = _metrica_decimal(datos, "beneficio_neto", "0.01")
        margen = _metrica_decimal(datos, "margen_neto", "0.000001")
        if margen is not None and (margen > MARGEN_NETO_MAX
                                   or (margen > 0 and beneficio is not None and beneficio < 0)):
            margen = None
        crecimiento = _metrica_decimal(datos, "crecimiento_ventas", "0.000001")
        if crecimiento is not None and crecimiento > CRECIMIENTO_MAX:
            crecimiento = None
        fila = {
            "ticker": ticker,
            "nombre": nombre,
            "sector": sector,
            "industria": industria,
            "jev_fundamentals": notas["fundamentals"],
            "jev_fundamentals_conf": _conf_bd(e.get("jev_fundamentals_conf")),
            "jev_valuation": notas["valuation"],
            "jev_valuation_conf": _conf_bd(e.get("jev_valuation_conf")),
            "jev_financing": notas["financing"],
            "jev_financing_conf": _conf_bd(e.get("jev_financing_conf")),
            "jev_catalyst": notas["catalyst"],
            "jev_catalyst_conf": _conf_bd(e.get("jev_catalyst_conf")),
            "pesos": {k: float(Decimal(str(pesos[k]))) for k in CLAVES_JEV if k in pesos},
            "nota": calcular_nota(notas, pesos),
            "per": (float(f["per"])
                    if isinstance(f.get("per"), int | float)
                    and not isinstance(f.get("per"), bool)
                    and PER_MINIMO <= f["per"] <= PER_MAXIMO else None),
            "per_percentil": None,
            "capitalizacion_usd": capitalizacion,
            "rango_cap": None,
            "roe": _metrica_decimal(datos, "roe", "0.000001"),
            "deuda_pn_pct": _metrica_decimal(datos, "deuda_pn_pct", "0.0001"),
            "margen_neto": margen,
            "crecimiento_ventas": crecimiento,
            "caja_total": _metrica_decimal(datos, "caja_total", "0.01"),
            "deuda_total": _metrica_decimal(datos, "deuda_total", "0.01"),
            "beneficio_neto": beneficio,
        }
        filas.append(fila)
    _asignar_percentiles_y_rango(filas)
    return filas


def _asignar_percentiles_y_rango(filas: list[dict[str, Any]]) -> None:
    por_sector: dict[str, list[float]] = {}
    for fila in filas:
        if _per_valido(fila) and fila.get("sector"):
            por_sector.setdefault(str(fila["sector"]), []).append(float(fila["per"]))
    for fila in filas:
        sector = fila.get("sector")
        if not _per_valido(fila) or not sector:
            fila["per_percentil"] = None
            continue
        pares = por_sector[str(sector)]
        menores = sum(1 for v in pares if v < float(fila["per"]))
        fila["per_percentil"] = (Decimal(menores) * Decimal(100) / Decimal(len(pares))).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP)
    con_cap = sorted((f for f in filas if f.get("capitalizacion_usd") is not None
                      and f["capitalizacion_usd"] > 0),
                     key=lambda f: (-f["capitalizacion_usd"], f["ticker"]))
    for i, fila in enumerate(con_cap, 1):
        fila["rango_cap"] = i


# ---- Evaluadores de las reglas -------------------------------------------------------------------

@dataclass
class Contexto:
    filas: list[dict[str, Any]]
    pesos: dict[str, Any]
    prev_por_ticker: dict[str, dict[str, Any]] = field(default_factory=dict)
    prev_miembros: dict[str, set[str]] | None = None
    posiciones: dict[str, tuple[int, int]] = field(default_factory=dict)
    posiciones_resumen: dict[str, int] = field(default_factory=dict)
    componentes_sp500: set[str] | None = None
    componentes_fecha: date | None = None
    # Empresas de la foto entera: el mismo total que enseñan la portada y las fichas de estilos.
    total_foto: int | None = None


def _per_valido(fila: Mapping[str, Any]) -> bool:
    per = fila.get("per")
    return (isinstance(per, int | float) and not isinstance(per, bool)
            and PER_MINIMO <= per <= PER_MAXIMO)


def _orden_nota(fila: Mapping[str, Any]) -> tuple:
    cap = fila.get("capitalizacion_usd")
    return (-fila["nota"], cap is None, -(cap or Decimal(0)), fila["ticker"])


def _grupo_sector(pantalla: Pantalla, fila: Mapping[str, Any]) -> bool:
    sector = (fila.get("sector") or "").casefold()
    industria = (fila.get("industria") or "").casefold()
    if pantalla.clave == "semiconductores-baratas-sector":
        return industria == "semiconductors" or industria.startswith("semiconductor ")
    if pantalla.clave == "software-infravalorado-por-per":
        return industria.startswith("software")
    if pantalla.clave == "salud-infravalorada":
        return sector == "healthcare"
    if pantalla.clave == "industriales-infravaloradas":
        return sector == "industrials"
    if pantalla.clave == "energia-infravalorada":
        return sector == "energy"
    if pantalla.clave == "financieras-infravaloradas":
        return sector == "financial services"
    return False


def _mediana_grupo_sector(pantalla: Pantalla, filas: list[dict[str, Any]]) -> float | None:
    # La mediana exacta del grupo que usa la regla de sector, sin redondeos de maqueta.
    return _mediana([float(f["per"]) for f in filas
                     if _grupo_sector(pantalla, f) and _per_valido(f)])


def _evaluar_sector(pantalla: Pantalla, filas: list[dict[str, Any]]) -> list[dict[str, Any]]:
    grupo = [f for f in filas if _grupo_sector(pantalla, f)]
    mediana = _mediana_grupo_sector(pantalla, filas)
    if mediana is None:
        return []
    pasan = [f for f in grupo if _per_valido(f) and float(f["per"]) < mediana]
    return sorted(pasan, key=lambda f: (float(f["per"]), f["ticker"]))


def _evaluar_per_bajo(filas: list[dict[str, Any]]) -> list[dict[str, Any]]:
    pasan = [f for f in filas if _per_valido(f) and float(f["per"]) < PER_BAJO_TOPE]
    return sorted(pasan, key=lambda f: (float(f["per"]), f["ticker"]))


def _evaluar_roe(filas: list[dict[str, Any]]) -> list[dict[str, Any]]:
    pasan = []
    for f in filas:
        roe, deuda = f.get("roe"), f.get("deuda_pn_pct")
        if roe is None or deuda is None:
            continue
        if roe > ROE_MIN and deuda >= 0 and (deuda / Decimal(100)) < DEUDA_PN_MAX:
            pasan.append(f)
    return sorted(pasan, key=_orden_nota)


def _evaluar_pequenas(filas: list[dict[str, Any]]) -> list[dict[str, Any]]:
    pasan = []
    for f in filas:
        cap, beneficio = f.get("capitalizacion_usd"), f.get("beneficio_neto")
        if cap is None or beneficio is None:
            continue
        if CAP_PEQUENA_MIN <= cap <= CAP_PEQUENA_MAX and beneficio > 0:
            pasan.append(f)
    return sorted(pasan, key=_orden_nota)


def _evaluar_medianas(filas: list[dict[str, Any]]) -> list[dict[str, Any]]:
    med_val = _dec(median(f["jev_valuation"] for f in filas)) if filas else None
    med_fin = _dec(median(f["jev_financing"] for f in filas)) if filas else None
    if med_val is None or med_fin is None:
        return []
    pasan = []
    for f in filas:
        cap = f.get("capitalizacion_usd")
        if cap is None or not (CAP_MEDIANA_MIN < cap <= CAP_MEDIANA_MAX):
            continue
        if f["jev_valuation"] > med_val and f["jev_financing"] > med_fin:
            pasan.append(f)
    return sorted(pasan, key=_orden_nota)


def _evaluar_margen(filas: list[dict[str, Any]]) -> list[dict[str, Any]]:
    por_sector: dict[str, list[float]] = {}
    for f in filas:
        if _per_valido(f) and f.get("sector"):
            por_sector.setdefault(str(f["sector"]), []).append(float(f["per"]))
    med_sector = {s: median(v) for s, v in por_sector.items()}
    margenes = [float(f["margen_neto"]) for f in filas if f.get("margen_neto") is not None]
    med_margen = _mediana(margenes)
    if med_margen is None:
        return []
    pasan = []
    for f in filas:
        sector, margen = f.get("sector"), f.get("margen_neto")
        if not _per_valido(f) or not sector or sector not in med_sector or margen is None:
            continue
        if float(f["per"]) < med_sector[sector] and float(margen) > med_margen:
            pasan.append(f)
    return sorted(pasan, key=_orden_nota)


def _evaluar_crecimiento(filas: list[dict[str, Any]]) -> list[dict[str, Any]]:
    crecimientos = [float(f["crecimiento_ventas"]) for f in filas
                    if f.get("crecimiento_ventas") is not None]
    umbral = _percentil(crecimientos, 0.75)
    if umbral is None:
        return []
    pasan = [f for f in filas
             if f.get("crecimiento_ventas") is not None
             and float(f["crecimiento_ventas"]) >= umbral
             and f.get("beneficio_neto") is not None and f["beneficio_neto"] > 0]
    return sorted(pasan, key=lambda f: (-f["jev_fundamentals"], *_orden_nota(f)))


def _evaluar_caja(filas: list[dict[str, Any]]) -> list[dict[str, Any]]:
    pasan = [f for f in filas
             if f.get("caja_total") is not None and f.get("deuda_total") is not None
             and f["caja_total"] > f["deuda_total"]]
    return sorted(pasan, key=_orden_nota)


def _delta(fila: Mapping[str, Any], previo: Mapping[str, Any] | None) -> Decimal | None:
    if previo is None or previo.get("nota") is None:
        return None
    return (fila["nota"] - previo["nota"]).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _evaluar_subidas(filas: list[dict[str, Any]], ctx: Contexto) -> list[dict[str, Any]]:
    pasan = []
    for f in filas:
        previo = ctx.prev_por_ticker.get(f["ticker"])
        delta = _delta(f, previo)
        if delta is not None and delta > 0:
            pasan.append(f)
    return sorted(pasan, key=lambda f: (
        -(_delta(f, ctx.prev_por_ticker.get(f["ticker"])) or Decimal(0)), f["ticker"]))


def _evaluar_bajadas(filas: list[dict[str, Any]], ctx: Contexto) -> list[dict[str, Any]]:
    pasan = []
    for f in filas:
        previo = ctx.prev_por_ticker.get(f["ticker"])
        delta = _delta(f, previo)
        if delta is not None and delta < 0:
            pasan.append(f)
    return sorted(pasan, key=lambda f: (
        (_delta(f, ctx.prev_por_ticker.get(f["ticker"])) or Decimal(0)), f["ticker"]))


def _evaluar_componentes(filas: list[dict[str, Any]], ctx: Contexto,
                         descendente: bool) -> list[dict[str, Any]]:
    if not ctx.componentes_sp500:
        return []
    pasan = [f for f in filas if f["ticker"] in ctx.componentes_sp500]
    if descendente:
        return sorted(pasan, key=_orden_nota)
    return sorted(pasan, key=lambda f: (f["nota"], f["ticker"]))


def _evaluar_mas_usadas(filas: list[dict[str, Any]], ctx: Contexto) -> list[dict[str, Any]]:
    pasan = [f for f in filas if ctx.posiciones.get(f["ticker"], (0, 0))[0] > 0]
    return sorted(pasan, key=lambda f: (
        -ctx.posiciones[f["ticker"]][0], -ctx.posiciones[f["ticker"]][1], -f["nota"], f["ticker"]))


REGISTRO_POR_CLAVE: dict[str, Pantalla] = {p.clave: p for p in REGISTRO}


def _evaluador_sector(clave: str) -> Callable[..., list[dict[str, Any]]]:
    def evaluar(filas: list[dict[str, Any]], _ctx: Contexto) -> list[dict[str, Any]]:
        return _evaluar_sector(REGISTRO_POR_CLAVE[clave], filas)
    return evaluar


EVALUADORES: dict[str, Callable[..., list[dict[str, Any]]]] = {
    "acciones-per-bajo-eeuu": lambda filas, ctx: _evaluar_per_bajo(filas),
    "alta-rentabilidad-baja-deuda": lambda filas, ctx: _evaluar_roe(filas),
    "pequenas-rentables": lambda filas, ctx: _evaluar_pequenas(filas),
    "medianas-de-calidad": lambda filas, ctx: _evaluar_medianas(filas),
    "per-bajo-margen-alto": lambda filas, ctx: _evaluar_margen(filas),
    "crecimiento-rapido-rentable": lambda filas, ctx: _evaluar_crecimiento(filas),
    "mucho-caja-poca-deuda": lambda filas, ctx: _evaluar_caja(filas),
    "mayores-subidas-nota-mes": _evaluar_subidas,
    "mayores-bajadas-nota-mes": _evaluar_bajadas,
    "mas-usadas-estrategias-vennett": _evaluar_mas_usadas,
    "mejores-sp500": lambda filas, ctx: _evaluar_componentes(filas, ctx, descendente=True),
    "peores-sp500": lambda filas, ctx: _evaluar_componentes(filas, ctx, descendente=False),
}
for _clave_sector in (
    "semiconductores-baratas-sector", "software-infravalorado-por-per", "salud-infravalorada",
    "industriales-infravaloradas", "energia-infravalorada", "financieras-infravaloradas",
):
    EVALUADORES[_clave_sector] = _evaluador_sector(_clave_sector)


def _metricas_fila(fila: Mapping[str, Any], ctx: Contexto) -> dict[str, Any]:
    salida: dict[str, Any] = {}
    if fila.get("roe") is not None:
        salida["roe_pct"] = round(float(fila["roe"]) * 100, 2)
    if fila.get("deuda_pn_pct") is not None:
        salida["deuda_pn"] = round(float(fila["deuda_pn_pct"]) / 100, 4)
    if fila.get("margen_neto") is not None:
        salida["margen_neto_pct"] = round(float(fila["margen_neto"]) * 100, 2)
    if fila.get("crecimiento_ventas") is not None:
        salida["crecimiento_ventas_pct"] = round(float(fila["crecimiento_ventas"]) * 100, 2)
    for campo in ("caja_total", "deuda_total", "beneficio_neto", "capitalizacion_usd"):
        if fila.get(campo) is not None:
            salida[campo] = str(_dec(fila[campo], "0.01"))
    if fila.get("jev_valuation") is not None:
        salida["nota_valuacion"] = float(fila["jev_valuation"])
    if fila.get("jev_financing") is not None:
        salida["nota_financiacion"] = float(fila["jev_financing"])
    if fila.get("jev_fundamentals") is not None:
        salida["nota_fundamentales"] = float(fila["jev_fundamentals"])
    if fila.get("jev_catalyst") is not None:
        salida["nota_catalizador"] = float(fila["jev_catalyst"])
    veces = ctx.posiciones.get(str(fila["ticker"]))
    if veces is not None:
        salida["veces"], salida["estrategias"] = veces
    return salida


def _fila_publica(fila: Mapping[str, Any], ctx: Contexto, pantalla: Pantalla,
                  prev_members: set[str] | None) -> dict[str, Any]:
    ticker = str(fila["ticker"])
    previo = ctx.prev_por_ticker.get(ticker)
    delta = _delta(fila, previo)
    return {
        "ticker": ticker,
        "nombre": fila.get("nombre"),
        "sector": fila.get("sector"),
        "nota": float(fila["nota"]),
        "nota_previa": _float(previo.get("nota")) if previo else None,
        "delta": float(delta) if delta is not None else None,
        "nueva": None if prev_members is None else (ticker not in prev_members),
        "per": _float(fila.get("per")),
        "per_percentil": _float(fila.get("per_percentil")),
        "metricas": _metricas_fila(fila, ctx),
    }


def _fila_salida(fila: Mapping[str, Any], ctx: Contexto) -> dict[str, Any]:
    return {
        "ticker": str(fila["ticker"]),
        "nombre": fila.get("nombre"),
        "sector": fila.get("sector"),
        "nota": float(fila["nota"]),
        "nota_previa": None,
        "delta": None,
        "nueva": None,
        "per": _float(fila.get("per")),
        "per_percentil": _float(fila.get("per_percentil")),
        "metricas": _metricas_fila(fila, ctx),
    }


def _metricas_resumen(pantalla: Pantalla, filas: list[dict[str, Any]],
                      pasan: list[dict[str, Any]], ctx: Contexto,
                      entradas: int, salidas: int) -> dict[str, Any]:
    per_pasan = [float(f["per"]) for f in pasan if _per_valido(f)]
    per_foto = [float(f["per"]) for f in filas if _per_valido(f)]
    med_pasan = _mediana(per_pasan)
    med_foto = _mediana(per_foto)
    variacion = (round((med_pasan - med_foto) / med_foto * 100, 1)
                 if med_pasan is not None and med_foto not in (None, 0) else None)
    med_grupo = (_mediana_grupo_sector(pantalla, filas)
                 if pantalla.familia == "sector" else None)
    salida: dict[str, Any] = {
        "total_puntuadas": ctx.total_foto if ctx.total_foto is not None else len(filas),
        "total_pasan": len(pasan),
        "per_mediana": round(med_pasan, 2) if med_pasan is not None else None,
        "per_mercado_mediana": round(med_foto, 2) if med_foto is not None else None,
        "per_grupo_mediana": round(med_grupo, 2) if med_grupo is not None else None,
        "per_vs_mercado_pct": variacion,
        "total_entradas": entradas,
        "total_salidas": salidas,
        "con_anterior": ctx.prev_miembros is not None and pantalla.clave not in SIN_MOVIMIENTO,
    }
    if pantalla.clave in ("mejores-sp500", "peores-sp500"):
        salida.update({
            "componentes_sp500": len(ctx.componentes_sp500 or set()),
            "componentes_fecha": (
                ctx.componentes_fecha.isoformat() if ctx.componentes_fecha else None),
        })
    if pantalla.clave in ("mayores-subidas-nota-mes", "mayores-bajadas-nota-mes"):
        comunes: list[tuple[dict[str, Any], Decimal]] = []
        for f in filas:
            previo = ctx.prev_por_ticker.get(str(f["ticker"]))
            delta = _delta(f, previo)
            if delta is not None and previo is not None:
                comunes.append((f, delta))
        deltas = [d for _f, d in comunes]
        salida.update({
            "comparadas": len(comunes),
            "subieron": sum(1 for d in deltas if d > 0),
            "bajaron": sum(1 for d in deltas if d < 0),
            "cambio_mediano": _float(median(deltas)) if deltas else None,
        })
        if comunes:
            fila, delta = (max(comunes, key=lambda x: (x[1], x[0]["ticker"]))
                           if pantalla.clave == "mayores-subidas-nota-mes"
                           else min(comunes, key=lambda x: (x[1], x[0]["ticker"])))
            previo = ctx.prev_por_ticker[str(fila["ticker"])]
            salida["mayor_movimiento"] = {
                "ticker": fila["ticker"], "delta": float(delta),
                "previa": _float(previo.get("nota")), "actual": _float(fila["nota"]),
            }
    if pantalla.clave == "mas-usadas-estrategias-vennett" and ctx.posiciones_resumen:
        salida.update(ctx.posiciones_resumen)
    return salida


def evaluar_pantalla(pantalla: Pantalla, ctx: Contexto) -> dict[str, Any]:
    """Devuelve el snapshot serializable de una pantalla disponible."""
    if not pantalla.disponible:
        raise ErrorProceso(f"La pantalla «{pantalla.clave}» no está disponible.")
    evaluador = EVALUADORES.get(pantalla.clave)
    if evaluador is None:
        raise ErrorProceso(f"Falta el evaluador de la pantalla «{pantalla.clave}».")
    pasan = evaluador(ctx.filas, ctx)
    current_members = {str(f["ticker"]) for f in pasan}
    prev_members = (None if ctx.prev_miembros is None or pantalla.clave in SIN_MOVIMIENTO
                    else ctx.prev_miembros.get(pantalla.clave, set()))
    filas_top = [_fila_publica(f, ctx, pantalla, prev_members) for f in pasan[:TOPE_FILAS]]
    if prev_members is not None:
        entrantes = sorted(current_members - prev_members)
        salientes = sorted(prev_members - current_members)
        por_actual = {str(f["ticker"]): f for f in pasan}
        entradas = [_fila_publica(por_actual[t], ctx, pantalla, prev_members)
                    for t in entrantes[:TOPE_MOVIMIENTOS] if t in por_actual]
        salidas = [_fila_salida(ctx.prev_por_ticker[t], ctx)
                   for t in salientes[:TOPE_MOVIMIENTOS] if t in ctx.prev_por_ticker]
    else:
        entrantes, salientes, entradas, salidas = [], [], [], []
    resumen = _metricas_resumen(pantalla, ctx.filas, pasan, ctx, len(entrantes), len(salientes))
    return {
        "clave": pantalla.clave, "slug_es": pantalla.slug_es, "slug_en": pantalla.slug_en,
        "resumen": resumen, "miembros": [str(f["ticker"]) for f in pasan],
        "filas_top": filas_top, "entradas": entradas, "salidas": salidas,
    }


# ---- Lectura al vuelo del escaneo vigente --------------------------------------------------------
# Las vistas liga.v_pantallas_* permiten a anon calcular sin permisos sobre las tablas
# del escaneo.

def _cargar_escaneadas(db: Session, scan_run_id: int) -> list[dict[str, Any]]:
    filas = db.execute(text("""
        select distinct on (ticker) ticker, sector,
               jev_fundamentals, jev_fundamentals_conf,
               jev_valuation, jev_valuation_conf,
               jev_financing, jev_financing_conf,
               jev_catalyst, jev_catalyst_conf
        from liga.v_pantallas_escaneadas
        where scan_run_id = :s
          and jev_fundamentals is not null and jev_valuation is not null
          and jev_financing is not null and jev_catalyst is not null
        order by ticker, id desc
    """), {"s": scan_run_id}).mappings().all()
    return [dict(f) for f in filas]


def _expresion_metricas() -> str:
    claves = ", ".join(f"'{c}', metricas->'{c}'" for c in CLAVES_METRICAS)
    return f"jsonb_build_object({claves})"


def _cargar_cruda(db: Session, foto_id: int,
                  tickers: Sequence[str] | None = None) -> list[dict[str, Any]]:
    """Filas de la foto sin nombre resuelto ni capitalización: solo baja una vez por escaneo."""
    if tickers is not None and not tickers:
        return []
    filtro = "and ticker = any(:t)" if tickers is not None else ""
    params: dict[str, Any] = {"f": foto_id}
    if tickers is not None:
        params["t"] = list(tickers)
    filas = db.execute(text(f"""
        select distinct on (ticker) ticker, name, sector, industry, pe_trailing, price,
               {_expresion_metricas()} as metricas
        from liga.v_pantallas_fundamentales
        where foto_id = :f {filtro}
        order by ticker, id desc
    """), params).mappings().all()
    return [dict(f) for f in filas]


def _contar_foto(db: Session, foto_id: int) -> int:
    return int(db.execute(text("""
        select count(distinct ticker) from liga.v_pantallas_fundamentales where foto_id = :f
    """), {"f": foto_id}).scalar() or 0)


def _cargar_capitalizaciones(db: Session, foto_id: int,
                             tickers: Sequence[str]) -> dict[str, Any]:
    # `market_cap_usd` se recalcula a diario por divisa (fx), así que no entra en la caché.
    if not tickers:
        return {}
    filas = db.execute(text("""
        select distinct on (ticker) ticker, market_cap_usd
        from liga.v_pantallas_fundamentales
        where foto_id = :f and ticker = any(:t)
        order by ticker, id desc
    """), {"f": foto_id, "t": list(tickers)}).mappings().all()
    return {f["ticker"]: f["market_cap_usd"] for f in filas}


def _cargar_fundamentales(db: Session, foto_id: int,
                          tickers: Sequence[str] | None = None) -> dict[str, dict[str, Any]]:
    crudas = _cargar_cruda(db, foto_id, tickers)
    if not crudas:
        return {}
    capitales = _cargar_capitalizaciones(db, foto_id, [f["ticker"] for f in crudas])
    refs = nombres_referencia(db, [f["ticker"] for f in crudas])
    return {
        f["ticker"]: {
            "nombre": nombre_completo(f["ticker"], f["name"], refs),
            "sector": f["sector"], "industria": f["industry"],
            "per": f["pe_trailing"], "price": f["price"],
            "capitalizacion_usd": capitales.get(f["ticker"]), "metricas": f["metricas"],
        }
        for f in crudas
    }


def _cargar_posiciones(db: Session) -> tuple[dict[str, tuple[int, int]], dict[str, int]]:
    jornada = db.execute(text("""
        select id from liga.jornadas where estado = 'formada'
        order by dia_inicio desc, id desc limit 1
    """)).scalar()
    if jornada is None:
        return {}, {}
    filas = db.execute(text("""
        select ticker, veces, estrategias
        from liga.v_pantallas_posiciones
        where jornada_id = :j
    """), {"j": jornada}).mappings().all()
    totales = db.execute(text("""
        select filas, empresas, inscripciones
        from liga.v_pantallas_totales
        where jornada_id = :j
    """), {"j": jornada}).mappings().one_or_none()
    if totales is None:
        totales = {"filas": 0, "empresas": 0, "inscripciones": 0}
    return ({f["ticker"]: (int(f["veces"]), int(f["estrategias"])) for f in filas},
            {"posiciones_filas": int(totales["filas"]),
             "posiciones_empresas": int(totales["empresas"]),
             "posiciones_inscripciones": int(totales["inscripciones"])})


def escaneo_vigente(db: Session) -> Mapping[str, Any] | None:
    """Último escaneo de decisión sin error, o None si aún no hay ninguno."""
    return db.execute(text("""
        select id, scan_at, foto_id from liga.v_pantallas_escaneos
        order by scan_at desc, id desc limit 1
    """)).mappings().one_or_none()


def _escaneo_anterior(db: Session, scan_at: datetime,
                      scan_run_id: int) -> Mapping[str, Any] | None:
    return db.execute(text("""
        select id, scan_at, foto_id from liga.v_pantallas_escaneos
        where (scan_at < :t or (scan_at = :t and id < :s))
        order by scan_at desc, id desc limit 1
    """), {"t": scan_at, "s": scan_run_id}).mappings().one_or_none()


def _cargar_foto_cacheada(db: Session, scan_run_id: int,
                          foto_id: int) -> dict[str, Any] | None:
    # El escaneo no se reescribe (notas y foto cerradas al enlazar): la cruda baja una vez.
    # Sin filas enlazadas aún no se cachea nada, para no congelar un escaneo a medias.
    clave = (scan_run_id, foto_id)
    with _CACHE_LOCK:
        hit = _CACHE_FOTOS.get(clave)
        if hit is not None:
            _CACHE_FOTOS.move_to_end(clave)
            return hit
        escaneadas = _cargar_escaneadas(db, scan_run_id)
        if not escaneadas:
            return None
        tickers = [str(f["ticker"]) for f in escaneadas]
        refs = nombres_referencia(db, tickers)
        crudas = [{**f, "nombre": nombre_completo(f["ticker"], f["name"], refs)}
                  for f in _cargar_cruda(db, foto_id, tickers)]
        entrada = {"escaneadas": escaneadas, "crudas": crudas,
                   "total_foto": _contar_foto(db, foto_id)}
        _CACHE_FOTOS[clave] = entrada
        while len(_CACHE_FOTOS) > _CACHE_FOTOS_MAX:
            _CACHE_FOTOS.popitem(last=False)
        return entrada


def _filas_de_escaneo(db: Session, scan_run_id: int, foto_id: int | None) -> list[dict[str, Any]]:
    if foto_id is None:
        return []
    entrada = _cargar_foto_cacheada(db, scan_run_id, int(foto_id))
    if entrada is None:
        return []
    capitales = _cargar_capitalizaciones(db, int(foto_id),
                                         [f["ticker"] for f in entrada["crudas"]])
    fundamentales = {
        f["ticker"]: {
            "nombre": f["nombre"], "sector": f["sector"], "industria": f["industry"],
            "per": f["pe_trailing"], "price": f["price"],
            "capitalizacion_usd": capitales.get(f["ticker"]), "metricas": f["metricas"],
        }
        for f in entrada["crudas"]
    }
    return construir_foto(entrada["escaneadas"], fundamentales, dict(settings.jev_pesos))


def _cargar_previo(db: Session, previo: Mapping[str, Any],
                   posiciones: dict[str, tuple[int, int]],
                   posiciones_resumen: dict[str, int],
                   componentes: set[str] | None, componentes_fecha: date | None) -> tuple[
        dict[str, dict[str, Any]], dict[str, set[str]] | None]:
    """Foto y miembros del escaneo de decisión anterior, calculados con las mismas reglas."""
    filas_prev = _filas_de_escaneo(db, int(previo["id"]), previo["foto_id"])
    if not filas_prev:
        return {}, None
    por_ticker = {str(f["ticker"]): f for f in filas_prev}
    # Sin escaneo previo al anterior: subidas y bajadas ya no comparan pertenencia.
    ctx_prev = Contexto(
        filas=filas_prev, pesos=dict(settings.jev_pesos),
        prev_por_ticker={}, prev_miembros=None,
        posiciones=posiciones, posiciones_resumen=posiciones_resumen,
        componentes_sp500=componentes or None, componentes_fecha=componentes_fecha)
    miembros: dict[str, set[str]] = {}
    for pantalla in REGISTRO:
        if not pantalla.disponible or pantalla.clave in SIN_MOVIMIENTO:
            continue
        miembros[pantalla.clave] = {
            str(t) for t in evaluar_pantalla(pantalla, ctx_prev)["miembros"]}
    return por_ticker, miembros


_CACHE: dict[tuple[int, int], tuple[float, dict[str, Any]]] = {}
_CACHE_FOTOS: OrderedDict[tuple[int, int], dict[str, Any]] = OrderedDict()
_CACHE_FOTOS_MAX = 4
_CACHE_LOCK = threading.RLock()
_CACHE_TTL = 3600.0
_CACHE_MARGEN = 900.0  # el trabajo pasa cada 5 min: renueva con holgura
_CACHE_ESPERA = 10.0  # nadie espera el vuelo sin tope sosteniendo su conexión de la BD


def _copia_resultado(guardado: dict[str, Any]) -> dict[str, Any]:
    return {**guardado, "por_clave": dict(guardado["por_clave"])}


def _copia_anterior(clave_cache: tuple[int, int]) -> dict[str, Any] | None:
    """La copia caducada de esta clave o, si no hay, la más reciente de cualquier clave."""
    try:
        entradas = list(_CACHE.items())
    except RuntimeError:  # el hilo que calcula la está escribiendo ahora mismo
        return None
    entrada = dict(entradas).get(clave_cache)
    if entrada is None and entradas:
        entrada = max((e for _, e in entradas), key=lambda e: e[0])
    return None if entrada is None else _copia_resultado(entrada[1])


def calcular_pantallas(db: Session, margen: float = 0.0) -> dict[str, Any]:
    """Evalúa las pantallas disponibles sobre el escaneo vigente, con caché en memoria.
    `margen` renueva la copia esos segundos antes de que caduque."""
    vigente = escaneo_vigente(db)
    if vigente is None:
        return {"scan_run_id": None, "scan_at": None, "por_clave": {}}
    scan_run_id = int(vigente["id"])
    scan_at: datetime = vigente["scan_at"]
    if vigente["foto_id"] is None:
        return {"scan_run_id": scan_run_id, "scan_at": scan_at, "por_clave": {}}
    previo = _escaneo_anterior(db, scan_at, scan_run_id)
    clave_cache = (scan_run_id, int(previo["id"]) if previo is not None else 0)
    guardada = _CACHE.get(clave_cache)
    if guardada is not None and time.monotonic() - guardada[0] < _CACHE_TTL - margen:
        return _copia_resultado(guardada[1])
    # Con copia del mismo escaneo nadie espera a quien ya la está renovando.
    espera = 0.0 if guardada is not None else _CACHE_ESPERA
    # Un solo vuelo con espera acotada: sin el candado, cada petición simultánea recomputaba
    # el escaneo entero; esperándolo sin tope, una consulta colgada agotaría el pool (20).
    if not _CACHE_LOCK.acquire(timeout=espera):
        anterior = _copia_anterior(clave_cache)
        if anterior is not None:
            return anterior
        raise ProcesoOcupado(
            "Las pantallas se están calculando ahora mismo; vuelve en un momento.")
    try:
        entrada = _CACHE.get(clave_cache)
        if entrada is not None and time.monotonic() - entrada[0] < _CACHE_TTL - margen:
            return _copia_resultado(entrada[1])
        filas = _filas_de_escaneo(db, scan_run_id, vigente["foto_id"])
        if not filas:
            return {"scan_run_id": scan_run_id, "scan_at": scan_at, "por_clave": {}}
        posiciones, posiciones_resumen = _cargar_posiciones(db)
        componentes, componentes_fecha = tickers_componentes_sp500(db)
        if previo is None:
            prev_por_ticker, prev_miembros = {}, None
        else:
            prev_por_ticker, prev_miembros = _cargar_previo(
                db, previo, posiciones, posiciones_resumen, componentes, componentes_fecha)
        foto = _cargar_foto_cacheada(db, scan_run_id, int(vigente["foto_id"]))
        ctx = Contexto(
            total_foto=foto["total_foto"] if foto is not None else None,
            filas=filas, pesos=dict(settings.jev_pesos), prev_por_ticker=prev_por_ticker,
            prev_miembros=prev_miembros, posiciones=posiciones,
            posiciones_resumen=posiciones_resumen, componentes_sp500=componentes or None,
            componentes_fecha=componentes_fecha)
        por_clave: dict[str, dict[str, Any]] = {}
        for pantalla in REGISTRO:
            if not pantalla.disponible:
                continue
            por_clave[pantalla.clave] = evaluar_pantalla(pantalla, ctx)
        resultado = {"scan_run_id": scan_run_id, "scan_at": scan_at, "por_clave": por_clave}
        _CACHE[clave_cache] = (time.monotonic(), resultado)
        while len(_CACHE) > _CACHE_FOTOS_MAX:
            _CACHE.pop(next(iter(_CACHE)))
        return resultado
    finally:
        _CACHE_LOCK.release()


def mantener_caliente() -> None:
    """Renueva la copia antes de que caduque: la llaman el arranque y el trabajo periódico, para
    que ninguna visita pague el cálculo del escaneo entero."""
    from app.liga.db import sesion_como

    try:
        with sesion_como(None) as db:
            calcular_pantallas(db, margen=_CACHE_MARGEN)
    except Exception:  # noqa: BLE001
        logger.exception("No se pudieron calentar las pantallas")


def detalle_pantalla(db: Session, clave: str) -> dict[str, Any] | None:
    """Snapshot calculado de una pantalla, o None si no hay datos del escaneo vigente."""
    return calcular_pantallas(db)["por_clave"].get(clave)
