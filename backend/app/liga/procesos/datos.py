"""Lecturas que los procesos hacen de las salas (`public`, solo lectura) y de la liga, ya en la
forma del motor. Nada se copia: la foto, las notas de Jev y los precios se leen donde viven."""

from __future__ import annotations

import hashlib
import json
import re
import unicodedata
from collections.abc import Callable, Iterable
from datetime import date
from decimal import Decimal

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.liga import catalogo_bd
from app.liga.models import Posicion, Receta, RespuestaIA
from app.liga.motor.catalogo import EmpresaFoto
from app.liga.motor.seleccion import NotasJev, Respuesta
from app.liga.motor.seleccion import Receta as RecetaMotor
from app.liga.nombres_empresas import nombre_completo, nombres_referencia
from app.per import per_conocido

# Métricas de la foto que usa el catálogo (claves de yfinance en `fundamentals_snapshot.metricas`).
_METRICAS = {
    "revenueGrowth": "crecimiento_ventas",
    "operatingMargins": "margen_operativo",
    "returnOnEquity": "roe",
    "totalDebt": "deuda_total",
    "totalCash": "caja_total",
    "ebitda": "ebitda",
    "priceToBook": "pb",
    "enterpriseToEbitda": "ev_ebitda",
    "returnOnAssets": "roa",
    "profitMargins": "margen_neto",
    "debtToEquity": "deuda_pn_pct",
    "currentRatio": "liquidez_corriente",
    "beta": "beta",
}
_SIN_DATO = {"", "n/d", "none"}


def _texto(valor: str | None) -> str | None:
    if valor is None or valor.strip().lower() in _SIN_DATO:
        return None
    return valor.strip()


def cargar_empresas(db: Session, foto_id: int,
                    tickers: Iterable[str] | None = None) -> list[EmpresaFoto]:
    """Las empresas de una foto, una por ticker (si se capturó dos veces, la última). Quien las
    pide va a evaluarlas: de paso se ponen al día las reglas que viven en la BD."""
    catalogo_bd.refrescar(db)
    filtro_tickers = "and s.ticker = any(:tickers)" if tickers is not None else ""
    params: dict[str, object] = {"f": foto_id}
    if tickers is not None:
        tickers = sorted(set(tickers))
        if not tickers:
            return []
        params["tickers"] = tickers
    filas = db.execute(text(f"""
        select distinct on (s.ticker) s.id, s.ticker, s.name, s.sector, s.industry,
               s.market_cap_usd, s.price, s.high_52w, s.pe_trailing, s.metricas, s.currency
        from fundamentals_snapshot s
        where s.foto_id = :f
          {filtro_tickers}
        order by s.ticker, s.id desc
    """), params).all()
    refs = nombres_referencia(db, [f.ticker for f in filas])
    return [EmpresaFoto(ticker=f.ticker,
                        nombre=nombre_completo(f.ticker, _texto(f.name), refs),
                        sector=_texto(f.sector),
                        industria=_texto(f.industry), market_cap_usd=f.market_cap_usd,
                        precio=f.price, max_52s=f.high_52w, per=per_conocido(f.pe_trailing),
                        caida_maximo_pct=_caida(f.price, f.high_52w),
                        **_metricas_catalogo(f.metricas, f.price, f.market_cap_usd,
                                             moneda_cotizacion=f.currency),
                        **_derivadas(f.metricas, f.price, f.market_cap_usd))
            for f in filas]


_RENTABILIDAD_MAXIMA_PCT = 100


def _caida(precio: float | None, maximo: float | None) -> float | None:
    if not precio or not maximo or precio <= 0 or maximo <= 0:
        return None
    return max(0.0, (1 - float(precio) / float(maximo)) * 100)


def _metricas_catalogo(metricas: dict | str | None, precio: float | None,
                       capitalizacion: float | None = None,
                       moneda_cotizacion: str | None = None) -> dict[str, float]:
    """Las métricas del catálogo que vengan como número real en el jsonb de la foto."""
    if isinstance(metricas, str):
        metricas = json.loads(metricas)
    datos = {destino: float(v) for clave, destino in _METRICAS.items()
             if isinstance(v := (metricas or {}).get(clave), (int, float))
             and not isinstance(v, bool)}
    # Foto guardada mezclada: la misma correccion que al releerla en el escaneo (P/S, EV
    # recompuesto y pb fuera), compartida en `screener.fundamentals`.
    from app.screener.fundamentals import corregir_mezcla_divisas, mezcla_de_foto

    if isinstance(metricas, dict):
        metricas = corregir_mezcla_divisas(
            metricas, capitalizacion,
            mezcla_de_foto(metricas, capitalizacion, moneda_cotizacion))
        datos = {destino: float(v) for clave, destino in _METRICAS.items()
                 if isinstance(v := metricas.get(clave), (int, float))
                 and not isinstance(v, bool)}
    # La escala de dividendYield cambia según la fuente; dividendRate no tiene esa ambigüedad.
    # Más de un 100 % al año es un dato roto de la fuente (un dividendo en otra moneda o escala).
    dividendo = (metricas or {}).get("dividendRate")
    if (isinstance(dividendo, (int, float)) and not isinstance(dividendo, bool)
            and dividendo > 0 and precio is not None and precio > 0
            and dividendo / precio * 100 <= _RENTABILIDAD_MAXIMA_PCT):
        datos["dividend_yield_pct"] = dividendo / precio * 100
    return datos


def _derivadas(metricas: dict | str | None, precio: float | None,
               capitalizacion: float | None) -> dict[str, float | None]:
    """Las métricas calculadas con los números reales de la foto y sus unidades del motor."""
    if isinstance(metricas, str):
        metricas = json.loads(metricas)

    def numero(valor: object) -> float | None:
        if isinstance(valor, (int, float)) and not isinstance(valor, bool):
            return float(valor)
        return None

    datos = metricas or {}
    fcf = numero(datos.get("freeCashflow"))
    cap = numero(capitalizacion)
    volumen = numero(datos.get("averageVolume"))
    precio = numero(precio)
    cambio = numero(datos.get("52WeekChange"))
    sp = numero(datos.get("SandP52WeekChange"))
    derivadas = {
        "fcf_pct": fcf / cap * 100 if fcf is not None and cap is not None and cap > 0 else None,
        "vs_sp_52s": (cambio - sp) * 100 if cambio is not None and sp is not None else None,
        "volumen_usd_dia": (volumen * precio / 1e6
                            if volumen is not None and precio is not None and precio > 0 else None),
    }
    for clave, destino in (("payoutRatio", "payout_pct"),
                           ("heldPercentInsiders", "directivos_pct"),
                           ("shortPercentOfFloat", "cortos_pct")):
        valor = numero(datos.get(clave))
        derivadas[destino] = valor * 100 if valor is not None else None
    return derivadas | _de_las_reglas_nuevas(datos, precio, cap, numero)


def _de_las_reglas_nuevas(datos: dict, precio: float | None, cap: float | None,
                          numero: Callable[[object], float | None]) -> dict[str, float | None]:
    """Lo que usan las reglas de `liga.reglas_catalogo`. Las ventas ya vienen en dólares; el
    precio sobre ventas de la fuente mezcla monedas en las extranjeras, así que se calcula aquí."""
    ventas = numero(datos.get("totalRevenue"))
    beneficio_futuro = numero(datos.get("forwardEps"))
    peg = numero(datos.get("pegRatio"))
    salida = {
        "ventas_musd": ventas / 1e6 if ventas is not None else None,
        "precio_ventas": cap / ventas if cap and cap > 0 and ventas and ventas > 0 else None,
        "per_futuro": (precio / beneficio_futuro
                       if precio and precio > 0 and beneficio_futuro and beneficio_futuro > 0
                       else None),
        "peg": peg if peg is not None and peg > 0 else None,
        "dividendo_5a_pct": numero(datos.get("fiveYearAvgDividendYield")),
        "beneficio_neto": numero(datos.get("netIncomeToCommon")),
    }
    for clave, destino in (("earningsGrowth", "crecimiento_beneficio_pct"),
                           ("heldPercentInstitutions", "fondos_pct"),
                           ("grossMargins", "margen_bruto_pct"),
                           ("52WeekChange", "subida_52s_pct")):
        valor = numero(datos.get(clave))
        salida[destino] = valor * 100 if valor is not None else None
    return salida


def cargar_notas(db: Session, scan_run_id: int) -> dict[str, NotasJev]:
    """Las 4 notas de Jev de cada empresa del escaneo; sin las 4, la empresa no tiene nota."""
    notas: dict[str, NotasJev] = {}
    for f in db.execute(text("""
        select distinct on (ticker) ticker, jev_fundamentals, jev_valuation, jev_financing,
               jev_catalyst
        from scan_audit
        where scan_run_id = :s and jev_fundamentals is not null
        order by ticker, id desc
    """), {"s": scan_run_id}).all():
        n = NotasJev.desde_bd(f.jev_fundamentals, f.jev_valuation, f.jev_financing,
                              f.jev_catalyst)
        if n is not None:
            notas[f.ticker] = n
    return notas


def n_notas(db: Session, scan_run_id: int) -> int:
    return db.execute(text(
        "select count(distinct ticker) from scan_audit "
        "where scan_run_id = :s and jev_fundamentals is not null"), {"s": scan_run_id}).scalar()


def normalizar_pregunta(pregunta: str) -> str:
    """La misma pregunta escrita con otras mayúsculas, tildes compuestas o espacios es la misma."""
    t = unicodedata.normalize("NFKC", pregunta).casefold()
    return re.sub(r"\s+", " ", t).strip()


def hash_pregunta(pregunta: str) -> str:
    """Clave de la caché `liga.respuestas_ia`: sha256 de la pregunta normalizada."""
    return hashlib.sha256(normalizar_pregunta(pregunta).encode()).hexdigest()


def cargar_respuestas(db: Session, pregunta: str | None, foto_id: int) -> dict[str, Respuesta]:
    """Solo de la caché: aquí no se llama a ninguna IA."""
    if not pregunta:
        return {}
    filas = db.scalars(select(RespuestaIA).where(
        RespuestaIA.pregunta_hash == hash_pregunta(pregunta), RespuestaIA.foto_id == foto_id))
    return {r.ticker: Respuesta(r.si, r.seguridad) for r in filas}


def receta_motor(r: Receta) -> RecetaMotor:
    return RecetaMotor(
        reglas=list(r.reglas or []), excluidas=tuple(r.excluidas or ()),
        pesos={"negocio": r.peso_negocio, "precio": r.peso_precio, "deuda": r.peso_deuda,
               "pronto": r.peso_pronto, "pregunta": r.peso_pregunta},
        n_empresas=r.n_empresas, reparto=r.reparto, max_por_sector=r.max_por_sector,
        catalogo_version=r.catalogo_version)


def con_cierre(db: Session, tickers: Iterable[str], dia: date) -> set[str]:
    """Los tickers que tienen cierre guardado ese día."""
    lista = sorted(set(tickers))
    if not lista:
        return set()
    return set(db.execute(text(
        "select ticker from precio_cierre where dia = :d and ticker = any(:t)"),
        {"d": dia, "t": lista}).scalars())


def posiciones(db: Session, inscripcion_ids: Iterable[int]) -> dict[int, list[tuple[str, Decimal]]]:
    ids = list(inscripcion_ids)
    out: dict[int, list[tuple[str, Decimal]]] = {i: [] for i in ids}
    if not ids:
        return out
    for p in db.scalars(select(Posicion).where(Posicion.inscripcion_id.in_(ids))
                        .order_by(Posicion.inscripcion_id, Posicion.peso.desc(), Posicion.ticker)):
        out[p.inscripcion_id].append((p.ticker, Decimal(p.peso)))
    return out
