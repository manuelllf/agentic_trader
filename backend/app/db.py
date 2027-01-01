"""Capa de base de datos (SQLAlchemy 2.0).

Motor síncrono a propósito: yfinance, pandas y APScheduler son síncronos. FastAPI ejecuta
los endpoints `def` en un threadpool, así que no bloqueamos el event loop."""

from __future__ import annotations

import time
from collections.abc import Generator
from contextvars import ContextVar, Token

from sqlalchemy import create_engine, event, text
from sqlalchemy.exc import DBAPIError, DisconnectionError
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


# CASE garantiza que set_config corre antes de liga.falta_aal2() (no depender del SELECT).
_SQL_IDENT_PG = (
    "select set_config('request.jwt.claims', %s, true), "
    "set_config('role', 'authenticated', true), "
    "set_config('app.actor', %s, true)"
)
_SQL_IDENT_SA = text(
    "select set_config('request.jwt.claims', :c, true), "
    "set_config('role', 'authenticated', true), "
    "set_config('app.actor', :a, true)"
)
_SQL_IDENT_Y_PUERTA_PG = (
    "select case when set_config('request.jwt.claims', %s, true) is not null "
    "and set_config('role', 'authenticated', true) is not null "
    "and set_config('app.actor', %s, true) is not null "
    "then liga.falta_aal2() end"
)
_SQL_IDENT_Y_PUERTA_SA = text(
    "select case when set_config('request.jwt.claims', :c, true) is not null "
    "and set_config('role', 'authenticated', true) is not null "
    "and set_config('app.actor', :a, true) is not null "
    "then liga.falta_aal2() end"
)
_SQL_ACTOR_PG = "select set_config('app.actor', %s, true)"
_SQL_ACTOR_SA = text("select set_config('app.actor', :uid, true)")
_SQL_ANON_SA = text("set local role anon")


def _iniciar_en_pipeline(connection, sql_pg: str, params_pg: tuple | None,  # noqa: ANN001
                         sql_sa, params_sa: dict | None = None,  # noqa: ANN001
                         *, leer: bool = False):  # noqa: ANN202
    """Envía BEGIN y la primera sentencia juntos con pipeline de psycopg 3 (un viaje menos).
    Si el driver no está en IDLE/no-autocommit o no es psycopg, cae al camino normal."""
    raw = getattr(getattr(connection, "connection", None), "driver_connection", None)
    pgconn = getattr(raw, "pgconn", None)
    if (raw is None or pgconn is None or not hasattr(raw, "pipeline")
            or getattr(raw, "_pipeline", None) is not None
            or getattr(raw, "_autocommit", True)
            or any(getattr(raw, k, None) is not None
                   for k in ("isolation_level", "read_only", "deferrable"))):
        res = (connection.execute(sql_sa, params_sa)
               if params_sa is not None else connection.execute(sql_sa))
        return res.scalar() if leer else None

    import psycopg
    from psycopg import pq

    if (pgconn.transaction_status != pq.TransactionStatus.IDLE
            or pgconn.pipeline_status != pq.PipelineStatus.OFF):
        res = (connection.execute(sql_sa, params_sa)
               if params_sa is not None else connection.execute(sql_sa))
        return res.scalar() if leer else None

    # `_autocommit = True` evita que psycopg añada otro BEGIN + Sync antes del nuestro.
    c1 = c2 = None
    valor = None
    raw._autocommit = True  # noqa: SLF001
    try:
        with raw.pipeline():
            c1 = raw.cursor()
            c2 = raw.cursor()
            c1.execute("BEGIN", prepare=False)
            c2.execute(sql_pg, params_pg, prepare=False)
        if leer:
            fila = c2.fetchone()
            valor = fila[0] if fila is not None else None
    except Exception as exc:
        if (connection.dialect.is_disconnect(exc, raw, None)
                or getattr(raw, "closed", False) or getattr(raw, "broken", False)):
            connection.invalidate(exc)
        # El mismo tipo que da `connection.execute`: quien captura DBAPIError no nota el atajo.
        if isinstance(exc, psycopg.Error):
            raise DBAPIError.instance(sql_pg, None, exc, psycopg.Error,
                                      dialect=connection.dialect) from exc
        raise
    finally:
        raw._autocommit = False  # noqa: SLF001
        if c1 is not None:
            c1.close()
        if c2 is not None:
            c2.close()
    return valor


@event.listens_for(Session, "after_begin")
def _identidad_al_empezar(session, transaction, connection) -> None:  # noqa: ANN001, ARG001
    """Toda transacción de una sesión marcada con identidad nace ya con claims, rol y actor
    (y la puerta aal2 en el mismo SELECT si la exige), junto con BEGIN en un solo viaje: un
    rollback a media petición no deja la lectura siguiente corriendo como dueño de la BD, sin
    RLS. Una sesión marcada sin identidad se niega a trabajar. Sin marca, solo el actor de
    auditoría de siempre. Solo en Postgres (SQLite de tests no tiene `set_config`)."""
    info = session.info
    if "ident" not in info and not info.get("ident_requerida"):
        if connection.dialect.name == "postgresql":
            uid = _actor.get()
            if uid:
                _iniciar_en_pipeline(connection, _SQL_ACTOR_PG, (uid,),
                                     _SQL_ACTOR_SA, {"uid": uid})
        return
    if "ident" not in info:
        raise RuntimeError("Sesion de liga sin identidad: se niega a trabajar como dueno de la BD")
    if connection.dialect.name != "postgresql":
        return
    ident = info["ident"]
    if ident is None:
        _iniciar_en_pipeline(connection, "set local role anon", None, _SQL_ANON_SA)
        return
    import json

    claims_json = json.dumps(ident.claims)
    actor = info.get("actor") or ""
    if info.get("exigir_puerta") and ident.aal != "aal2":
        falta = _iniciar_en_pipeline(
            connection, _SQL_IDENT_Y_PUERTA_PG, (claims_json, actor),
            _SQL_IDENT_Y_PUERTA_SA, {"c": claims_json, "a": actor}, leer=True)
        from app.liga.auth import _exigir_segundo_paso

        _exigir_segundo_paso(connection, ident, falta=falta)
        return
    _iniciar_en_pipeline(
        connection, _SQL_IDENT_PG, (claims_json, actor),
        _SQL_IDENT_SA, {"c": claims_json, "a": actor})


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
