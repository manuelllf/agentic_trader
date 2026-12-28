"""Precios de cierre canónicos (`public.precio_cierre`, B8) y las cuentas que salen de ellos.

Una fila por ticker y día de bolsa con el cierre tal como se negoció, el dividendo con fecha ex
ese día y el factor de split que entra en vigor ese día. Nada ajustado: una serie ajustada hacia
atrás cambia con cada dividendo nuevo, y guardarla es guardar algo que caduca. La rentabilidad
total (con dividendos) se calcula al leer.

Solo se guardan los tickers de alguna cartera (libros de Alpha, posiciones de Omega, liga), los
que alguien abre en su ficha de empresa y el SPY, nunca el universo entero.
"""

from __future__ import annotations

import logging
from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

FUENTE = "yfinance"
REFERENCIA = "SPY"
_TZ_BOLSA = ZoneInfo("America/New_York")


@dataclass(frozen=True)
class Cierre:
    dia: date
    cierre: float
    dividendo: float = 0.0
    split: float = 1.0


def fecha_mercado(ts: datetime) -> date:
    """Día de bolsa (Nueva York) de un instante de la BD (UTC, a veces sin zona en SQLite)."""
    if ts.tzinfo is None:
        ts = ts.replace(tzinfo=UTC)
    return ts.astimezone(_TZ_BOLSA).date()


def deshacer_ajuste(filas: list[tuple[date, float, float, float]]) -> list[Cierre]:
    """(día, cierre, dividendo, split) de Yahoo → cierres tal como se negociaron.

    Yahoo divide el cierre y el dividendo de cada día por los splits posteriores. Se deshace con
    los splits del propio rango, que llega siempre hasta hoy; el split se apunta el día en que
    entra en vigor (0 en Yahoo = no hubo)."""
    factor = 1.0
    out: list[Cierre] = []
    for dia, cierre, dividendo, split in sorted(filas, reverse=True):
        out.append(Cierre(dia, cierre * factor, (dividendo or 0.0) * factor, split or 1.0))
        if split and split != 1.0:
            factor *= split
    return sorted(out, key=lambda c: c.dia)


def descargar(tickers: list[str], desde: date,
              hilos: int | None = None) -> dict[str, list[Cierre]]:
    """Cierres, dividendos y splits de Yahoo desde `desde` hasta hoy, en bruto."""
    import math

    import yfinance as yf

    tickers = list(dict.fromkeys(t for t in tickers if t))
    if not tickers:
        return {}
    try:
        df = yf.download(tickers, start=desde, interval="1d", auto_adjust=False, actions=True,
                         group_by="ticker", threads=True if hilos is None else hilos,
                         progress=False, timeout=10)
    except Exception:
        logger.exception("Yahoo no devolvió cierres para %d tickers", len(tickers))
        return {}
    multi = getattr(df.columns, "nlevels", 1) > 1
    out: dict[str, list[Cierre]] = {}
    for t in tickers:
        try:
            sub = df[t] if multi else df
        except KeyError:
            continue
        filas = []
        for idx, r in sub.iterrows():
            cierre = float(r.get("Close", float("nan")))
            if math.isnan(cierre) or cierre <= 0:
                continue
            div = float(r.get("Dividends", 0) or 0)
            split = float(r.get("Stock Splits", 0) or 0)
            filas.append((idx.date(), cierre, 0.0 if math.isnan(div) else div,
                          0.0 if math.isnan(split) else split))
        if filas:
            out[t] = deshacer_ajuste(filas)
    return out


def descargar_mensual(tickers: list[str]) -> dict[str, list[Cierre]]:
    """Barras mensuales de Yahoo, ajustadas por splits y sin ajustar por dividendos.

    El Close mensual ya viene en las unidades de hoy (como el diario antes de deshacer el
    ajuste): aqui no se deshace nada, porque es solo para mostrar."""
    import math

    import yfinance as yf

    tickers = list(dict.fromkeys(t for t in tickers if t))
    if not tickers:
        return {}
    try:
        df = yf.download(tickers, period="max", interval="1mo", auto_adjust=False,
                         actions=True, group_by="ticker", threads=True, progress=False,
                         timeout=10)
    except Exception:
        logger.exception("Yahoo no devolvió mensuales para %d tickers", len(tickers))
        return {}
    multi = getattr(df.columns, "nlevels", 1) > 1
    out: dict[str, list[Cierre]] = {}
    for t in tickers:
        try:
            sub = df[t] if multi else df
        except KeyError:
            continue
        filas = []
        for idx, r in sub.iterrows():
            cierre = float(r.get("Close", float("nan")))
            if math.isnan(cierre) or cierre <= 0:
                continue
            split = float(r.get("Stock Splits", 0) or 0)
            filas.append(Cierre(idx.date(), cierre, 0.0, 0.0 if math.isnan(split) else split))
        if filas:
            out[t] = sorted(filas, key=lambda c: c.dia)
    return out


def descargar_intradia(tickers: list[str], sesion: date) -> dict[str, dict[str, float]]:
    """Barras de 5 minutos de horario regular de una sesion: ticker -> hora NY -> cierre."""
    import math

    import yfinance as yf

    tickers = list(dict.fromkeys(t for t in tickers if t))
    if not tickers:
        return {}
    try:
        df = yf.download(tickers, start=sesion, end=sesion + timedelta(days=1),
                         interval="5m", auto_adjust=False, group_by="ticker",
                         threads=True, progress=False, timeout=10)
    except Exception:
        logger.exception("Yahoo no devolvio barras intradia para %d tickers", len(tickers))
        return {}
    if df is None or df.empty:
        return {}
    multi = getattr(df.columns, "nlevels", 1) > 1
    out: dict[str, dict[str, float]] = {}
    for t in tickers:
        try:
            sub = df[t] if multi else df
        except KeyError:
            continue
        barras: dict[str, float] = {}
        for idx, r in sub.iterrows():
            try:
                local = idx.astimezone(_TZ_BOLSA) if idx.tzinfo else idx.replace(tzinfo=_TZ_BOLSA)
            except Exception:
                continue
            minutos = local.hour * 60 + local.minute
            if local.date() != sesion or not 570 <= minutos <= 960:
                continue
            precio = float(r.get("Close", float("nan")))
            if math.isnan(precio) or precio <= 0:
                continue
            barras[local.strftime("%H:%M")] = precio
        if barras:
            out[t] = barras
    return out


def guardar(db: Session, ticker: str, cierres: list[Cierre], fuente: str = FUENTE) -> int:
    """Upsert por (ticker, día): el día en curso se reescribe con el cierre definitivo."""
    from app.models import PrecioCierre

    if not cierres:
        return 0
    filas = [{"ticker": ticker, "dia": c.dia, "cierre": round(c.cierre, 4),
              "dividendo": round(c.dividendo, 6), "split": round(c.split, 6), "fuente": fuente}
             for c in cierres]
    if db.get_bind().dialect.name == "postgresql":
        from sqlalchemy.dialects.postgresql import insert
    else:
        from sqlalchemy.dialects.sqlite import insert
    stmt = insert(PrecioCierre).values(filas)
    stmt = stmt.on_conflict_do_update(
        index_elements=["ticker", "dia"],
        set_={k: stmt.excluded[k] for k in ("cierre", "dividendo", "split", "fuente")})
    db.execute(stmt)
    db.commit()
    return len(filas)


def guardar_lote(db: Session, filas: list[tuple[str, Cierre]]) -> int:
    """Inserta muchas filas nuevas por COPY a una temporal, sin pisar dias ya guardados.

    No confirma: la transaccion es de quien llama (una por tanda). Devuelve las insertadas."""
    if not filas:
        return 0
    es_pg = db.get_bind().dialect.name == "postgresql"
    db.execute(text(
        "create temp table if not exists tmp_precios_carga ("
        "ticker varchar(16) not null, dia date not null, cierre numeric(14,4) not null, "
        "dividendo numeric(12,6) not null, split numeric(10,6) not null, "
        "fuente varchar(16) not null)"))
    db.execute(text("truncate tmp_precios_carga" if es_pg else "delete from tmp_precios_carga"))
    if es_pg:
        conn = db.connection().connection
        cur = conn.cursor()
        with cur.copy("COPY tmp_precios_carga (ticker, dia, cierre, dividendo, split, fuente) "
                      "FROM STDIN") as copia:
            for ticker, c in filas:
                copia.write_row([ticker, c.dia.isoformat(), round(c.cierre, 4),
                                 round(c.dividendo, 6), round(c.split, 6), FUENTE])
    else:
        db.execute(text(
            "insert into tmp_precios_carga (ticker, dia, cierre, dividendo, split, fuente) "
            "values (:t, :d, :c, :v, :s, :f)"),
            [{"t": ticker, "d": c.dia, "c": round(c.cierre, 4), "v": round(c.dividendo, 6),
              "s": round(c.split, 6), "f": FUENTE} for ticker, c in filas])
    verbo = "insert" if es_pg else "insert or ignore"
    cur = db.execute(text(
        f"{verbo} into precio_cierre (ticker, dia, cierre, dividendo, split, fuente) "
        "select ticker, dia, cierre, dividendo, split, fuente from tmp_precios_carga "
        + ("on conflict (ticker, dia) do nothing" if es_pg else "")))
    db.execute(text("truncate tmp_precios_carga" if es_pg else "delete from tmp_precios_carga"))
    return cur.rowcount or 0


def corregir_splits_lote(db: Session, arreglos: list[tuple[str, date, float]]) -> None:
    """Pone splits en dias ya guardados, sin confirmar (la transaccion es del llamante)."""
    if arreglos:
        db.execute(text("update precio_cierre set split = :s where ticker = :t and dia = :d"),
                   [{"s": s, "t": t, "d": d} for t, d, s in arreglos])


def corregir_splits(db: Session, ticker: str, splits: list[tuple[date, float]]) -> None:
    """Pone el split que faltaba en días ya guardados, sin tocar su cierre ni su dividendo."""
    if not splits:
        return
    db.execute(text("update precio_cierre set split = :s where ticker = :t and dia = :d"),
               [{"s": split, "t": ticker, "d": dia} for dia, split in splits])
    db.commit()


def al_dia(db: Session, inicio: dict[str, date]) -> int:
    """Trae de cada ticker lo que falte: desde su último día guardado (que se reescribe, por si
    era un cierre a medias) o, si es nuevo, desde su `inicio` (su primer día en cartera)."""
    from app.models import PrecioCierre

    if not inicio:
        return 0
    ultimos = dict(db.execute(
        select(PrecioCierre.ticker, func.max(PrecioCierre.dia))
        .where(PrecioCierre.ticker.in_(sorted(inicio))).group_by(PrecioCierre.ticker)).all())
    por_desde: dict[date, list[str]] = defaultdict(list)
    for t, desde in inicio.items():
        por_desde[ultimos.get(t) or desde].append(t)
    n = 0
    for desde, grupo in sorted(por_desde.items()):
        for t, cierres in descargar(grupo, desde).items():
            n += guardar(db, t, cierres)
    return n


def series(db: Session, tickers: list[str], desde: date | None = None,
           hasta: date | None = None) -> dict[str, list[Cierre]]:
    """Lo guardado de cada ticker, ordenado por día."""
    from app.models import PrecioCierre

    q = select(PrecioCierre).where(PrecioCierre.ticker.in_(sorted(set(tickers))))
    if desde is not None:
        q = q.where(PrecioCierre.dia >= desde)
    if hasta is not None:
        q = q.where(PrecioCierre.dia <= hasta)
    out: dict[str, list[Cierre]] = defaultdict(list)
    for p in db.scalars(q.order_by(PrecioCierre.ticker, PrecioCierre.dia)):
        out[p.ticker].append(Cierre(p.dia, float(p.cierre), float(p.dividendo), float(p.split)))
    return dict(out)


def serie(db: Session, ticker: str, desde: date | None = None,
          hasta: date | None = None) -> list[Cierre]:
    return series(db, [ticker], desde, hasta).get(ticker, [])


def indice(cierres: list[Cierre], dividendos: float = 1.0) -> dict[date, float]:
    """Nivel acumulado (1 el primer día) reinvirtiendo los dividendos: cada día rinde
    (cierre + dividendo × `dividendos`) × split / cierre anterior. `dividendos` es 1 en bruto,
    0,85 neto de la retención de EE. UU. y 0 para ver solo el precio."""
    nivel, previo = 1.0, None
    out: dict[date, float] = {}
    for c in cierres:
        if previo is not None:
            nivel *= (c.cierre + c.dividendo * dividendos) * c.split / previo
        out[c.dia] = nivel
        previo = c.cierre
    return out


def cierre_en(cierres: list[Cierre], dia: date) -> float | None:
    """Último cierre guardado a fecha `dia` (cubre festivos y días que falten)."""
    previos = [c.cierre for c in cierres if c.dia <= dia]
    return previos[-1] if previos else None
