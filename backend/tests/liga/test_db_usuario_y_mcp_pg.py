"""La sesión de usuario no graba nada si la ruta falla (B2), y el PUT MCP en aal2
funciona de verdad y atómico sobre Postgres real (B1/T3).

Los dobles de sesión ocultaban los dos fallos: el primero debe verse contra la base
real, con una ruta que escribe y luego lanza, y la marca MCP debe quedar o no quedar
entera junto a su fila, nunca a medias.
"""

from __future__ import annotations

import os
import uuid

import pytest

URL = os.environ.get("LIGA_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")


@pytest.fixture
def entorno_pg(monkeypatch):  # noqa: ANN001, ANN201
    psycopg = pytest.importorskip("psycopg")
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    import app.db as app_db
    from app.liga import db as liga_db

    motor = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1))
    fabrica = sessionmaker(bind=motor)
    monkeypatch.setattr(liga_db, "SessionLocal", fabrica)
    monkeypatch.setattr(app_db, "SessionLocal", fabrica)
    monkeypatch.setattr(app_db, "SessionLocalSistema", fabrica)

    cx = psycopg.connect(URL, autocommit=True)
    creados: list[str] = []

    def usuario() -> str:
        uid = str(uuid.uuid4())
        cx.execute(
            "insert into auth.users (id, email, email_confirmed_at) values (%s, %s, now())",
            (uid, f"{uid[:12]}@prueba.local"))
        creados.append(uid)
        return uid

    def permisos(uid: str) -> list[tuple[str, bool]]:
        cur = cx.execute(
            "select client_id, confirmado_aal2_en is not null from liga.mcp_permisos "
            "where usuario_id = %s order by client_id", (uid,))
        return [(str(c), bool(m)) for c, m in cur.fetchall()]

    yield namespace(usuario=usuario, permisos=permisos, cx=cx)

    for uid in creados:
        cx.execute("delete from liga.mcp_permisos where usuario_id = %s", (uid,))
        cx.execute("delete from auth.users where id = %s", (uid,))
    cx.close()


class namespace:  # noqa: N801 — namespace mínimo del fixture
    def __init__(self, **kw):  # noqa: ANN003
        self.__dict__.update(kw)


def _ident(uid: str, aal: str = "aal2"):  # noqa: ANN001, ANN201
    from app.supabase_auth import Identidad

    return Identidad(uid=uid, aal=aal, claims={"sub": uid, "role": "authenticated", "aal": aal})


def _escribir(db, uid: str, client_id: str) -> None:  # noqa: ANN001
    from sqlalchemy import text

    db.execute(
        text("insert into liga.mcp_permisos (usuario_id, client_id, borradores) "
             "values (:u, :c, true)"), {"u": uid, "c": client_id})


def test_b2_ruta_que_escribe_y_lanza_http_no_graba(entorno_pg) -> None:  # noqa: ANN001
    from fastapi import HTTPException

    from app.liga.db import db_usuario

    uid = entorno_pg.usuario()
    gen = db_usuario(_ident(uid))
    db = next(gen)
    _escribir(db, uid, "b2-http")
    with pytest.raises(HTTPException):
        gen.throw(HTTPException(409, "conflicto"))
    assert entorno_pg.permisos(uid) == []


def test_b2_ruta_que_escribe_y_lanza_inesperado_no_graba(entorno_pg) -> None:  # noqa: ANN001
    from app.liga.db import db_usuario

    uid = entorno_pg.usuario()
    gen = db_usuario(_ident(uid))
    db = next(gen)
    _escribir(db, uid, "b2-runtime")
    with pytest.raises(RuntimeError, match="boom"):
        gen.throw(RuntimeError("boom"))
    assert entorno_pg.permisos(uid) == []


def test_b2_ruta_que_termina_bien_si_graba(entorno_pg) -> None:  # noqa: ANN001
    from app.liga.db import db_usuario

    uid = entorno_pg.usuario()
    gen = db_usuario(_ident(uid))
    db = next(gen)
    _escribir(db, uid, "b2-ok")
    # El cierre normal de FastAPI agota el generador (no `close()` a mitad).
    with pytest.raises(StopIteration):
        next(gen)
    assert entorno_pg.permisos(uid) == [("b2-ok", False)]


def test_b1_put_aal2_sobre_pg_real_sella_y_devuelve(entorno_pg, monkeypatch) -> None:  # noqa: ANN001
    from app.liga import rutas_mcp_permisos as rutas
    from app.liga.db import db_usuario

    uid = entorno_pg.usuario()
    gen = db_usuario(_ident(uid, "aal2"))
    db = next(gen)
    cuerpo = rutas.McpPermisoIn(borradores=True)
    fuera = rutas.guardar_permiso_mcp("asistente-b1", cuerpo, _ident(uid, "aal2"), db)
    gen.close()
    assert fuera.confirmado_aal2_en is not None
    assert entorno_pg.permisos(uid) == [("asistente-b1", True)]


def test_t3_put_aal2_si_la_marca_falla_no_queda_fila(entorno_pg, monkeypatch) -> None:  # noqa: ANN001
    from app.liga import rutas_mcp_permisos as rutas
    from app.liga.db import db_usuario

    def sellar_roto(uid: str, client_id: str) -> None:  # noqa: ARG001
        raise RuntimeError("la marca no se pudo escribir")

    monkeypatch.setattr(rutas, "_sellar_confirmacion", sellar_roto)
    uid = entorno_pg.usuario()
    gen = db_usuario(_ident(uid, "aal2"))
    db = next(gen)
    cuerpo = rutas.McpPermisoIn(borradores=False)
    with pytest.raises(RuntimeError, match="marca"):
        rutas.guardar_permiso_mcp("asistente-t3", cuerpo, _ident(uid, "aal2"), db)
    try:
        gen.close()
    except Exception:  # noqa: BLE001 — el teardown no debe resucitar la fila
        pass
    assert entorno_pg.permisos(uid) == []
