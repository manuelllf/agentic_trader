"""Viajes de red y seguridad del gancho `after_begin` con pipeline de psycopg 3.

Comprueba con un proxy TCP local el numero exacto de viajes de ida y vuelta contra Postgres
(se salta sin `LIGA_TEST_DATABASE_URL`), el orden garantizado entre `set_config` y
`liga.falta_aal2()`, la puerta MCP, los fallos cerrados (503) y el camino SQLite.
"""

from __future__ import annotations

import json
import os
import select
import socket
import threading
import time
import uuid
from types import SimpleNamespace
from urllib.parse import urlparse

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

URL = os.environ.get("LIGA_TEST_DATABASE_URL")


class _ProxyViajes:
    """Proxy TCP en 127.0.0.1 que cuenta ciclos C->S / S->C y captura lo enviado al servidor."""

    def __init__(self, host: str, port: int) -> None:
        self._dst = (host, port)
        self._stop = threading.Event()
        self._sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self._sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self._sock.bind(("127.0.0.1", 0))
        self.port = self._sock.getsockname()[1]
        self._sock.listen(16)
        self._sock.settimeout(0.1)
        self._lock = threading.Lock()
        self.reset()
        self._hilo = threading.Thread(target=self._aceptar, daemon=True)
        self._hilo.start()

    def reset(self) -> None:
        with self._lock:
            self.viajes = 0
            self.enviado: list[bytes] = []
            self._ultima_dir: str | None = None

    def snapshot(self) -> tuple[int, bytes]:
        with self._lock:
            return self.viajes, b"".join(self.enviado)

    def _aceptar(self) -> None:
        while not self._stop.is_set():
            try:
                cliente, _ = self._sock.accept()
            except TimeoutError:
                continue
            except OSError:
                break
            servidor = socket.create_connection(self._dst)
            threading.Thread(target=self._tuberia, args=(cliente, servidor), daemon=True).start()

    def _tuberia(self, cliente: socket.socket, servidor: socket.socket) -> None:
        cliente.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        servidor.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        try:
            while not self._stop.is_set():
                listos, _, _ = select.select([cliente, servidor], [], [], 0.1)
                for sock in listos:
                    datos = sock.recv(65536)
                    if not datos:
                        return
                    if sock is cliente:
                        direccion, destino = "C->S", servidor
                    else:
                        direccion, destino = "S->C", cliente
                    with self._lock:
                        if direccion == "C->S" and self._ultima_dir != "C->S":
                            self.viajes += 1
                        self._ultima_dir = direccion
                        if direccion == "C->S":
                            self.enviado.append(datos)
                    destino.sendall(datos)
        except OSError:
            pass
        finally:
            cliente.close()
            servidor.close()

    def close(self) -> None:
        self._stop.set()
        self._sock.close()
        self._hilo.join(timeout=1)


def _url_proxy(url: str, puerto: int) -> str:
    p = urlparse(url)
    cred = f"{p.username}:{p.password}@" if p.password else f"{p.username}@"
    return f"postgresql+psycopg://{cred}127.0.0.1:{puerto}{p.path}"


@pytest.fixture
def entorno_viajes(monkeypatch):  # noqa: ANN001, ANN201
    if not URL:
        pytest.skip("Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")
    psycopg = pytest.importorskip("psycopg")
    import app.db as app_db
    from app.liga import db as liga_db

    p = urlparse(URL)
    proxy = _ProxyViajes(p.hostname or "127.0.0.1", p.port or 5432)
    motor = create_engine(_url_proxy(URL, proxy.port), pool_size=1, max_overflow=0,
                          pool_pre_ping=False)
    fabrica = sessionmaker(bind=motor, autoflush=False, expire_on_commit=False)
    monkeypatch.setattr(liga_db, "SessionLocal", fabrica)
    monkeypatch.setattr(app_db, "SessionLocal", fabrica)
    monkeypatch.setattr(app_db, "SessionLocalSistema", fabrica)

    # Calentar el socket fisico para no contar el saludo TLS/startup en los viajes.
    with motor.connect() as cx:
        cx.execute(text("select 1")).scalar()
        cx.rollback()

    creados: list[str] = []

    def crear_usuario(con_factor: bool = False) -> str:
        uid = str(uuid.uuid4())
        with psycopg.connect(URL, autocommit=True) as cx:
            cx.execute("insert into auth.users (id, email, email_confirmed_at) "
                       "values (%s, %s, now())", (uid, f"{uid}@viajes.local"))
            if con_factor:
                cx.execute(
                    "insert into auth.mfa_factors (id, user_id, factor_type, status, "
                    "created_at, updated_at) values (gen_random_uuid(), %s, 'totp', "
                    "'verified', now(), now())", (uid,))
        creados.append(uid)
        return uid

    def poner_factor(uid: str, con_factor: bool) -> None:
        with psycopg.connect(URL, autocommit=True) as cx:
            cx.execute("delete from auth.mfa_factors where user_id = %s", (uid,))
            if con_factor:
                cx.execute(
                    "insert into auth.mfa_factors (id, user_id, factor_type, status, "
                    "created_at, updated_at) values (gen_random_uuid(), %s, 'totp', "
                    "'verified', now(), now())", (uid,))

    def poner_permiso_mcp(uid: str, client_id: str, confirmado: bool) -> None:
        with psycopg.connect(URL, autocommit=True) as cx:
            cx.execute(
                "insert into liga.mcp_permisos (usuario_id, client_id, confirmado_aal2_en)"
                " values (%s, %s, CASE WHEN %s THEN now() END)"
                " on conflict (usuario_id, client_id) do update"
                " set confirmado_aal2_en = excluded.confirmado_aal2_en",
                (uid, client_id, confirmado))

    try:
        yield SimpleNamespace(proxy=proxy, motor=motor, fabrica=fabrica,
                              usuario=crear_usuario, poner_factor=poner_factor,
                              permiso=poner_permiso_mcp, psycopg=psycopg)
    finally:
        with psycopg.connect(URL, autocommit=True) as cx:
            for uid in creados:
                cx.execute("delete from auth.users where id = %s", (uid,))
        motor.dispose()
        proxy.close()


def _ident(uid: str, aal: str = "aal1", extra: dict | None = None):
    from app.supabase_auth import Identidad

    claims = {"sub": uid, "role": "authenticated", "aal": aal}
    if extra:
        claims.update(extra)
    return Identidad(uid=uid, aal=aal, claims=claims)


def test_conteo_de_viajes_por_tipo_de_sesion(entorno_viajes) -> None:  # noqa: ANN001
    from app import db as app_db
    from app.liga import db as liga_db

    ev = entorno_viajes
    uid_sin = ev.usuario(con_factor=False)
    uid_con = ev.usuario(con_factor=True)

    # 1. Autenticada aal1 sin factor (con puerta) + 1 consulta + commit: 3 viajes.
    ev.proxy.reset()
    with liga_db.sesion_como(_ident(uid_sin, "aal1"), exigir_puerta=True) as db:
        assert db.execute(text("select 42 as marca_ruta")).scalar() == 42
    viajes, payload = ev.proxy.snapshot()
    assert viajes == 3
    assert b"falta_aal2" in payload and b"mcp_permisos" not in payload

    # 2. Autenticada aal1 con factor (rechazada antes de la ruta): 2 viajes (BEGIN+id+puerta, RB).
    ev.proxy.reset()
    with pytest.raises(HTTPException) as exc:
        with liga_db.sesion_como(_ident(uid_con, "aal1"), exigir_puerta=True) as db:
            db.execute(text("select 'NUNCA_DEBE_CORRER'")).scalar()
    assert exc.value.status_code == 403
    assert exc.value.detail.startswith("falta_aal2")
    viajes, payload = ev.proxy.snapshot()
    assert viajes == 2
    assert b"NUNCA_DEBE_CORRER" not in payload

    # 3. Autenticada aal2 (con puerta): 3 viajes y sin evaluar falta_aal2.
    ev.proxy.reset()
    with liga_db.sesion_como(_ident(uid_con, "aal2"), exigir_puerta=True) as db:
        assert db.execute(text("select current_role")).scalar() == "authenticated"
    viajes, payload = ev.proxy.snapshot()
    assert viajes == 3
    assert b"falta_aal2" not in payload

    # 4. Anonima: 3 viajes.
    ev.proxy.reset()
    with liga_db.sesion_como(None) as db:
        assert db.execute(text("select current_role, auth.uid()")).one() == ("anon", None)
    viajes, payload = ev.proxy.snapshot()
    assert viajes == 3
    assert b"falta_aal2" not in payload

    # 5. Sistema con app.actor: 3 viajes.
    token = app_db.set_actor(uid_sin)
    try:
        ev.proxy.reset()
        with ev.fabrica() as db:
            actor = db.execute(text("select current_setting('app.actor', true)")).scalar()
            assert actor == uid_sin
            db.commit()
        viajes, payload = ev.proxy.snapshot()
        assert viajes == 3
        assert b"app.actor" in payload
    finally:
        app_db.reset_actor(token)

    # 6. Sistema sin app.actor: 3 viajes (BEGIN, consulta, commit), sin set_config extra.
    ev.proxy.reset()
    with ev.fabrica() as db:
        assert db.execute(text("select 1")).scalar() == 1
        db.commit()
    viajes, payload = ev.proxy.snapshot()
    assert viajes == 3
    assert b"set_config" not in payload


def test_mcp_segunda_consulta_solo_si_falta_factor(entorno_viajes) -> None:  # noqa: ANN001
    from app.liga import db as liga_db

    ev = entorno_viajes
    uid_sin = ev.usuario(con_factor=False)
    uid_con = ev.usuario(con_factor=True)

    # Sin factor: la segunda consulta MCP no se ejecuta (3 viajes).
    ev.proxy.reset()
    with liga_db.sesion_como(_ident(uid_sin, "aal1", {"client_id": "cli-a"}),
                             exigir_puerta=True) as db:
        assert db.execute(text("select auth.uid()::text")).scalar() == uid_sin
    viajes, payload = ev.proxy.snapshot()
    assert viajes == 3
    assert b"mcp_permisos" not in payload

    # Con factor y sin confirmar: 403 falta_confirmar_aal2 antes de la consulta de ruta.
    ev.proxy.reset()
    with pytest.raises(HTTPException) as exc:
        with liga_db.sesion_como(_ident(uid_con, "aal1", {"client_id": "cli-a"}),
                                 exigir_puerta=True) as db:
            db.execute(text("select 'RUTA_MCP_BLOQUEADA'")).scalar()
    assert exc.value.status_code == 403
    assert exc.value.detail.startswith("falta_confirmar_aal2")
    viajes, payload = ev.proxy.snapshot()
    assert viajes == 3  # BEGIN+id+puerta, permiso MCP, ROLLBACK
    assert b"mcp_permisos" in payload
    assert b"RUTA_MCP_BLOQUEADA" not in payload

    # Con factor y confirmado en aal2: 4 viajes (BEGIN+id+puerta, permiso MCP, ruta, COMMIT).
    ev.permiso(uid_con, "cli-a", confirmado=True)
    ev.proxy.reset()
    with liga_db.sesion_como(_ident(uid_con, "aal1", {"client_id": "cli-a"}),
                             exigir_puerta=True) as db:
        assert db.execute(text("select auth.uid()::text")).scalar() == uid_con
    viajes, payload = ev.proxy.snapshot()
    assert viajes == 4
    assert b"mcp_permisos" in payload


def test_orden_garantizado_y_sin_fuga_entre_sesiones(entorno_viajes) -> None:  # noqa: ANN001
    from app.liga import db as liga_db

    ev = entorno_viajes
    uid_sin = ev.usuario(con_factor=False)
    uid_con = ev.usuario(con_factor=True)

    # Incluso si hubiera claims de sesion previos de otro usuario (sin factor / aal2),
    # el CASE fija las claims nuevas ANTES de evaluar liga.falta_aal2().
    claims_viejas = json.dumps({"sub": uid_sin, "role": "authenticated", "aal": "aal2"})
    with ev.motor.connect() as cx:
        cx.execute(text("select set_config('request.jwt.claims', :c, false)"),
                   {"c": claims_viejas})
        cx.commit()
    try:
        with pytest.raises(HTTPException) as exc:
            with liga_db.sesion_como(_ident(uid_con, "aal1"), exigir_puerta=True) as db:
                db.execute(text("select 'NO_CORRE'")).scalar()
        assert exc.value.status_code == 403
        assert exc.value.detail.startswith("falta_aal2")
    finally:
        with ev.motor.connect() as cx:
            cx.execute(text("reset request.jwt.claims"))
            cx.commit()

    # Claims con caracteres especiales (comillas, punto y coma, barras): viajan como parametro.
    extra = {"nota": "'; DROP TABLE auth.users; -- \\ \n é"}
    with liga_db.sesion_como(_ident(uid_sin, "aal1", extra), exigir_puerta=True) as db:
        guardadas = json.loads(
            db.execute(text("select current_setting('request.jwt.claims', true)")).scalar())
        assert guardadas["nota"] == extra["nota"]
        assert db.execute(text("select current_role")).scalar() == "authenticated"

    # Pool de 1 conexion: sin fuga entre usuario A, anon, error y usuario B.
    with liga_db.sesion_como(_ident(uid_sin, "aal1"), exigir_puerta=True) as db:
        assert db.execute(text("select auth.uid()::text")).scalar() == uid_sin
    with liga_db.sesion_como(None) as db:
        assert db.execute(text("select auth.uid(), current_role")).one() == (None, "anon")
    with pytest.raises(RuntimeError):
        with liga_db.sesion_como(_ident(uid_sin, "aal1"), exigir_puerta=True) as db:
            db.execute(text("select 1")).scalar()
            raise RuntimeError("fallo ruta")
    with liga_db.sesion_como(_ident(uid_con, "aal2"), exigir_puerta=True) as db:
        assert db.execute(text("select auth.uid()::text")).scalar() == uid_con


def test_tras_rollback_vuelve_identidad_y_puerta(entorno_viajes) -> None:  # noqa: ANN001
    from app.liga import db as liga_db

    ev = entorno_viajes
    uid = ev.usuario(con_factor=False)
    with liga_db.sesion_como(_ident(uid, "aal1"), exigir_puerta=True) as db:
        assert db.execute(text("select auth.uid()::text")).scalar() == uid
        db.rollback()
        # Si activa factor a mitad de la peticion, la siguiente transaccion ya le frena.
        ev.poner_factor(uid, True)
        with pytest.raises(HTTPException) as exc:
            db.execute(text("select 'TRAS_ROLLBACK'")).scalar()
        assert exc.value.status_code == 403
        assert exc.value.detail.startswith("falta_aal2")

    # Tras quitar el factor, el rollback conserva identidad y rol.
    ev.poner_factor(uid, False)
    with liga_db.sesion_como(_ident(uid, "aal1"), exigir_puerta=True) as db:
        assert db.execute(text("select auth.uid()::text")).scalar() == uid
        db.rollback()
        assert db.execute(text("select auth.uid()::text, current_role")).one() == (
            uid, "authenticated")


def test_error_en_puerta_da_503_y_no_rompe_el_pool(entorno_viajes, monkeypatch) -> None:
    from fastapi import Depends, FastAPI
    from fastapi.testclient import TestClient
    from psycopg import pq
    from sqlalchemy.exc import DBAPIError

    import app.db as app_db
    from app.liga import auth as liga_auth
    from app.liga import db as liga_db
    from app.supabase_auth import identidad_opcional

    ev = entorno_viajes
    uid = ev.usuario(con_factor=False)
    sql_pg_orig = app_db._SQL_IDENT_Y_PUERTA_PG  # noqa: SLF001
    sql_sa_orig = app_db._SQL_IDENT_Y_PUERTA_SA  # noqa: SLF001

    app = FastAPI()
    app.dependency_overrides[identidad_opcional] = lambda: _ident(uid, "aal1")

    @app.get("/priv")
    def priv(db=Depends(liga_db.db_usuario)) -> dict:  # noqa: ANN001
        return {"uid": db.execute(text("select auth.uid()::text")).scalar()}

    # 1. Error SQL dentro de la sentencia combinada -> 503 sin `code`, conexion reutilizable.
    sql_roto = (
        "select case when set_config('request.jwt.claims', %s, true) is not null "
        "and set_config('app.actor', %s, true) is not null then (1/0) = 0 end"
    )
    monkeypatch.setattr(app_db, "_SQL_IDENT_Y_PUERTA_PG", sql_roto)
    monkeypatch.setattr(
        app_db, "_SQL_IDENT_Y_PUERTA_SA",
        text("select case when :c is not null and :a is not null then (1/0) = 0 end"))
    with pytest.raises(DBAPIError) as exc:
        with liga_db.sesion_como(_ident(uid, "aal1"), exigir_puerta=True):
            pass
    assert "DivisionByZero" in type(exc.value.orig).__name__
    r = TestClient(app).get("/priv")
    assert r.status_code == 503 and "code" not in r.json()

    # 2. Respuesta NULL (no booleana) en la puerta -> falla cerrado con 503.
    monkeypatch.setattr(
        app_db, "_SQL_IDENT_Y_PUERTA_PG",
        "select case when set_config('request.jwt.claims', %s, true) is not null "
        "and set_config('app.actor', %s, true) is not null then null::boolean end")
    r = TestClient(app).get("/priv")
    assert r.status_code == 503 and "code" not in r.json()
    with pytest.raises(RuntimeError):
        liga_auth._exigir_segundo_paso(None, _ident(uid, "aal1"), falta=None)

    # 3. Restaurar SQL real: la misma conexion del pool sigue sana, sin pipeline ni autocommit.
    monkeypatch.setattr(app_db, "_SQL_IDENT_Y_PUERTA_PG", sql_pg_orig)
    monkeypatch.setattr(app_db, "_SQL_IDENT_Y_PUERTA_SA", sql_sa_orig)
    with liga_db.sesion_como(_ident(uid, "aal1"), exigir_puerta=True) as db:
        raw = db.connection().connection.driver_connection
        assert raw.autocommit is False
        assert raw.pgconn.pipeline_status == pq.PipelineStatus.OFF
        assert db.execute(text("select auth.uid()::text")).scalar() == uid


def test_conexion_muerta_en_pipeline_se_invalida_y_repone(entorno_viajes) -> None:  # noqa: ANN001
    from app.liga import db as liga_db

    ev = entorno_viajes
    uid = ev.usuario(con_factor=False)
    with liga_db.sesion_como(_ident(uid, "aal1"), exigir_puerta=True) as db:
        pid = db.execute(text("select pg_backend_pid()")).scalar()
    with ev.psycopg.connect(URL, autocommit=True) as cx:
        cx.execute("select pg_terminate_backend(%s)", (pid,))
    # Esperar un instante a que el backend cierre el socket.
    time.sleep(0.05)
    with pytest.raises(Exception):  # noqa: B017, PT011
        with liga_db.sesion_como(_ident(uid, "aal1"), exigir_puerta=True):
            pass
    # La conexion muerta se invalido; la siguiente peticion abre una nueva y funciona.
    with liga_db.sesion_como(_ident(uid, "aal1"), exigir_puerta=True) as db:
        assert db.execute(text("select auth.uid()::text")).scalar() == uid


def test_sqlite_no_ejecuta_set_config() -> None:
    import app.db as app_db  # noqa: F401 — asegura el gancho after_begin

    motor = create_engine("sqlite://")
    fabrica = sessionmaker(bind=motor)
    with fabrica() as db:
        db.info["ident"] = _ident(str(uuid.uuid4()), "aal1")
        db.info["ident_requerida"] = True
        db.info["exigir_puerta"] = True
        assert db.execute(text("select 1")).scalar() == 1
    with fabrica() as db:
        db.info["ident_requerida"] = True
        with pytest.raises(RuntimeError):
            db.execute(text("select 1")).scalar()
    motor.dispose()
