"""Ronda 8 en Postgres real: candado fuera del pool y procesos con pools de 1."""

from __future__ import annotations

import os

import pytest

URL = os.environ.get("LIGA_TEST_DATABASE_URL", "")
pytestmark = pytest.mark.skipif(not URL, reason="sin Postgres de prueba")

from sqlalchemy import create_engine, text  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402
from sqlalchemy.pool import QueuePool  # noqa: E402

from app.liga.procesos import comun  # noqa: E402


@pytest.fixture(scope="module")
def fabrica1():  # noqa: ANN201
    engine = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1),
                           poolclass=QueuePool, pool_size=1, max_overflow=0, pool_timeout=2)
    yield sessionmaker(bind=engine)
    engine.dispose()


def test_candado_no_consume_el_pool_de_sistema(fabrica1, monkeypatch) -> None:  # noqa: ANN001
    """Con el pool de sistema en 1, el candado mas su sesion de trabajo caben a la vez."""
    with comun.candado("diario", fabrica1):
        with comun.sesion(fabrica1) as db:
            assert db.execute(text("select 1")).scalar() == 1


def test_candado_ocupado_en_otra_instancia(fabrica1, monkeypatch) -> None:  # noqa: ANN001
    """El bloqueo dedicado de verdad bloquea: otro candado con el mismo nombre no entra."""
    from app.liga.procesos.comun import ProcesoOcupado

    with comun.candado("premio", fabrica1):
        with pytest.raises(ProcesoOcupado):
            with comun.candado("premio", fabrica1):
                pass


def test_diario_en_pool_de_sistema_1(fabrica1, monkeypatch) -> None:  # noqa: ANN001
    """El diario entero (liga + catalogo) corre con una sola conexion de sistema."""

    from app import precios
    from app.liga.procesos import diario

    monkeypatch.setattr(diario.omega, "capturar_alertas", lambda db: 0)
    monkeypatch.setattr(precios, "descargar", lambda tickers, desde, hilos=None: {})
    db = fabrica1()
    try:
        db.execute(text(
            "insert into liga.temporadas (id, nombre, cuenta, n_jornadas, estado) "
            "overriding system value "
            "values (991, 'R8', true, 1, 'en_juego') on conflict (id) do nothing"))
        db.execute(text(
            "insert into liga.jornadas (id, temporada_id, numero, dia_base, dia_inicio, "
            "dia_fin, cierre_inscripcion, estado) overriding system value "
            "values (991001, 991, 1, '2026-12-14', '2026-12-18', '2026-12-18', "
            "'2026-12-14T21:00:00Z', 'formada') on conflict (id) do nothing"))
        db.commit()
    finally:
        db.close()
    try:
        resultado = diario.ejecutar(fabrica1)
        assert resultado["catalogo"] is not None
    finally:
        db = fabrica1()
        try:
            db.execute(text("delete from liga.jornadas where id = 991001"))
            db.execute(text("delete from liga.temporadas where id = 991"))
            db.commit()
        finally:
            db.close()


def test_todos_los_candados_caben_en_el_pool_1(fabrica1, monkeypatch) -> None:  # noqa: ANN001
    """Cada proceso (y el anidado dividendo→cerrar) con su sesion de trabajo en pool de 1."""
    for nombre in comun.PROCESOS:
        with comun.candado(nombre, fabrica1), comun.sesion(fabrica1) as db:
            assert db.execute(text("select 1")).scalar() == 1
    with comun.candado("dividendo", fabrica1), comun.candado("cerrar", fabrica1), \
            comun.sesion(fabrica1) as db:
        assert db.execute(text("select 1")).scalar() == 1


@pytest.fixture
def api_admin(monkeypatch):  # noqa: ANN001, ANN202
    import time
    import uuid

    import jwt
    import psycopg
    from cryptography.hazmat.primitives.asymmetric import ec
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.pool import QueuePool

    import app.db as app_db
    from app import supabase_auth
    from app.liga import db as liga_db
    from app.liga.rutas_admin import router as router_admin

    clave = ec.generate_private_key(ec.SECP256R1())

    class _JWKS:
        def get_signing_key_from_jwt(self, _token):  # noqa: ANN001, ANN202
            return type("Clave", (), {"key": clave.public_key()})()

    monkeypatch.setattr(supabase_auth.settings, "supabase_url", "https://proyecto.supabase.co")
    monkeypatch.setattr(supabase_auth, "_cliente_jwks", lambda: _JWKS())
    u = URL.replace("postgresql://", "postgresql+psycopg://", 1)
    motor_u = create_engine(u, poolclass=QueuePool, pool_size=1, max_overflow=0, pool_timeout=2)
    motor_s = create_engine(u, poolclass=QueuePool, pool_size=1, max_overflow=0, pool_timeout=2)
    monkeypatch.setattr(liga_db, "SessionLocal", sessionmaker(bind=motor_u))
    monkeypatch.setattr(app_db, "SessionLocal", sessionmaker(bind=motor_u))
    monkeypatch.setattr(app_db, "SessionLocalSistema", sessionmaker(bind=motor_s))

    def cab(uid: str) -> dict:
        ahora = int(time.time())
        token = jwt.encode(
            {"sub": uid, "aud": "authenticated", "role": "authenticated",
             "iss": "https://proyecto.supabase.co/auth/v1", "exp": ahora + 3600,
             "iat": ahora, "aal": "aal2"}, clave, algorithm="ES256")
        return {"Authorization": f"Bearer {token}"}

    cx = psycopg.connect(URL, autocommit=True)
    uid = uuid.uuid4()
    cx.execute("insert into auth.users (id, email, email_confirmed_at) values (%s, %s, now())",
               (uid, f"{uid.hex[:12]}@ronda8.local"))
    cx.execute("insert into liga.roles_usuario (usuario_id, rol) values (%s, 'admin')", (uid,))
    cx.execute(
        "insert into liga.temporadas (id, nombre, cuenta, n_jornadas, estado) "
        "overriding system value values (991, 'R8adm', true, 1, 'en_juego') "
        "on conflict (id) do nothing")
    cx.execute(
        "insert into liga.jornadas (id, temporada_id, numero, dia_base, dia_inicio, dia_fin, "
        "cierre_inscripcion, estado) overriding system value "
        "values (991001, 991, 1, '2026-12-14', '2026-12-18', '2026-12-18', "
        "'2026-12-14T21:00:00Z', 'formada') on conflict (id) do nothing")
    app = FastAPI()
    app.include_router(router_admin)
    yield TestClient(app), cab(str(uid))
    cx.execute("delete from liga.jornadas where id = 991001")
    cx.execute("delete from liga.temporadas where id = 991")
    cx.execute("delete from liga.roles_usuario where usuario_id = %s", (uid,))
    cx.execute("delete from auth.users where id = %s", (uid,))
    cx.close()
    motor_u.dispose()
    motor_s.dispose()


def test_rutas_admin_con_sesion_real_y_pools_1(api_admin) -> None:  # noqa: ANN001
    """require_admin reutiliza la sesion de la peticion: con pool de usuario 1 no hay segunda."""
    cliente, cab = api_admin
    for ruta in ("/liga/admin/procesos/estado", "/liga/admin/procesos/diario/estado",
                 "/liga/admin/procesos/foto/estado?jornada_id=991001",
                 "/liga/admin/procesos/cerrar/estado?jornada_id=991001",
                 "/liga/admin/procesos/premio/estado",
                 "/liga/admin/procesos/temporadas/estado",
                 "/liga/admin/procesos/formar/estado?jornada_id=991001"):
        r = cliente.get(ruta, headers=cab)
        assert r.status_code == 200, (ruta, r.text[:200])
