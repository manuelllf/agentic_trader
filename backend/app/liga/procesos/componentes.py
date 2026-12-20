"""Componentes del S&P 500 desde el fichero diario de SPY (State Street), mapeados al universo.

Corre en el cierre del escaneo, en sesión propia y antes del generador de pantallas: si la descarga
falla, se conserva la última fecha guardada. Manual: `python -m app.liga.procesos.componentes`.
"""

from __future__ import annotations

import logging
import re
import urllib.request
from datetime import date, datetime
from io import BytesIO
from typing import Any

from openpyxl import load_workbook
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.liga.procesos.comun import ErrorProceso, Fabrica, auditar, fabrica_sistema, sesion

logger = logging.getLogger(__name__)

URL_SPY_HOLDINGS = (
    "https://www.ssga.com/us/en/intermediary/etfs/library-content/products/"
    "fund-data/etfs/us/holdings-daily-us-en-spy.xlsx"
)
FUENTE = "SPY"
# Segundas clases que el universo NASDAQ solo guarda por su clase principal.
CLASES_SEGUNDAS = {"GOOG": "GOOGL", "FOX": "FOXA", "NWS": "NWSA"}
_PATRON_TICKER = re.compile(r"^[A-Z]{1,6}([.\-][A-Z])?$")
MIN_FILAS_ESPERADAS = 400


def mapear_ticker(ticker_fuente: str) -> str:
    """De la fuente (BF.B) al universo (BF-B); las clases dobles van a su principal."""
    ticker = ticker_fuente.strip().upper().replace(".", "-")
    return CLASES_SEGUNDAS.get(ticker, ticker)


def parsear_holdings(contenido: bytes) -> tuple[date, list[dict[str, Any]]]:
    """Extrae (fecha de corte, filas de acciones) del xlsx diario de SPY."""
    libro = load_workbook(BytesIO(contenido), read_only=True, data_only=True)
    filas = list(libro.active.iter_rows(values_only=True))
    cabecera = next(
        (i for i, f in enumerate(filas) if f and f[0] == "Name" and f[1] == "Ticker"), None)
    if cabecera is None:
        raise ErrorProceso("El fichero de SPY no trae la cabecera de participaciones esperada.")
    fecha = None
    for fila in filas[:cabecera]:
        if fila and fila[0] == "Holdings:" and fila[1]:
            texto = str(fila[1]).replace("As of", "").strip()
            fecha = datetime.strptime(texto, "%d-%b-%Y").date()
    if fecha is None:
        raise ErrorProceso("El fichero de SPY no trae fecha de corte.")
    resultado: list[dict[str, Any]] = []
    for fila in filas[cabecera + 1:]:
        if not fila or not fila[1]:
            continue
        ticker = str(fila[1]).strip().upper()
        try:
            peso = float(fila[4])
        except (TypeError, ValueError):
            continue
        if not _PATRON_TICKER.match(ticker) or peso <= 0:
            continue
        resultado.append({
            "ticker_fuente": ticker,
            "nombre": str(fila[0]).strip() if fila[0] else None,
            "cusip": str(fila[2]).strip() if fila[2] else None,
        })
    return fecha, resultado


def _descargar() -> bytes:
    peticion = urllib.request.Request(URL_SPY_HOLDINGS, headers={"User-Agent": "Vennett/1.0"})
    with urllib.request.urlopen(peticion, timeout=60) as respuesta:
        return respuesta.read()


def _tickers_universo(db: Session) -> set[str]:
    filas = db.execute(text("""
        select distinct ticker from nasdaq_snapshot_ticker
        where snapshot_at = (select max(snapshot_at) from nasdaq_snapshot_ticker)
    """)).scalars().all()
    return {str(t) for t in filas}


def refrescar_componentes_sp500(db: Session, contenido: bytes | None = None,
                              actor: str | None = None) -> dict[str, Any]:
    """Descarga o parsea el contenido dado, mapea al universo y guarda la fecha de corte."""
    fecha, filas = parsear_holdings(contenido if contenido is not None else _descargar())
    universo = _tickers_universo(db)
    mapeadas = [
        {**fila, "ticker_universo": mapear_ticker(fila["ticker_fuente"])}
        for fila in filas
        if mapear_ticker(fila["ticker_fuente"]) in universo
    ]
    sin_mapeo = len(filas) - len(mapeadas)
    if len(mapeadas) < MIN_FILAS_ESPERADAS:
        raise ErrorProceso(
            f"Los componentes de SPY solo mapean {len(mapeadas)} tickers; no se guarda.")
    db.execute(text("delete from liga.componentes_sp500 where fuente = :f and fecha_corte = :c"),
               {"f": FUENTE, "c": fecha})
    for fila in mapeadas:
        db.execute(text("""
            insert into liga.componentes_sp500 (
                fuente, fecha_corte, ticker_fuente, ticker_universo, nombre, cusip
            ) values (:fuente, :fecha_corte, :ticker_fuente, :ticker_universo, :nombre, :cusip)
        """), {"fuente": FUENTE, "fecha_corte": fecha, **fila})
    auditar(db, "proceso.componentes_sp500", f"spy:{fecha.isoformat()}",
            {"filas": len(mapeadas), "sin_mapeo": sin_mapeo}, actor)
    db.commit()
    logger.info("Componentes SP500 guardados: fecha=%s filas=%d sin_mapeo=%d",
                fecha, len(mapeadas), sin_mapeo)
    return {"fuente": FUENTE, "fecha_corte": fecha.isoformat(),
            "filas": len(mapeadas), "sin_mapeo": sin_mapeo}


def tickers_componentes_sp500(db: Session) -> tuple[set[str], date | None]:
    """Tickers del universo de la última fecha de corte guardada, con esa fecha."""
    fecha = db.execute(text(
        "select max(fecha_corte) from liga.componentes_sp500 where fuente = :f"),
        {"f": FUENTE}).scalar()
    if fecha is None:
        return set(), None
    filas = db.execute(text(
        "select ticker_universo from liga.componentes_sp500 "
        "where fuente = :f and fecha_corte = :c"),
        {"f": FUENTE, "c": fecha}).scalars().all()
    return {str(t) for t in filas}, fecha


def refrescar_en_sesion_propia(fabrica: Fabrica = fabrica_sistema,
                               actor: str | None = None) -> dict[str, Any]:
    """Entrada para el cierre del escaneo y para la carga manual, en sesión de sistema propia."""
    with sesion(fabrica) as db:
        return refrescar_componentes_sp500(db, actor=actor)


if __name__ == "__main__":
    print(refrescar_en_sesion_propia())
