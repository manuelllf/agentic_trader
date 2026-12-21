"""Refresco de la copia `agente.universo` desde la última foto de fundamentales de Vennett."""

from __future__ import annotations

import json
import logging
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import date
from functools import cache
from typing import Any

from sqlalchemy import create_engine, insert, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from app.agente.config import ajustes
from app.agente.models import Universo
from app.per import per_conocido

logger = logging.getLogger(__name__)

LOTE = 500


@cache
def _motor(url: str) -> Engine:
    if url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url.removeprefix("postgresql://")
    return create_engine(url, pool_size=1, max_overflow=0, pool_pre_ping=True, pool_recycle=300,
                         connect_args={"connect_timeout": 5})


@contextmanager
def sesion_vennett() -> Iterator[Session]:
    """Sesión de solo lectura contra la base de Vennett; el mensaje de error nunca lleva la URL."""
    url = ajustes.lectura_url
    if not url:
        raise ValueError("Falta AGENTE_LECTURA_URL: no hay base de lectura de Vennett")
    s = Session(_motor(url), autoflush=False)
    try:
        yield s
    finally:
        s.close()


def _metricas(valor: Any) -> dict:  # noqa: ANN401
    if isinstance(valor, str):
        try:
            valor = json.loads(valor)
        except ValueError:
            return {}
    return valor if isinstance(valor, dict) else {}


def leer_foto(s_vennett: Session) -> tuple[int, date, list[dict]] | None:
    """La última foto con decisión y sus empresas, una por ticker (si se repitió, la última)."""
    fila = s_vennett.execute(text(
        "select id, foto_id, scan_at::date as fecha from public.scan_runs "
        "where decide = true and error is null and foto_id is not null "
        "order by id desc limit 1")).first()
    if fila is None:
        return None
    foto_id = int(fila.foto_id)
    total = s_vennett.execute(text(
        "select count(*) from public.fundamentals_snapshot where foto_id = :f"),
        {"f": foto_id}).scalar_one()
    if not total:
        return None
    filas = s_vennett.execute(text(
        "select distinct on (s.ticker) s.ticker, s.name, s.sector, s.industry, "
        "s.market_cap_usd, s.pe_trailing, s.metricas "
        "from public.fundamentals_snapshot s "
        "where s.foto_id = :f order by s.ticker, s.id desc"), {"f": foto_id}).all()
    return foto_id, fila.fecha, [{
        "ticker": f.ticker,
        "nombre": f.name or f.ticker,
        "sector": f.sector,
        "industria": f.industry,
        "capitalizacion_usd": f.market_cap_usd,
        "per_trailing": per_conocido(f.pe_trailing),
        "metricas": _metricas(f.metricas),
    } for f in filas]


def refrescar(s_agente: Session, filas: list[dict], fecha: date) -> int:
    with s_agente.begin_nested():
        s_agente.execute(text("delete from agente.universo"))
        for inicio in range(0, len(filas), LOTE):
            lote = [dict(f, fuente_fecha=fecha) for f in filas[inicio:inicio + LOTE]]
            s_agente.execute(insert(Universo), lote)
    return len(filas)


def refrescar_si_hay_foto_nueva(
    s_agente: Session,
    leer_foto_fn: Callable[[], tuple[int, date, list[dict]] | None] | None = None,
) -> dict:
    """Refresca la copia si la foto es más reciente; nunca lanza para no tumbar la preparación."""
    if leer_foto_fn is None and not ajustes.lectura_url:
        return {"estado": "sin_lectura"}
    try:
        if leer_foto_fn is None:
            with sesion_vennett() as s_vennett:
                foto = leer_foto(s_vennett)
        else:
            foto = leer_foto_fn()
        if foto is None:
            return {"estado": "sin_foto"}
        _, fecha, filas = foto
        # El savepoint deja la sesión utilizable aunque falle la lectura de la fecha actual.
        with s_agente.begin_nested():
            actual = s_agente.execute(
                text("select max(fuente_fecha) from agente.universo")).scalar_one()
        if actual is not None and actual >= fecha:
            return {"estado": "al_dia", "fecha": fecha.isoformat()}
        n = refrescar(s_agente, filas, fecha)
        return {"estado": "refrescado", "fecha": fecha.isoformat(), "filas": n}
    except Exception as exc:  # noqa: BLE001 - la preparación diaria sigue sin la copia
        logger.exception("No se pudo refrescar el universo desde la foto de Vennett")
        return {"estado": "error", "error": str(exc)[:200]}
