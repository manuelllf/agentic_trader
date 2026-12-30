"""Capa de base de datos (SQLAlchemy 2.0).

Motor síncrono a propósito: yfinance, pandas y APScheduler son síncronos. FastAPI ejecuta
los endpoints `def` en un threadpool, así que no bloqueamos el event loop."""

from __future__ import annotations

import time
from collections.abc import Generator
from contextvars import ContextVar, Token

from sqlalchemy import create_engine, event, text
from sqlalchemy.exc import DisconnectionError
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import settings

# Actor de esta request para `public.tocar_auditoria()` (saneamiento 10): lo deja
# `app.auth.require_auth` con el uid del admin; vacío = proceso de sistema (scheduler, scripts),
# que nunca pasa por esa dependencia -> NULL en `created_by`/`updated_by`.
_actor: ContextVar[str | None] = ContextVar("actor", default=None)


def set_actor(uid: str | None) -> Token:
    return _actor.set(uid)


def reset_actor(token: Token) -> None:
    _actor.reset(token)

# `check_same_thread` solo aplica a SQLite; permite usar la conexión desde el
# threadpool de FastAPI y desde el scheduler.
connect_args = (
    {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}
)

# Dos pools sobre la misma BD: quien retiene una conexion de usuario puede esperar una de sistema,
# nunca al reves. Suman 10 de las 15 de Supabase: las otras 5 son para los candados de procesos.
LIMITE_POOL_USUARIO = {"pool_size": 6, "max_overflow": 0, "pool_timeout": 10, "pool_recycle": 1800}
LIMITE_POOL_SISTEMA = {"pool_size": 4, "max_overflow": 0, "pool_timeout": 10, "pool_recycle": 1800}
_pool = {} if settings.database_url.startswith("sqlite") else LIMITE_POOL_USUARIO
engine = create_engine(settings.database_url, connect_args=connect_args, pool_pre_ping=False,
                       **_pool)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
if ":memory:" in settings.database_url:
    # En memoria cada motor seria otra BD: comparten el del usuario.
    engine_sistema = engine
else:
    _pool_sistema = {} if settings.database_url.startswith("sqlite") else LIMITE_POOL_SISTEMA
    engine_sistema = create_engine(settings.database_url, connect_args=connect_args,
                                   pool_pre_ping=False, **_pool_sistema)
SessionLocalSistema = sessionmaker(bind=engine_sistema, autoflush=False,
                                   expire_on_commit=False)

# Sin pre_ping en cada salida: a 20 ms por viaje eso era un viaje fijo por petición. Solo se
# toca la conexión si llevaba más de dos minutos dormida en el pool (puede haber muerto).
PING_TRAS_DORMIDA = 120.0


def _registrar_ping_dormido(motor) -> None:  # noqa: ANN001
    @event.listens_for(motor, "checkin")
    def _al_volver(dbapi_conn, record) -> None:  # noqa: ANN001, ARG001
        record.info["_vn_duerme_desde"] = time.monotonic()

    @event.listens_for(motor, "checkout")
    def _al_salir(dbapi_conn, record, proxy) -> None:  # noqa: ANN001, ARG001
        desde = record.info.get("_vn_duerme_desde")
        if desde is None or time.monotonic() - desde <= PING_TRAS_DORMIDA:
            return
        try:
            cursor = dbapi_conn.cursor()
            cursor.execute("SELECT 1")
            cursor.fetchone()
            cursor.close()
            dbapi_conn.rollback()
        except Exception as e:
            record.invalidate()
            raise DisconnectionError("Conexión dormida muerta al salir del pool", None, e) from e


if not settings.database_url.startswith("sqlite"):
    _registrar_ping_dormido(engine)
    if engine_sistema is not engine:
        _registrar_ping_dormido(engine_sistema)


@event.listens_for(Session, "after_begin")
def _identidad_al_empezar(session, transaction, connection) -> None:  # noqa: ANN001, ARG001
    """Toda transacción de una sesión marcada con identidad nace ya con claims, rol y actor
    (una sola sentencia), y con la puerta aal2 si la sesión la exige: un rollback a media
    petición no deja la lectura siguiente corriendo como dueño de la BD, sin RLS. Una sesión
    marcada sin identidad se niega a trabajar. Sin marca, solo el actor de auditoría de siempre.
    Solo en Postgres (SQLite de tests no tiene `set_config`)."""
    info = session.info
    if "ident" not in info and not info.get("ident_requerida"):
        if connection.dialect.name == "postgresql":
            uid = _actor.get()
            if uid:
                connection.execute(text("select set_config('app.actor', :uid, true)"),
                                   {"uid": uid})
        return
    if "ident" not in info:
        raise RuntimeError("Sesion de liga sin identidad: se niega a trabajar como dueno de la BD")
    if connection.dialect.name != "postgresql":
        return
    ident = info["ident"]
    if ident is None:
        connection.execute(text("set local role anon"))
        return
    import json

    connection.execute(text("select set_config('request.jwt.claims', :c, true), "
                            "set_config('role', 'authenticated', true), "
                            "set_config('app.actor', :a, true)"),
                       {"c": json.dumps(ident.claims), "a": info.get("actor") or ""})
    if info.get("exigir_puerta"):
        from app.liga.auth import _exigir_segundo_paso

        _exigir_segundo_paso(connection, ident)


@event.listens_for(Session, "after_commit")
def _olvidar_tras_commit(session) -> None:  # noqa: ANN001
    """Una escritura marcada con `marcar_olvido` olvida las cachés al confirmar, no antes:
    entre el olvido previo y el commit nadie puede rellenarlas con el dato viejo."""
    if session.info.pop("_olvidar_liga", False):
        from app.liga.rutas_publicas import olvidar_todo

        olvidar_todo()


class Base(DeclarativeBase):
    """Base declarativa para todos los modelos ORM."""


def get_db() -> Generator[Session, None, None]:
    """Dependencia de FastAPI: abre una sesión por request y la cierra al terminar."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    """Crea las tablas que falten, SOLO en el SQLite local (lo llama el lifespan de `main.py`).

    Contra Postgres no toca nada: el esquema vive en Supabase y se cambia allí primero."""
    if engine.dialect.name != "sqlite":
        return
    from app import models  # noqa: F401  (registra los modelos en la metadata)

    Base.metadata.create_all(bind=engine)
