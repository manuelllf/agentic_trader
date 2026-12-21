"""Catálogo de la calculadora de activos: las 100 mayores empresas por capitalización de la última
foto completa de fundamentales, el S&P 500 (SPY) y EUR/USD.

Sin importar `yfinance` ni nada que lo arrastre: lo usa el endpoint público, que nunca sale a Yahoo.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from typing import Literal

from sqlalchemy import text
from sqlalchemy.orm import Session

from app import precios
from app.liga import gestion
from app.liga.nombres_empresas import corto, nombre_completo, nombres_referencia
from app.liga.procesos.comun import ErrorProceso
from app.liga.procesos.foto import (
    _foto,  # noqa: PLC2701  (reuso deliberado: la misma «última foto»)
)

REFERENCIA = precios.REFERENCIA
DIVISA = "EURUSD=X"
N_EMPRESAS = 100
# Interruptor del admin: apaga la recarga diaria del catálogo y el endpoint público.
AJUSTE = gestion.CLAVE_ACTIVOS

Tipo = Literal["empresa", "referencia", "divisa"]


@dataclass(frozen=True)
class Entrada:
    ticker: str
    nombre: str
    tipo: Tipo
    capitalizacion_usd: float | None = None

    @property
    def invertible(self) -> bool:
        """Se puede elegir como activo comprado; la divisa solo sirve para convertir."""
        return self.tipo != "divisa"


ENTRADA_REFERENCIA = Entrada(REFERENCIA, "SPDR S&P 500 ETF Trust", "referencia")
ENTRADA_DIVISA = Entrada(DIVISA, "EUR/USD", "divisa")

# Descarta datos rotos de Yahoo (p. ej. tras splits inversos): si la capitalización difiere
# más de 10x de precio * acciones o tiene menos del 0,001 % de rotación diaria, no entra.
_FACTOR_CAP_IMPLICITA = 10.0
_ROTACION_DIARIA_MIN = 1e-5
_MARGEN_CONSULTA = 25

# Una fila por ticker (la última si se capturó dos veces) y solo cotizadas en dólares: el
# endpoint trata todos los cierres como dólares.
_EMPRESAS = """
    select s.ticker, s.name, s.market_cap_usd, s.price, s.metricas
    from fundamentals_snapshot s
    join (select ticker, max(id) as ultimo from fundamentals_snapshot
          where foto_id = :f group by ticker) u on u.ultimo = s.id
    where s.market_cap_usd is not null and s.currency = 'USD'
    order by s.market_cap_usd desc, s.ticker
    limit :n
"""


def _numero(valor: object) -> float | None:
    if isinstance(valor, (int, float)) and not isinstance(valor, bool) and math.isfinite(valor):
        return float(valor)
    return None


def _cap_coherente(cap: float, precio: float | None, metricas: dict | str | None) -> bool:
    if not math.isfinite(cap) or cap <= 0:
        return False
    if precio is None or not math.isfinite(precio) or precio <= 0 or metricas is None:
        return True
    datos = json.loads(metricas) if isinstance(metricas, str) else metricas
    if not isinstance(datos, dict):
        return True
    acciones = _numero(datos.get("sharesOutstanding"))
    if acciones is not None and acciones > 0:
        implicita = precio * acciones
        if cap > implicita * _FACTOR_CAP_IMPLICITA or cap < implicita / _FACTOR_CAP_IMPLICITA:
            return False
    volumen = _numero(datos.get("averageVolume"))
    if volumen is not None and (volumen * precio) / cap < _ROTACION_DIARIA_MIN:
        return False
    return True


def empresas(db: Session, cuantas: int = N_EMPRESAS) -> list[Entrada]:
    """Las `cuantas` mayores de la última foto completa; vacío si aún no hay ninguna foto."""
    try:
        foto = _foto(db, None)
    except ErrorProceso:
        return []
    filas = db.execute(text(_EMPRESAS), {"f": foto.id, "n": cuantas + _MARGEN_CONSULTA}).all()
    refs = nombres_referencia(db, [f.ticker for f in filas])
    salida = [
        Entrada(f.ticker, corto(f.ticker, nombre_completo(f.ticker, f.name, refs)),
                "empresa", float(f.market_cap_usd))
        for f in filas
        if _cap_coherente(float(f.market_cap_usd), f.price, f.metricas)
    ]
    return salida[:cuantas]


def catalogo(db: Session) -> list[Entrada]:
    """Las empresas, de mayor a menor capitalización, y detrás SPY y EUR/USD."""
    return [*empresas(db), ENTRADA_REFERENCIA, ENTRADA_DIVISA]


def tickers(db: Session) -> list[str]:
    return [e.ticker for e in catalogo(db)]
