"""Piezas comunes de los procesos: sesión de sistema, candado, errores y auditoría."""

from __future__ import annotations

import logging
import threading
import uuid
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import UTC, date, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.liga.models import Auditoria, Jornada

logger = logging.getLogger(__name__)

Fabrica = Callable[[], Session]
TZ_BOLSA = ZoneInfo("America/New_York")
PROCESOS = ("temporadas", "foto", "formar", "diario", "cerrar", "dividendo", "premio",
            "precios")
# Omega tiene su propio job: su candado no sale en el panel de procesos.
_HILOS = {p: threading.Lock() for p in (*PROCESOS, "omega_captura")}


class ErrorProceso(Exception):
    """El proceso no puede seguir; el mensaje, en castellano, es para el admin."""

    codigo = 409


class NoEncontrado(ErrorProceso):
    codigo = 404


class ProcesoOcupado(ErrorProceso):
    codigo = 409


def fabrica_sistema() -> Session:
    """La sesión de los procesos: dueño de la BD, sin RLS. Import tardío para no atar los tests."""
    from app.db import SessionLocalSistema

    return SessionLocalSistema()


_engine_candado = None
_engine_candado_url: str | None = None


def _url_candado(fabrica: Fabrica | None = None) -> str | None:
    """La URL de Postgres de la fabrica recibida, o None si no es Postgres."""
    bind = getattr(fabrica, "bind", None) if fabrica is not None else None
    if bind is None and fabrica is not None:
        db = fabrica()
        try:
            bind = db.get_bind()
        finally:
            db.close()
    if bind is not None:
        if bind.dialect.name != "postgresql":
            return None
        motor = bind if hasattr(bind, "url") else bind.engine
        return motor.url.render_as_string(hide_password=False)
    from app.config import settings

    return settings.database_url if settings.database_url.startswith("postgresql") else None


def _motor_candado(url: str):  # noqa: ANN202
    # Conexion dedicada fuera del pool (NullPool: se abre y se cierra): hay un candado por
    # proceso, asi que no llena nada y el trabajo conserva su unica sesion del pool.
    global _engine_candado, _engine_candado_url
    from sqlalchemy import create_engine
    from sqlalchemy.pool import NullPool

    if _engine_candado is None or _engine_candado_url != url:
        if _engine_candado is not None:
            _engine_candado.dispose()
        _engine_candado = create_engine(url, poolclass=NullPool)
        _engine_candado_url = url
    return _engine_candado


@contextmanager
def candado(nombre: str, fabrica: Fabrica) -> Iterator[None]:  # noqa: ARG001
    """Nadie más corre `nombre` a la vez: ni otro hilo de este proceso ni otra instancia.

    El candado de Postgres vive en su propia transacción, abierta hasta el final, en una
    conexión fuera del pool: no gasta plaza y Postgres lo suelta solo si la conexión cae."""
    hilo = _HILOS[nombre]
    if not hilo.acquire(blocking=False):
        raise ProcesoOcupado(f"El proceso «{nombre}» ya está en marcha.")
    conn = None
    try:
        url = _url_candado(fabrica)
        if url is not None:
            conn = _motor_candado(url).connect()
            libre = conn.execute(
                text("select pg_try_advisory_xact_lock(hashtextextended(:k, 0))"),
                {"k": f"liga.proceso:{nombre}"}).scalar()
            if not libre:
                raise ProcesoOcupado(f"El proceso «{nombre}» ya está en marcha en otra "
                                     "instancia.")
        yield
    finally:
        try:
            if conn is not None:
                conn.close()
        except Exception:
            # Conexión caída a mitad: Postgres ya soltó el candado y el trabajo no debe fallar.
            logger.warning("La conexión del candado «%s» se había cortado", nombre)
        finally:
            hilo.release()


@contextmanager
def sesion(fabrica: Fabrica) -> Iterator[Session]:
    db = fabrica()
    try:
        yield db
    except BaseException:
        db.rollback()
        raise
    finally:
        db.close()


def jornada_bloqueada(db: Session, jornada_id: int) -> Jornada:
    """La jornada con su fila bloqueada hasta el commit: su estado decide qué se puede hacer."""
    j = db.scalars(select(Jornada).where(Jornada.id == jornada_id).with_for_update()).one_or_none()
    if j is None:
        raise NoEncontrado(f"No existe la jornada {jornada_id}.")
    return j


def jornada(db: Session, jornada_id: int) -> Jornada:
    j = db.get(Jornada, jornada_id)
    if j is None:
        raise NoEncontrado(f"No existe la jornada {jornada_id}.")
    return j


def auditar(db: Session, accion: str, objeto: str | None, detalle: dict,
            actor: str | None) -> None:
    """Rastro del proceso en `liga.auditoria`, en la misma transacción que lo que hace."""
    db.add(Auditoria(actor_id=como_uuid(actor), accion=accion, objeto=objeto,
                     detalle=para_json(detalle)))


def avisar_admin(db: Session, titulo: str, cuerpo: str) -> None:
    """Aviso por push a los administradores; nunca deja que un fallo de aviso tire el proceso."""
    try:
        from app import push

        push.send_to_all(db, title=titulo, body=cuerpo, url="/admin", tag="agentic-liga")
    except Exception:
        logger.exception("No se pudo avisar por push")


def auditar_fallo(fabrica: Fabrica, proceso: str, objeto: str | None, error: Exception,
                  actor: str | None) -> None:
    """El fallo queda apuntado aunque su transacción se deshiciera; nunca tapa el error. Una
    negativa del dominio («ya está formada») no es un fallo."""
    if isinstance(error, ErrorProceso):
        return
    try:
        with sesion(fabrica) as db:
            auditar(db, f"proceso.{proceso}.fallo", objeto,
                    {"error": str(error)[:500], "tipo": type(error).__name__}, actor)
            db.commit()
    except Exception:
        logger.exception("No se pudo apuntar el fallo del proceso %s", proceso)


def ahora_utc(ahora: datetime | None = None) -> datetime:
    if ahora is None:
        return datetime.now(UTC)
    if ahora.tzinfo is None:
        raise ValueError("`ahora` necesita zona horaria")
    return ahora


def hoy_bolsa(ahora: datetime | None = None) -> date:
    return ahora_utc(ahora).astimezone(TZ_BOLSA).date()


def para_json(valor: object) -> object:
    """Decimal a texto (exacto), fechas a ISO y uuid a texto, en cualquier anidamiento."""
    if isinstance(valor, Decimal):
        return str(valor)
    if isinstance(valor, datetime | date):
        return valor.isoformat()
    if isinstance(valor, uuid.UUID):
        return str(valor)
    if isinstance(valor, dict):
        return {str(k): para_json(v) for k, v in valor.items()}
    if isinstance(valor, list | tuple | set | frozenset):
        return [para_json(v) for v in valor]
    return valor


def como_uuid(valor: str | None) -> uuid.UUID | None:
    if not valor:
        return None
    try:
        return uuid.UUID(str(valor))
    except ValueError:
        return None
