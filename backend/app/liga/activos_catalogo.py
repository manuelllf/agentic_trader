"""Catálogo de la calculadora de activos: las 100 mayores empresas por capitalización de la última
foto completa de fundamentales, el S&P 500 (SPY) y EUR/USD.

Sin importar `yfinance` ni nada que lo arrastre: lo usa el endpoint público, que nunca sale a Yahoo.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from sqlalchemy import text
from sqlalchemy.orm import Session

from app import precios
from app.liga import gestion
from app.liga.nombres_empresas import corto
from app.liga.procesos.comun import ErrorProceso
from app.liga.procesos.foto import _foto  # noqa: PLC2701 — reuso deliberado: la misma «última foto»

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

# Una fila por ticker (la última si se capturó dos veces) y solo cotizadas en dólares: el
# endpoint trata todos los cierres como dólares.
_EMPRESAS = """
    select s.ticker, s.name, s.market_cap_usd
    from fundamentals_snapshot s
    join (select ticker, max(id) as ultimo from fundamentals_snapshot
          where foto_id = :f group by ticker) u on u.ultimo = s.id
    where s.market_cap_usd is not null and s.currency = 'USD'
    order by s.market_cap_usd desc, s.ticker
    limit :n
"""


def empresas(db: Session, cuantas: int = N_EMPRESAS) -> list[Entrada]:
    """Las `cuantas` mayores de la última foto completa; vacío si aún no hay ninguna foto."""
    try:
        foto = _foto(db, None)
    except ErrorProceso:
        return []
    filas = db.execute(text(_EMPRESAS), {"f": foto.id, "n": cuantas}).all()
    return [Entrada(f.ticker, corto(f.ticker, f.name), "empresa", float(f.market_cap_usd))
            for f in filas]


def catalogo(db: Session) -> list[Entrada]:
    """Las empresas, de mayor a menor capitalización, y detrás SPY y EUR/USD."""
    return [*empresas(db), ENTRADA_REFERENCIA, ENTRADA_DIVISA]


def tickers(db: Session) -> list[str]:
    return [e.ticker for e in catalogo(db)]
