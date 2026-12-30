"""Sesiones de BD de la liga: cada petición es su usuario en Postgres y las políticas RLS deciden.

Tres dependencias y ninguna más: `db_anon` (lo público), `db_usuario` (todo lo de una cuenta, admin
incluido) y `db_sistema` (solo procesos y los servicios auditados que lo necesitan).
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator, Iterator
from contextlib import contextmanager
from weakref import WeakKeyDictionary

from fastapi import Depends, HTTPException
from sqlalchemy.orm import Session

from app.db import LIMITE_POOL_USUARIO, SessionLocal, SessionLocalSistema, _actor
from app.supabase_auth import Identidad, identidad_opcional

logger = logging.getLogger(__name__)

ESPERA_TURNO_S = 10.0
_turnos: WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Semaphore] = WeakKeyDictionary()


async def turno_bd() -> AsyncIterator[None]:
    """Un turno por conexión del pool, esperado sin ocupar hilo. Si la cola espera dentro de los
    hilos, quien ya tiene conexión no encuentra uno para acabar y se para la API entera."""
    turno = _turnos.setdefault(
        asyncio.get_running_loop(), asyncio.Semaphore(LIMITE_POOL_USUARIO["pool_size"]))
    try:
        await asyncio.wait_for(turno.acquire(), ESPERA_TURNO_S)
    except TimeoutError:
        raise HTTPException(
            503, "Hay demasiadas peticiones a la vez. Prueba en un momento.") from None
    try:
        yield
    finally:
        turno.release()


@contextmanager
def sesion_como(ident: Identidad | None, *, exigir_puerta: bool = False) -> Iterator[Session]:
    """Transacción en la que Postgres es el usuario del JWT ya verificado (o anon). La identidad
    viaja en `session.info` y el gancho `after_begin` la aplica al nacer cada transacción
    (también tras un rollback): `SET LOCAL` muere con la transacción, seguro con el pool."""
    db = SessionLocal()
    db.info["ident"] = ident
    db.info["ident_requerida"] = True
    db.info["actor"] = _actor.get() or ""
    if exigir_puerta:
        db.info["exigir_puerta"] = True
    # Begin manual, no el `with`: quien usa la sesion puede soltarla con rollback a mitad
    # (la ficha lo hace) y la siguiente lectura debe renacer con identidad, no fallar.
    # `connection()` fuerza la salida ya: sin el, begin es perezoso y la puerta no correria
    # en una ruta que no llega a consultar.
    try:
        db.begin()
        db.connection()
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def db_anon(_turno: None = Depends(turno_bd)) -> Iterator[Session]:
    with sesion_como(None) as db:
        yield db


def db_usuario(ident: Identidad | None = Depends(identidad_opcional),
               _turno: None = Depends(turno_bd)) -> Iterator[Session]:
    """La sesión del usuario, con la puerta aal2 (E4) ya comprobada dentro de ella:
    quien tiene factor y entró solo con la contraseña recibe 403 antes de que la ruta
    toque nada, sin abrir una segunda sesión por petición. Si la comprobación no se
    puede hacer, se deniega con 503."""
    if ident is None:
        raise HTTPException(401, "Entra en tu cuenta para seguir.")

    # La puerta aal2 corre en el gancho al nacer la transacción (`exigir_puerta`): ninguna
    # ruta puede saltársela, ni tras un rollback. Si la ruta lanza, la sesión hace rollback,
    # nunca commit. Los fallos de entrada y de puerta se deniegan con 503; los de la ruta
    # ya no se traducen; la bandera los separa.
    puerta = True
    try:
        with sesion_como(ident, exigir_puerta=True) as db:
            puerta = False
            yield db
    except HTTPException:
        raise
    except Exception:  # noqa: BLE001
        if puerta:
            # Se deniega sin decir que falta el código: la web mandaría a pedirlo a todos.
            logger.exception("No se pudo comprobar el segundo paso")
            raise HTTPException(
                503, "No se pudo comprobar la sesión. Prueba en un momento.") from None
        raise


def db_sistema() -> Iterator[Session]:
    """Dueño de la BD (sin RLS). Nunca en una ruta de usuario: lo vigila un test."""
    db = SessionLocalSistema()
    try:
        yield db
    finally:
        db.close()
