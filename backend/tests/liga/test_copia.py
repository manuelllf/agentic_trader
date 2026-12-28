"""Copia y restauración del esquema `liga` (plan §8.5): vuelca la BD de pruebas con filas
sembradas, restaura en una BD nueva del mismo servidor de pruebas y compara filas por tabla.
Nunca toca producción: la BD nueva se crea con un nombre propio y se borra al final.

El destino se monta con `esquema_ci.sql`: repetir `sql/liga` desde cero no es posible porque hay
migraciones de datos (050) que exigen filas de producción."""

from __future__ import annotations

import os
import uuid
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

import pytest

psycopg = pytest.importorskip("psycopg")

from app.liga import copia  # noqa: E402
from app.liga.copia import TABLAS  # noqa: E402

URL = os.environ.get("LIGA_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")
ESQUEMA = Path(__file__).resolve().parents[1] / "esquema_ci.sql"


def _url_con_bd(url: str, nombre_bd: str) -> str:
    partes = urlsplit(url)
    return urlunsplit((partes.scheme, partes.netloc, f"/{nombre_bd}", partes.query, ""))


@pytest.fixture
def bd_destino():  # noqa: ANN201
    """Base vacía con el esquema completo (los roles ya existen en el servidor)."""
    nombre = f"liga_restore_test_{uuid.uuid4().hex[:8]}"
    with psycopg.connect(URL, autocommit=True) as cx:
        cx.execute(f'create database "{nombre}"')
    try:
        url = _url_con_bd(URL, nombre)
        with psycopg.connect(url, autocommit=True) as cx:
            cx.execute(ESQUEMA.read_text(encoding="utf-8"))
        yield url
    finally:
        with psycopg.connect(URL, autocommit=True) as cx:
            cx.execute(f'drop database if exists "{nombre}" with (force)')


@pytest.fixture
def bd_origen(monkeypatch):  # noqa: ANN001, ANN201
    """Filas de prueba en la BD de pruebas ya provisionada (schema `liga` completo, `auth` con
    su stub): se limpian al final, nunca se deja nada."""
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    import app.db as app_db

    motor = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1))
    monkeypatch.setattr(app_db, "SessionLocal", sessionmaker(bind=motor))
    monkeypatch.setattr(app_db, "SessionLocalSistema", sessionmaker(bind=motor))

    cx = psycopg.connect(URL, autocommit=True)
    uid = uuid.uuid4()
    cx.execute("insert into auth.users (id, email, email_confirmed_at) values (%s, %s, now())",
              (uid, f"{uid.hex[:12]}@prueba.local"))
    # El disparador `liga_alta_usuario` ya crea el perfil (y el rol) al insertar en `auth.users`.
    try:
        yield cx, uid
    finally:
        cx.execute("delete from liga.perfiles where id = %s", (uid,))
        cx.execute("delete from auth.users where id = %s", (uid,))
        cx.close()
        motor.dispose()


def test_copia_restaura_con_las_mismas_filas_por_tabla(
    bd_origen, bd_destino, tmp_path,  # noqa: ANN001
) -> None:
    cx_origen, uid = bd_origen

    # Contadas ANTES de generar la copia: `copia.generar` audita su propia descarga en
    # `liga.auditoria` al terminar, así que esa fila nunca sale en el propio volcado.
    filas_origen = {t: cx_origen.execute(f"select count(*) from liga.{t}").fetchone()[0]  # noqa: S608
                    for t in TABLAS}

    contenido = copia.generar(actor=None)
    archivo = tmp_path / "copia.tar.gz"
    archivo.write_bytes(contenido)

    from scripts.restaurar_liga import restaurar
    restaurar(archivo, bd_destino)

    with psycopg.connect(bd_destino) as cx_nueva:
        for tabla in TABLAS:
            n = cx_nueva.execute(f"select count(*) from liga.{tabla}").fetchone()[0]  # noqa: S608
            assert n == filas_origen[tabla], f"{tabla}: {n} != {filas_origen[tabla]}"
