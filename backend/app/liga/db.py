"""Sesiones de BD de la liga: cada petición es su usuario en Postgres y las políticas RLS deciden.

Tres dependencias y ninguna más: `db_anon` (lo público), `db_usuario` (todo lo de una cuenta, admin
incluido) y `db_sistema` (solo procesos y los servicios auditados que lo necesitan).
"""

from __future__ import annotations

import json
import logging
from collections.abc import Iterator
from contextlib import contextmanager

from fastapi import Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.db import SessionLocal, SessionLocalSistema
from app.supabase_auth import Identidad, identidad_opcional

logger = logging.getLogger(__name__)


@contextmanager
def sesion_como(ident: Identidad | None) -> Iterator[Session]:
    """Transacción en la que Postgres es el usuario del JWT ya verificado (o anon). `SET LOCAL`
    muere con la transacción: seguro con el pool y con Supavisor en modo transacción."""
    db = SessionLocal()
    try:
        with db.begin():
            if ident is None:
                db.execute(text("set local role anon"))
            else:
                # Una sola ida a la BD: las claims y el rol, ambos locales a la transacción.
                db.execute(text("select set_config('request.jwt.claims', :c, true), "
                                "set_config('role', 'authenticated', true)"),
                           {"c": json.dumps(ident.claims)})
            yield db
    finally:
        db.close()


def db_anon() -> Iterator[Session]:
    with sesion_como(None) as db:
        yield db


def db_usuario(ident: Identidad | None = Depends(identidad_opcional)) -> Iterator[Session]:
    """La sesión del usuario, con la puerta aal2 (E4) ya comprobada dentro de ella:
    quien tiene factor y entró solo con la contraseña recibe 403 antes de que la ruta
    toque nada, sin abrir una segunda sesión por petición. Si la comprobación no se
    puede hacer, se deniega con 503."""
    if ident is None:
        raise HTTPException(401, "Entra en tu cuenta para seguir.")
    from app.liga.auth import _exigir_segundo_paso

    # Un solo `with` cubre la puerta y la ruta: si la ruta lanza (HTTP o no), la
    # excepción entra en el `with` y su `__exit__` hace rollback, nunca commit.
    # Los fallos de entrada y de puerta se deniegan con 503; los de la ruta ya
    # no se traducen. La bandera separa una fase de la otra.
    puerta = True
    try:
        with sesion_como(ident) as db:
            _exigir_segundo_paso(db, ident)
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
