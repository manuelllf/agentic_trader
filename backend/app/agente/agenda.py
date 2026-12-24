"""Agenda de preguntas abiertas del agente: prioridad, cierre con respuesta y descarte.

La base guarda solo datos; los topes (12 abiertas) y la no duplicación los valida este módulo."""

from __future__ import annotations

import re
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import BigInteger, DateTime, Identity, SmallInteger, Text, func, select, text
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.agente.base import Base

MAX_ABIERTAS = 12
PRIORIDAD_MIN = 1
PRIORIDAD_MAX = 5
PRIORIDAD_DEFECTO = 3
MAX_TEXTO = 1000
MAX_RESPUESTA = 2000
RECIENTES_MAX = 10
_TICKER = re.compile(r"^[A-Z0-9.\-]{1,12}$")
_TS = DateTime(timezone=True)


class Pregunta(Base):
    __tablename__ = "preguntas"

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    ticker: Mapped[str | None] = mapped_column(Text)
    pregunta: Mapped[str] = mapped_column(Text)
    prioridad: Mapped[int] = mapped_column(SmallInteger, server_default=text("3"))
    motivo: Mapped[str] = mapped_column(Text)
    criterio_cierre: Mapped[str] = mapped_column(Text)
    estado: Mapped[str] = mapped_column(Text, server_default=text("'abierta'"))
    respuesta: Mapped[str | None] = mapped_column(Text)
    motivo_descarte: Mapped[str | None] = mapped_column(Text)
    cerrada_en: Mapped[datetime | None] = mapped_column(_TS)
    creado: Mapped[datetime] = mapped_column(_TS, server_default=func.now())
    creado_por: Mapped[str] = mapped_column(Text, server_default=text("agente.actor()"))
    actualizado_en: Mapped[datetime | None] = mapped_column(_TS)
    actualizado_por: Mapped[str | None] = mapped_column(Text)


def existe(s: Session) -> bool:
    """Sin la migración 014 aplicada el ciclo sigue: la agenda se omite sin caerse."""
    return s.execute(text("select to_regclass('agente.preguntas')")).scalar_one() is not None


def _texto(valor: str, campo: str, maximo: int) -> str:
    if not isinstance(valor, str):
        raise ValueError(f"{campo} no puede estar vacío")
    limpio = valor.strip()
    if not limpio:
        raise ValueError(f"{campo} no puede estar vacío")
    if len(limpio) > maximo:
        raise ValueError(f"{campo} no puede pasar de {maximo} caracteres")
    return limpio


def _ticker(valor: str | None) -> str | None:
    if valor is None:
        return None
    if not isinstance(valor, str):
        raise ValueError("ticker no válido")
    limpio = valor.strip().upper()
    if not limpio:
        return None
    if not _TICKER.match(limpio):
        raise ValueError("ticker no válido: hasta 12 letras, números, punto o guion")
    return limpio


def _prioridad(valor: int) -> int:
    if (isinstance(valor, bool) or not isinstance(valor, int)
            or not PRIORIDAD_MIN <= valor <= PRIORIDAD_MAX):
        raise ValueError(f"la prioridad debe ser un entero entre {PRIORIDAD_MIN} y {PRIORIDAD_MAX}")
    return valor


def _abierta(s: Session, pregunta_id: int) -> Pregunta:
    s.flush()
    p = s.get(Pregunta, pregunta_id)
    if p is None:
        raise ValueError(f"no existe la pregunta {pregunta_id}")
    if p.estado != "abierta":
        raise ValueError(f"la pregunta {pregunta_id} ya no está abierta")
    return p


def _vista(p: Pregunta) -> dict[str, Any]:
    return {
        "id": p.id,
        "ticker": p.ticker,
        "pregunta": p.pregunta,
        "prioridad": p.prioridad,
        "motivo": p.motivo,
        "criterio_cierre": p.criterio_cierre,
        "estado": p.estado,
        "respuesta": p.respuesta,
        "motivo_descarte": p.motivo_descarte,
        "creado": p.creado.isoformat() if p.creado else None,
        "cerrada_en": p.cerrada_en.isoformat() if p.cerrada_en else None,
    }


def anadir(s: Session, pregunta: str, motivo: str, criterio_cierre: str,
           prioridad: int = PRIORIDAD_DEFECTO, ticker: str | None = None) -> Pregunta:
    """Añade una pregunta abierta; rechaza duplicados y la número 13."""
    pregunta = _texto(pregunta, "pregunta", MAX_TEXTO)
    motivo = _texto(motivo, "motivo", MAX_TEXTO)
    criterio_cierre = _texto(criterio_cierre, "criterio de cierre", MAX_TEXTO)
    prioridad = _prioridad(prioridad)
    ticker = _ticker(ticker)
    s.flush()
    duplicada = s.execute(text(
        "select id from agente.preguntas where estado = 'abierta' "
        "and coalesce(ticker, '') = :t and lower(btrim(pregunta)) = :p limit 1"),
        {"t": ticker or "", "p": pregunta.lower()}).scalar_one_or_none()
    if duplicada is not None:
        raise ValueError(
            f"pregunta duplicada: la {duplicada} ya está abierta con ese ticker y texto")
    abiertas = s.execute(text(
        "select count(*) from agente.preguntas where estado = 'abierta'")).scalar_one()
    if abiertas >= MAX_ABIERTAS:
        raise ValueError(
            f"ya hay {MAX_ABIERTAS} preguntas abiertas, el máximo; cierra o descarta alguna")
    p = Pregunta(ticker=ticker, pregunta=pregunta, prioridad=prioridad, motivo=motivo,
                 criterio_cierre=criterio_cierre, estado="abierta")
    s.add(p)
    s.flush()
    return p


def listar(s: Session) -> dict[str, list[dict[str, Any]]]:
    """Abiertas por prioridad (1 es la más alta) y las ultimas cerradas o descartadas."""
    s.flush()
    abiertas = s.execute(
        select(Pregunta).where(Pregunta.estado == "abierta")
        .order_by(Pregunta.prioridad, Pregunta.id)).scalars().all()
    cerradas = s.execute(
        select(Pregunta).where(Pregunta.estado != "abierta")
        .order_by(Pregunta.cerrada_en.desc(), Pregunta.id.desc())
        .limit(RECIENTES_MAX)).scalars().all()
    return {"abiertas": [_vista(p) for p in abiertas],
            "cerradas": [_vista(p) for p in cerradas]}


def actualizar_prioridad(s: Session, pregunta_id: int, prioridad: int) -> Pregunta:
    prioridad = _prioridad(prioridad)
    p = _abierta(s, pregunta_id)
    p.prioridad = prioridad
    s.flush()
    return p


def cerrar(s: Session, pregunta_id: int, respuesta: str) -> Pregunta:
    """Cierra una pregunta abierta; sin respuesta escrita no se admite."""
    respuesta = _texto(respuesta, "respuesta", MAX_RESPUESTA)
    p = _abierta(s, pregunta_id)
    p.estado = "cerrada"
    p.respuesta = respuesta
    p.cerrada_en = datetime.now(UTC)
    s.flush()
    return p


def descartar(s: Session, pregunta_id: int, motivo: str) -> Pregunta:
    """Descarta una pregunta abierta; el motivo queda guardado."""
    motivo = _texto(motivo, "motivo", MAX_TEXTO)
    p = _abierta(s, pregunta_id)
    p.estado = "descartada"
    p.motivo_descarte = motivo
    p.cerrada_en = datetime.now(UTC)
    s.flush()
    return p
