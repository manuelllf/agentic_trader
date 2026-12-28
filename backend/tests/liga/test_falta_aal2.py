"""E4: quien tiene factor verificado saluda siempre con el segundo paso (`require_usuario`).

Contra el Postgres de pruebas (se salta sin `LIGA_TEST_DATABASE_URL`) y con la verificación
del JWT simulada como en `test_recuperacion_2fa`: el token se firma con una clave propia y
nunca sale a la red. El estado del factor se lee en la BD en cada petición (`liga.falta_aal2()`),
nunca del token.
"""

from __future__ import annotations

import os
import time
import uuid
from pathlib import Path
from types import SimpleNamespace

import pytest

URL = os.environ.get("LIGA_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")

EMISOR = "https://proyecto.supabase.co"
SQL_097 = Path(__file__).resolve().parents[2] / "sql" / "liga" / "097_falta_aal2.sql"


@pytest.fixture
def api(monkeypatch):  # noqa: ANN001, ANN201
    psycopg = pytest.importorskip("psycopg")
    import jwt
    from cryptography.hazmat.primitives.asymmetric import ec
    from fastapi import Depends, FastAPI
    from fastapi.testclient import TestClient
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    import app.db as app_db
    from app import supabase_auth
    from app.config import settings
    from app.liga import auth as liga_auth
    from app.liga import db as liga_db
    from app.liga.rutas_recuperacion import require_aal1

    clave = ec.generate_private_key(ec.SECP256R1())

    class _JWKS:
        def get_signing_key_from_jwt(self, _token):  # noqa: ANN001, ANN202
            return type("Clave", (), {"key": clave.public_key()})()

    monkeypatch.setattr(settings, "supabase_url", EMISOR)
    monkeypatch.setattr(supabase_auth.settings, "supabase_url", EMISOR)
    monkeypatch.setattr(supabase_auth, "_cliente_jwks", lambda: _JWKS())

    motor = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1))
    fabrica_sesion = sessionmaker(bind=motor)
    monkeypatch.setattr(liga_db, "SessionLocal", fabrica_sesion)
    monkeypatch.setattr(app_db, "SessionLocal", fabrica_sesion)
    monkeypatch.setattr(app_db, "SessionLocalSistema", fabrica_sesion)

    app = FastAPI()

    @app.get("/liga/yo")
    def yo(ident: liga_auth.Identidad = Depends(liga_auth.require_usuario)) -> dict:
        return {"ok": True}

    @app.delete("/liga/yo")
    def borrar(ident: liga_auth.Identidad = Depends(liga_auth.require_usuario)) -> dict:
        return {"ok": True}

    @app.get("/liga/mcp/cualquiera")
    def mcp(ident: liga_auth.Identidad = Depends(liga_auth.require_usuario)) -> dict:
        return {"ok": True}

    @app.get("/liga/yo/con_sesion")
    def yo_con_sesion(db=Depends(liga_db.db_usuario)) -> dict:  # noqa: ANN001
        return {"ok": True}

    @app.get("/liga/publico/portada")
    def publica(ident: liga_auth.Identidad | None = Depends(
        liga_auth.identidad_opcional)) -> dict:
        return {"ok": True}

    @app.post("/liga/recuperacion/solicitar")
    def solicitar(ident: liga_auth.Identidad = Depends(require_aal1)) -> dict:
        return {"ok": True}

    def token(uid: str, aal: str = "aal1", extra: dict | None = None) -> str:
        ahora = int(time.time())
        claims = {"sub": uid, "aud": "authenticated", "role": "authenticated",
                  "iss": EMISOR + "/auth/v1", "exp": ahora + 3600, "iat": ahora, "aal": aal}
        claims.update(extra or {})
        return jwt.encode(claims, clave, algorithm="ES256")

    def cab(uid: str, aal: str = "aal1", extra: dict | None = None) -> dict:
        return {"Authorization": f"Bearer {token(uid, aal, extra)}"}

    def usuario(uid: str, factores: list[str]) -> None:
        with psycopg.connect(URL, autocommit=True) as cx:
            cx.execute("insert into auth.users (id, email, email_confirmed_at) "
                       "values (%s, %s, now())", (uid, f"{uid}@ejemplo.com"))
            for estado in factores:
                cx.execute(
                    "insert into auth.mfa_factors (id, user_id, factor_type, status, "
                    "created_at, updated_at) "
                    "values (gen_random_uuid(), %s, 'totp', %s, now(), now())",
                    (uid, estado))

    def permiso(uid: str, client_id: str, confirmado: bool) -> None:
        with psycopg.connect(URL, autocommit=True) as cx:
            cx.execute(
                "insert into liga.mcp_permisos (usuario_id, client_id, confirmado_aal2_en)"
                " values (%s, %s, CASE WHEN %s THEN now() END)"
                " on conflict (usuario_id, client_id) do update"
                " set confirmado_aal2_en = excluded.confirmado_aal2_en",
                (uid, client_id, confirmado))

    def sin_usuario(uid: str) -> None:
        with psycopg.connect(URL, autocommit=True) as cx:
            cx.execute("delete from auth.users where id = %s", (uid,))

    def cambia_factor(uid: str, estado: str | None) -> None:
        with psycopg.connect(URL, autocommit=True) as cx:
            cx.execute("delete from auth.mfa_factors where user_id = %s", (uid,))
            if estado:
                cx.execute(
                    "insert into auth.mfa_factors (id, user_id, factor_type, status, "
                    "created_at, updated_at) "
                    "values (gen_random_uuid(), %s, 'totp', %s, now(), now())",
                    (uid, estado))

    cliente = TestClient(app)
    yield SimpleNamespace(cliente=cliente, cab=cab, token=token, usuario=usuario,
                          sin_usuario=sin_usuario, cambia_factor=cambia_factor,
                          permiso=permiso, motor=motor, fabrica=fabrica_sesion)
    motor.dispose()


def test_sin_factor_no_cambia_nada(api) -> None:  # noqa: ANN001
    uid = str(uuid.uuid4())
    api.usuario(uid, [])
    try:
        r = api.cliente.get("/liga/yo", headers=api.cab(uid, "aal1"))
        assert r.status_code == 200
        r = api.cliente.delete("/liga/yo", headers=api.cab(uid, "aal1"))
        assert r.status_code == 200
    finally:
        api.sin_usuario(uid)


def test_con_factor_y_solo_contrasena_choca_con_codigo_propio(api) -> None:  # noqa: ANN001
    uid = str(uuid.uuid4())
    api.usuario(uid, ["verified"])
    try:
        for metodo, ruta in (("GET", "/liga/yo"), ("DELETE", "/liga/yo")):
            r = api.cliente.request(metodo, ruta, headers=api.cab(uid, "aal1"))
            assert r.status_code == 403, ruta
            assert r.json()["detail"].startswith("falta_aal2")
        # Con el segundo paso superado entra como siempre.
        assert api.cliente.get("/liga/yo", headers=api.cab(uid, "aal2")).status_code == 200
        assert api.cliente.delete("/liga/yo", headers=api.cab(uid, "aal2")).status_code == 200
    finally:
        api.sin_usuario(uid)


def test_factor_sin_verificar_no_exige(api) -> None:  # noqa: ANN001
    uid = str(uuid.uuid4())
    api.usuario(uid, ["unverified"])
    try:
        assert api.cliente.get("/liga/yo", headers=api.cab(uid, "aal1")).status_code == 200
    finally:
        api.sin_usuario(uid)


def test_el_estado_del_factor_se_lee_fresco_en_cada_peticion(api) -> None:  # noqa: ANN001
    """Activado en otro dispositivo o quitado por la recuperación: la siguiente petición
    ya lo ve, sin esperar refrescos del token."""
    uid = str(uuid.uuid4())
    api.usuario(uid, [])
    try:
        cab = api.cab(uid, "aal1")
        assert api.cliente.get("/liga/yo", headers=cab).status_code == 200
        api.cambia_factor(uid, "verified")
        r = api.cliente.get("/liga/yo", headers=cab)
        assert r.status_code == 403 and r.json()["detail"].startswith("falta_aal2")
        api.cambia_factor(uid, None)
        assert api.cliente.get("/liga/yo", headers=cab).status_code == 200
    finally:
        api.sin_usuario(uid)


def test_las_publicas_y_la_recuperacion_no_quedan_bloqueadas(api) -> None:  # noqa: ANN001
    """Deliberadamente fuera de la puerta: las rutas públicas (con identidad opcional) y las
    de recuperación (puerta propia `require_aal1`, que existe para funcionar en aal1)."""
    uid = str(uuid.uuid4())
    api.usuario(uid, ["verified"])
    try:
        assert api.cliente.get("/liga/publico/portada",
                               headers=api.cab(uid, "aal1")).status_code == 200
        assert api.cliente.post("/liga/recuperacion/solicitar",
                                headers=api.cab(uid, "aal1")).status_code == 200
    finally:
        api.sin_usuario(uid)


def test_token_mcp_con_factor_solo_pasa_con_permiso_confirmado_en_aal2(api) -> None:
    """El token del asistente es siempre aal1: con factor, solo pasa si hay un permiso de
    esa persona para ese asistente confirmado desde una sesión aal2 (marca del servidor)."""
    uid = str(uuid.uuid4())
    api.usuario(uid, ["verified"])
    try:
        cab_mcp = {"client_id": "cli-1"}
        # Sin permiso sembrado: 403 con el mensaje propio para el asistente.
        r = api.cliente.get("/liga/mcp/cualquiera", headers=api.cab(uid, "aal1", cab_mcp))
        assert r.status_code == 403 and r.json()["detail"].startswith("falta_confirmar_aal2")
        # Permiso sin confirmar: igual.
        api.permiso(uid, "cli-1", confirmado=False)
        r = api.cliente.get("/liga/mcp/cualquiera", headers=api.cab(uid, "aal1", cab_mcp))
        assert r.status_code == 403 and r.json()["detail"].startswith("falta_confirmar_aal2")
        # Otro asistente no vale: la marca es por permiso y asistente.
        api.permiso(uid, "otro-cli", confirmado=True)
        r = api.cliente.get("/liga/mcp/cualquiera", headers=api.cab(uid, "aal1", cab_mcp))
        assert r.status_code == 403
        # Confirmado en aal2: pasa.
        api.permiso(uid, "cli-1", confirmado=True)
        assert api.cliente.get(
            "/liga/mcp/cualquiera", headers=api.cab(uid, "aal1", cab_mcp)).status_code == 200
        # Borrar el permiso borra la marca: vuelve el 403.
        with api.fabrica() as db:
            from sqlalchemy import text
            db.execute(text("delete from liga.mcp_permisos where usuario_id = :u "
                            "and client_id = 'cli-1'"), {"u": uid})
            db.commit()
        assert api.cliente.get(
            "/liga/mcp/cualquiera", headers=api.cab(uid, "aal1", cab_mcp)).status_code == 403
    finally:
        api.sin_usuario(uid)


def test_token_mcp_sin_factor_no_cambia(api) -> None:
    """Sin factor no se exige marca alguna al token del asistente."""
    uid = str(uuid.uuid4())
    api.usuario(uid, [])
    try:
        assert api.cliente.get(
            "/liga/mcp/cualquiera",
            headers=api.cab(uid, "aal1", {"client_id": "cli-1"})).status_code == 200
    finally:
        api.sin_usuario(uid)


def test_la_puerta_va_en_la_sesion_de_la_ruta_sin_abrir_otra(api, monkeypatch) -> None:
    """Coste por petición: la comprobación corre dentro de la sesión que la ruta ya abre
    (`db_usuario`), sin abrir una segunda sesión por petición."""
    from app.liga import db as liga_db

    uid = str(uuid.uuid4())
    api.usuario(uid, [])
    conteo = {"n": 0}
    real = api.fabrica

    def contando(*args, **kwargs):  # noqa: ANN001, ANN202
        conteo["n"] += 1
        return real(*args, **kwargs)

    monkeypatch.setattr(liga_db, "SessionLocal", contando)
    try:
        r = api.cliente.get("/liga/yo/con_sesion", headers=api.cab(uid, "aal1"))
        assert r.status_code == 200 and conteo["n"] == 1
        api.cambia_factor(uid, "verified")
        conteo["n"] = 0
        r = api.cliente.get("/liga/yo/con_sesion", headers=api.cab(uid, "aal1"))
        assert r.status_code == 403 and conteo["n"] == 1
    finally:
        api.sin_usuario(uid)


def test_si_no_se_puede_comprobar_no_pasa(api, monkeypatch) -> None:  # noqa: ANN001
    """Si la BD no responde al comprobar, se deniega con 503 y sin pedir el código (la persona puede
    no tener segundo factor)."""
    from app.liga import db as liga_db

    uid = str(uuid.uuid4())
    api.usuario(uid, ["verified"])
    try:
        def roto(_ident):  # noqa: ANN001, ANN202
            raise RuntimeError("BD caída")

        monkeypatch.setattr(liga_db, "sesion_como", roto)
        r = api.cliente.get("/liga/yo", headers=api.cab(uid, "aal1"))
        assert r.status_code == 503 and "code" not in r.json()
    finally:
        api.sin_usuario(uid)


def test_falta_aal2_en_sql(api) -> None:  # noqa: ANN001
    """La función de la migración 097, bajo una sesión como la del backend (`sesion_como`
    fija las claims del token y el rol authenticated)."""
    from sqlalchemy import text

    from app.liga.auth import Identidad
    from app.liga.db import sesion_como

    uid = str(uuid.uuid4())
    api.usuario(uid, ["verified"])

    def falta(aal: str) -> bool:
        ident = Identidad(uid=uid, aal=aal,
                          claims={"sub": uid, "aal": aal, "role": "authenticated"})
        with sesion_como(ident) as db:
            return bool(db.execute(text("select liga.falta_aal2()")).scalar())

    try:
        assert falta("aal1") is True
        assert falta("aal2") is False
        api.cambia_factor(uid, "unverified")
        assert falta("aal1") is False
    finally:
        api.sin_usuario(uid)


def test_la_migracion_097_se_aplica_sobre_si_misma_y_se_revierte(api) -> None:  # noqa: ANN001
    """Segura antes que el código: se puede aplicar dos veces (create or replace) y la
    reversión es soltar la función, sin tocar datos."""
    psycopg = pytest.importorskip("psycopg")
    sql = SQL_097.read_text(encoding="utf-8")
    with psycopg.connect(URL, autocommit=True) as cx:
        cx.execute(sql)
        cx.execute(sql)
        assert cx.execute("select liga.falta_aal2()").fetchone()[0] is False
        cx.execute("drop function liga.falta_aal2()")
        assert cx.execute(
            "select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace "
            "where n.nspname = 'liga' and p.proname = 'falta_aal2'").fetchone()[0] == 0
        cx.execute(sql)
        assert cx.execute("select liga.falta_aal2()").fetchone()[0] is False


def test_las_rutas_con_identidad_opcional_estan_declaradas() -> None:
    """Una ruta nueva con identidad opcional y datos de usuario no puede nacer sin declarar
    que queda fuera de la puerta aal2: si no está en la lista, este test cae."""
    from fastapi.routing import APIRoute

    from app.liga import db
    from app.liga.auth import identidad_opcional, require_usuario
    from app.liga.rutas import router
    from app.liga.rutas_recuperacion import require_aal1

    def _candidatas(ruta):  # noqa: ANN001, ANN202
        if isinstance(ruta, APIRoute):
            return [ruta]
        salida = []
        for candidata in ruta.effective_candidates():
            salida.extend(_candidatas(candidata) if hasattr(candidata, "effective_candidates")
                          else [candidata])
        return salida

    def _llamadas(dependant):  # noqa: ANN001, ANN202
        vistas = set()
        for dep in dependant.dependencies:
            vistas.add(dep.call)
            vistas |= _llamadas(dep)
        return vistas

    declaradas = {
        "/liga/errores", "/liga/publico/clasificacion", "/liga/publico/jornada/{jornada_id}",
        "/liga/publico/portada", "/liga/recuperacion/cancelar",
    }
    vistas = []
    for r in router.routes:
        vistas.extend(_candidatas(r))
    for ruta in vistas:
        if not isinstance(ruta, APIRoute):
            continue
        llamadas = _llamadas(ruta.dependant)
        if (identidad_opcional in llamadas and require_usuario not in llamadas
                and db.db_usuario not in llamadas):
            if require_aal1 in llamadas:
                continue  # la recuperación tiene su propia puerta en aal1, a propósito
            assert ruta.path in declaradas, (
                f"{ruta.path} usa identidad opcional sin la puerta aal2 ni estar declarada")


# ---- Recorrido real por app.main: el 403 lleva un código estable que nunca se traduce ----

def _respuesta_real(  # noqa: ANN001, ANN202
        api, uid: str, idioma: str, ruta: str = "/liga/yo", extra: dict | None = None) -> dict:
    """La respuesta tal cual la produce `app.main` (manejador y middleware de i18n incluidos):
    estado, cabeceras estables y cuerpo. Es la misma forma que genera la fixture compartida
    de web y app (`scripts/generar_fixture_aal2.py`)."""
    from fastapi.testclient import TestClient

    from app.main import app as app_real

    cabecera = api.cab(uid, "aal1", extra)
    cabecera["Accept-Language"] = idioma
    r = TestClient(app_real, raise_server_exceptions=False).get(ruta, headers=cabecera)
    return {
        "status": r.status_code,
        "headers": {
            "content-type": r.headers.get("content-type", ""),
            "content-language": r.headers.get("content-language", ""),
        },
        "body": r.json(),
    }


def test_app_main_403_lleva_codigo_estable_en_es_y_en(api) -> None:  # noqa: ANN001
    """Por la app real, el detalle se traduce pero el código `falta_aal2` viaja aparte y
    siempre igual: es lo que reconocen web y app sin mirar el texto."""
    uid = str(uuid.uuid4())
    api.usuario(uid, ["verified"])
    try:
        es = _respuesta_real(api, uid, "es-ES,es;q=0.9")
        assert es["status"] == 403
        assert es["body"] == {
            "code": "falta_aal2",
            "detail": "Falta el código de verificación en dos pasos.",
        }
        en = _respuesta_real(api, uid, "en-US,en;q=0.9")
        assert en["status"] == 403
        assert en["body"] == {
            "code": "falta_aal2",
            "detail": "The two-step verification code is missing.",
        }
        # El asistente MCP sin confirmar dice su propio código, también en los dos idiomas.
        mcp_es = _respuesta_real(api, uid, "es", "/liga/mcp/estrategias", {"client_id": "cli-x"})
        assert mcp_es["status"] == 403 and mcp_es["body"]["code"] == "falta_confirmar_aal2"
        assert mcp_es["body"]["detail"].startswith("Falta confirmar este asistente")
        mcp_en = _respuesta_real(api, uid, "en", "/liga/mcp/estrategias", {"client_id": "cli-x"})
        assert mcp_en["body"]["code"] == "falta_confirmar_aal2"
        assert mcp_en["body"]["detail"].startswith("This assistant still needs")
        # Sin factor no hay puerta: la petición sigue su curso (200, no 403).
        api.sin_usuario(uid)
        api.usuario(uid, [])
        assert _respuesta_real(api, uid, "es")["status"] == 200
    finally:
        api.sin_usuario(uid)


def test_fixture_compartida_falta_aal2_esta_al_dia(api) -> None:  # noqa: ANN001
    """La fixture que leen web y app es la respuesta real de `app.main`, regenerada aquí."""
    import importlib.util
    import json as _json

    ruta_script = Path(__file__).resolve().parents[2] / "scripts" / "generar_fixture_aal2.py"
    spec = importlib.util.spec_from_file_location("generar_fixture_aal2", ruta_script)
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    uid = str(uuid.uuid4())
    api.usuario(uid, ["verified"])
    try:
        esperado = {
            "es": _respuesta_real(api, uid, "es-ES,es;q=0.9"),
            "en": _respuesta_real(api, uid, "en-US,en;q=0.9"),
        }
    finally:
        api.sin_usuario(uid)
    guardado = _json.loads(modulo.RUTA_FIXTURE.read_text(encoding="utf-8"))
    assert guardado == esperado


def test_insert_directo_con_marca_lo_deniega_el_grant(api) -> None:  # noqa: ANN001
    """Como `authenticated` no se puede insertar la marca aal2 (grant por columnas de la
    097): ni puesta ni falsificada; el insert normal del consentimiento sí pasa."""
    from sqlalchemy import text as _text

    from app.liga.db import sesion_como
    from app.supabase_auth import Identidad

    uid = str(uuid.uuid4())
    api.usuario(uid, [])
    ident = Identidad(uid=uid, aal="aal1",
                      claims={"sub": uid, "aal": "aal1", "role": "authenticated"})
    try:
        with pytest.raises(Exception):  # noqa: B017, PT011 — permiso denegado de Postgres
            with sesion_como(ident) as db:
                db.execute(_text(
                    "insert into liga.mcp_permisos (usuario_id, client_id, borradores,"
                    " confirmado_aal2_en) values (auth.uid(), 'evil', false, now())"))
                db.commit()
        # El consentimiento normal (sin la marca) inserta como siempre.
        with sesion_como(ident) as db:
            db.execute(_text(
                "insert into liga.mcp_permisos (usuario_id, client_id, borradores)"
                " values (auth.uid(), 'normal', true)"))
            db.commit()
    finally:
        with sesion_como(ident) as db:
            db.execute(_text("delete from liga.mcp_permisos where usuario_id = auth.uid()"))
            db.commit()
        api.sin_usuario(uid)
