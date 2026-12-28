"""Identidad de la liga: verificación del JWT de Supabase y llave de admin (rol en BD + 2FA).

La firma se prueba con una clave EC propia en lugar del JWKS real (sin red). La parte que consulta
la BD corre contra el Postgres de pruebas de la liga y se salta sin `LIGA_TEST_DATABASE_URL`.
"""

from __future__ import annotations

import asyncio
import os
import time
import uuid
from types import SimpleNamespace

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import HTTPException

from app import auth as auth_salas
from app import supabase_auth
from app.liga import auth
from app.liga import db as liga_db

EMISOR = "https://proyecto.supabase.co"
CLAVE = ec.generate_private_key(ec.SECP256R1())


class _JWKS:
    def get_signing_key_from_jwt(self, _token: str):  # noqa: ANN202
        return type("Clave", (), {"key": CLAVE.public_key()})()


@pytest.fixture(autouse=True)
def _proyecto(monkeypatch) -> None:  # noqa: ANN001
    monkeypatch.setattr(supabase_auth.settings, "supabase_url", EMISOR)
    monkeypatch.setattr(supabase_auth, "_cliente_jwks", lambda: _JWKS())


def _token(clave=CLAVE, alg: str = "ES256", **cambios) -> str:  # noqa: ANN001
    ahora = int(time.time())
    claims = {"sub": str(uuid.uuid4()), "aud": "authenticated", "role": "authenticated",
              "iss": EMISOR + "/auth/v1", "exp": ahora + 3600, "iat": ahora, "aal": "aal1"}
    claims.update(cambios)
    claims = {k: v for k, v in claims.items() if v is not None}
    return jwt.encode(claims, clave, algorithm=alg)


def _codigo(token: str) -> int:
    with pytest.raises(HTTPException) as e:
        auth.verificar(token)
    return e.value.status_code


def test_un_token_bueno_da_su_identidad() -> None:
    uid = str(uuid.uuid4())
    ident = auth.verificar(_token(sub=uid, aal="aal2"))
    assert (ident.uid, ident.aal, ident.claims["sub"]) == (uid, "aal2", uid)


def test_caducado_audiencia_emisor_o_rol_ajenos_no_valen() -> None:
    assert _codigo(_token(exp=int(time.time()) - 120)) == 401
    assert _codigo(_token(aud="otra")) == 401
    assert _codigo(_token(iss="https://otro.supabase.co/auth/v1")) == 401
    assert _codigo(_token(role="anon")) == 401
    assert _codigo(_token(sub=None)) == 401


def test_la_firma_tiene_que_ser_la_del_proyecto() -> None:
    assert _codigo(_token(clave=ec.generate_private_key(ec.SECP256R1()))) == 401
    # Confusión de algoritmo: un HS256 no entra aunque traiga claims perfectos.
    assert _codigo(_token(clave="secreto-cualquiera-de-32-bytes!!", alg="HS256")) == 401
    assert _codigo("no.es.jwt") == 401


def test_sin_proyecto_configurado_no_hay_cuentas(monkeypatch) -> None:  # noqa: ANN001
    monkeypatch.setattr(supabase_auth.settings, "supabase_url", "")
    assert _codigo(_token()) == 503


def test_sin_cabecera_es_anonimo_y_con_token_malo_401() -> None:
    assert auth.identidad_opcional("") is None
    with pytest.raises(HTTPException) as e:
        auth.require_usuario(None)
    assert e.value.status_code == 401
    with pytest.raises(HTTPException) as e:
        auth.identidad_opcional("Bearer basura.basura.basura")
    assert e.value.status_code == 401


def test_las_salas_abren_con_la_sesion_de_admin_y_con_nada_mas(monkeypatch) -> None:  # noqa: ANN001
    vistos = []
    monkeypatch.setattr(auth_salas, "comprobar_admin",
                        lambda ident, db=None: vistos.append(ident.uid))
    uid = str(uuid.uuid4())
    asyncio.run(auth_salas.require_auth(f"Bearer {_token(sub=uid, aal='aal2')}"))
    assert vistos == [uid]
    # El token de la antigua contraseña (`ts.firma`) ya no abre nada.
    with pytest.raises(HTTPException) as e:
        asyncio.run(auth_salas.require_auth("Bearer 1790000000.abcdef0123456789"))
    assert e.value.status_code == 401


def test_quien_no_es_admin_no_entra_a_las_salas(monkeypatch) -> None:  # noqa: ANN001
    def no_admin(_ident):  # noqa: ANN001, ANN202
        raise HTTPException(404, "Not Found")

    monkeypatch.setattr(auth_salas, "comprobar_admin", no_admin)
    with pytest.raises(HTTPException) as e:
        asyncio.run(auth_salas.require_auth(f"Bearer {_token()}"))
    assert e.value.status_code == 404
    assert auth_salas.auth_optional(f"Bearer {_token()}") is False


def test_token_de_cliente_oauth_solo_puede_leer_liga_mcp(monkeypatch) -> None:  # noqa: ANN001
    from fastapi import Depends, FastAPI
    from fastapi.testclient import TestClient

    from app.agente import api as agente_api

    monkeypatch.setattr(auth, "comprobar_admin", lambda ident, db=None: ident)
    monkeypatch.setattr(auth_salas, "comprobar_admin", lambda ident, db=None: ident)

    app = FastAPI()

    @app.get("/liga/yo")
    def yo(ident: auth.Identidad = Depends(auth.require_usuario)) -> dict:
        return {"uid": ident.uid}

    @app.post("/liga/estrategias")
    def crear(ident: auth.Identidad = Depends(auth.require_usuario)) -> dict:
        return {"uid": ident.uid}

    @app.delete("/liga/yo")
    def borrar(ident: auth.Identidad = Depends(auth.require_usuario)) -> dict:
        return {"uid": ident.uid}

    @app.get("/liga/admin/panel")
    def admin_panel(ident: auth.Identidad = Depends(auth.require_admin)) -> dict:
        return {"uid": ident.uid}

    @app.get("/liga/publico/clasificacion")
    def publica(ident: auth.Identidad | None = Depends(auth.identidad_opcional)) -> dict:
        return {"uid": ident.uid if ident else None}

    @app.get("/liga/mcp-otro")
    def prefijo_parecido(ident: auth.Identidad = Depends(auth.require_usuario)) -> dict:
        return {"uid": ident.uid}

    @app.get("/liga/mcp/cualquiera")
    @app.head("/liga/mcp/cualquiera")
    def mcp_lectura(ident: auth.Identidad = Depends(auth.require_usuario)) -> dict:
        return {"uid": ident.uid}

    @app.post("/liga/mcp/cualquiera")
    def mcp_escritura(ident: auth.Identidad = Depends(auth.require_usuario)) -> dict:
        return {"uid": ident.uid}

    @app.post("/liga/mcp/borradores")
    @app.patch("/liga/mcp/borradores")
    @app.delete("/liga/mcp/borradores")
    def mcp_borradores(ident: auth.Identidad = Depends(auth.require_usuario)) -> dict:
        return {"uid": ident.uid}

    @app.post("/liga/mcp/borradores/otro")
    def mcp_borradores_subruta(ident: auth.Identidad = Depends(auth.require_usuario)) -> dict:
        return {"uid": ident.uid}

    @app.get("/liga/mcp-permisos")
    def mcp_permisos_lista(ident: auth.Identidad = Depends(auth.require_usuario)) -> dict:
        return {"uid": ident.uid}

    @app.put("/liga/mcp-permisos/{client_id}")
    @app.delete("/liga/mcp-permisos/{client_id}")
    def mcp_permisos_item(
        client_id: str, ident: auth.Identidad = Depends(auth.require_usuario),
    ) -> dict:
        return {"uid": ident.uid, "client_id": client_id}

    @app.post("/liga/estrategias/{eid}/apuntar")
    @app.patch("/liga/estrategias/{eid}")
    @app.delete("/liga/estrategias/{eid}")
    def estrategia_mutacion(
        eid: str, ident: auth.Identidad = Depends(auth.require_usuario),
    ) -> dict:
        return {"uid": ident.uid, "eid": eid}

    def _sesion_falsa():  # la puerta corre en db_usuario; aquí se_fakea entera
        yield SimpleNamespace()

    app.dependency_overrides[liga_db.db_usuario] = _sesion_falsa
    cliente = TestClient(app)
    uid = str(uuid.uuid4())
    cab_normal = {"Authorization": f"Bearer {_token(sub=uid, aal='aal2')}"}
    cab_oauth = {"Authorization": f"Bearer {_token(sub=uid, aal='aal2', client_id='cli-123')}"}

    # Sesion de navegador sin client_id: funciona en todas las rutas como siempre.
    for metodo, ruta in (
        ("GET", "/liga/yo"),
        ("POST", "/liga/estrategias"),
        ("DELETE", "/liga/yo"),
        ("GET", "/liga/admin/panel"),
        ("GET", "/liga/publico/clasificacion"),
        ("GET", "/liga/mcp/cualquiera"),
        ("HEAD", "/liga/mcp/cualquiera"),
        ("GET", "/liga/mcp-permisos"),
        ("PUT", "/liga/mcp-permisos/cli-123"),
        ("DELETE", "/liga/mcp-permisos/cli-123"),
    ):
        assert cliente.request(metodo, ruta, headers=cab_normal).status_code == 200

    # Token de cliente OAuth: 403 fuera de GET/HEAD /liga/mcp/ y POST /liga/mcp/borradores.
    for metodo, ruta in (
        ("POST", "/liga/estrategias"),
        ("POST", "/liga/estrategias/abc/apuntar"),
        ("PATCH", "/liga/estrategias/abc"),
        ("DELETE", "/liga/estrategias/abc"),
        ("DELETE", "/liga/yo"),
        ("GET", "/liga/admin/panel"),
        ("GET", "/liga/yo"),
        ("GET", "/liga/publico/clasificacion"),
        ("GET", "/liga/mcp-otro"),
        ("GET", "/liga/mcp-permisos"),
        ("PUT", "/liga/mcp-permisos/cli-123"),
        ("DELETE", "/liga/mcp-permisos/cli-123"),
        ("POST", "/liga/mcp/cualquiera"),
        ("POST", "/liga/mcp/borradores/otro"),
        ("PATCH", "/liga/mcp/borradores"),
        ("DELETE", "/liga/mcp/borradores"),
    ):
        r = cliente.request(metodo, ruta, headers=cab_oauth)
        assert r.status_code == 403, f"Esperado 403 en {metodo} {ruta}, fue {r.status_code}"
        detalle = r.json()["detail"].lower()
        assert "client_id" not in detalle and "oauth" not in detalle

    # GET/HEAD bajo /liga/mcp/ y POST exacto a /liga/mcp/borradores si pasan.
    r_get = cliente.get("/liga/mcp/cualquiera", headers=cab_oauth)
    assert (r_get.status_code, r_get.json()["uid"]) == (200, uid)
    assert cliente.head("/liga/mcp/cualquiera", headers=cab_oauth).status_code == 200
    r_post = cliente.post("/liga/mcp/borradores", headers=cab_oauth)
    assert (r_post.status_code, r_post.json()["uid"]) == (200, uid)

    # Guardia `..` y modo fail-closed sin request siguen bloqueando tokens de cliente.
    ident_oauth = auth.Identidad(uid=uid, aal="aal2", claims={"sub": uid, "client_id": "cli-123"})
    req_traversal = type("Req", (), {
        "method": "GET", "url": type("Url", (), {"path": "/liga/mcp/../yo"})(),
    })()
    with pytest.raises(HTTPException) as e_trav:
        supabase_auth.rechazar_token_de_cliente(ident_oauth, req_traversal)
    assert e_trav.value.status_code == 403
    with pytest.raises(HTTPException) as e_sin_req:
        supabase_auth.rechazar_token_de_cliente(ident_oauth, None)
    assert e_sin_req.value.status_code == 403

    # Entradas fuera de la liga: salas y agente tambien rechazan tokens con client_id.
    with pytest.raises(HTTPException) as e_salas:
        asyncio.run(auth_salas.require_auth(cab_oauth["Authorization"]))
    assert e_salas.value.status_code == 403
    assert auth_salas.auth_optional(cab_oauth["Authorization"]) is False

    monkeypatch.setattr(agente_api.ajustes, "admin_ids", uid)
    assert agente_api.admin_agente(cab_normal["Authorization"]).uid == uid
    with pytest.raises(HTTPException) as e_agente:
        agente_api.admin_agente(cab_oauth["Authorization"])
    assert e_agente.value.status_code == 403


# ---- la llave de admin contra la BD --------------------------------------------------------------

URL = os.environ.get("LIGA_TEST_DATABASE_URL")


@pytest.fixture
def bd(monkeypatch):  # noqa: ANN001, ANN201
    if not URL:
        pytest.skip("Sin BD de pruebas de la liga (LIGA_TEST_DATABASE_URL)")
    psycopg = pytest.importorskip("psycopg")
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    import app.db as app_db
    from app.liga import db as liga_db

    motor = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1))
    fabrica = sessionmaker(bind=motor)
    monkeypatch.setattr(liga_db, "SessionLocal", fabrica)
    # Los servicios de sistema (p. ej. `limites`, plan §14) abren su sesión con
    # `app.db.SessionLocal` directamente (`fabrica_sistema`), no con la de `app.liga.db`.
    monkeypatch.setattr(app_db, "SessionLocal", fabrica)
    monkeypatch.setattr(app_db, "SessionLocalSistema", fabrica)
    cx = psycopg.connect(URL, autocommit=True)
    creados: list[uuid.UUID] = []

    def usuario(rol: str = "usuario") -> str:
        uid = uuid.uuid4()
        cx.execute("insert into auth.users (id, email, email_confirmed_at) values (%s, %s, now())",
                   (uid, f"{uid.hex[:12]}@prueba.local"))
        if rol != "usuario":
            cx.execute("insert into liga.roles_usuario (usuario_id, rol) values (%s, %s)",
                       (uid, rol))
        creados.append(uid)
        return str(uid)

    try:
        yield usuario
    finally:
        # `liga.auditoria` es de solo añadir (disparador `solo_anadir`): un cambio de alias deja
        # una fila que sobrevive a la baja del usuario (`actor_id` no lleva FK, plan §15).
        cx.execute("set session_replication_role = replica")
        for uid in creados:
            cx.execute("delete from liga.auditoria where actor_id = %s", (uid,))
        cx.execute("set session_replication_role = origin")
        for uid in creados:
            cx.execute("delete from auth.users where id = %s", (uid,))
        cx.close()
        motor.dispose()


def _ident(uid: str, aal: str) -> auth.Identidad:
    return auth.Identidad(uid=uid, aal=aal,
                          claims={"sub": uid, "role": "authenticated", "aal": aal})


def test_admin_con_2fa_entra_sin_2fa_403_y_el_resto_404(bd) -> None:  # noqa: ANN001
    admin, moderador, usuario = bd("admin"), bd("moderador"), bd()
    assert auth.comprobar_admin(_ident(admin, "aal2")).uid == admin
    for uid, aal, codigo in ((admin, "aal1", 403), (moderador, "aal2", 404),
                             (usuario, "aal2", 404)):
        with pytest.raises(HTTPException) as e:
            auth.comprobar_admin(_ident(uid, aal))
        assert e.value.status_code == codigo


def test_yo_dice_quien_eres_y_si_ves_el_panel(bd) -> None:  # noqa: ANN001
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from app.liga.rutas import router

    app = FastAPI()
    app.include_router(router)
    cliente = TestClient(app)
    admin, usuario = bd("admin"), bd()

    r = cliente.get("/liga/yo", headers={"Authorization": f"Bearer {_token(sub=usuario)}"})
    assert r.status_code == 200
    assert r.json() == {"alias": f"jugador_{usuario.replace('-', '')[:12]}", "plan": "gratis",
                        "puede_crear_liga": True, "pase_liga": False, "plan_pago": None,
                        "plan_pago_hasta": None, "roles": ["usuario"],
                        "admin": False, "aal2": False, "idioma": None, "pendiente": True,
                        "avisos_correo": False, "correo_avisos": None, "edad_declarada": False}
    r = cliente.get("/liga/yo", headers={"Authorization": f"Bearer {_token(sub=admin)}"})
    assert (r.json()["admin"], r.json()["aal2"], r.json()["roles"]) == \
        (True, False, ["usuario", "admin"])
    assert (r.json()["plan"], r.json()["puede_crear_liga"]) == ("pro", True)
    assert cliente.get("/liga/yo").status_code == 401

    # Cambiar el alias: la BD decide formato, reservados y unicidad.
    cab = {"Authorization": f"Bearer {_token(sub=usuario)}"}
    nuevo = f"nuevo_{usuario[:6]}"
    r = cliente.patch("/liga/yo", json={"alias": f"  {nuevo.upper()} "}, headers=cab)
    assert (r.status_code, r.json()["alias"]) == (200, nuevo)
    assert cliente.patch("/liga/yo", json={"alias": "a b"}, headers=cab).status_code == 422
    assert cliente.patch("/liga/yo", json={"alias": "alpha"}, headers=cab).status_code == 422
    assert cliente.patch("/liga/yo", json={"alias": "admin"}, headers=cab).status_code == 422
    otro = bd()
    r = cliente.patch("/liga/yo", json={"alias": nuevo},
                      headers={"Authorization": f"Bearer {_token(sub=otro)}"})
    assert r.status_code == 409


def test_la_sesion_de_usuario_es_su_usuario_en_postgres(bd) -> None:  # noqa: ANN001
    from sqlalchemy import text

    from app.liga.db import sesion_como

    uid = bd()
    with sesion_como(_ident(uid, "aal1")) as db:
        assert db.execute(text("select current_user, auth.uid()::text")).one() == \
            ("authenticated", uid)
        assert db.execute(text("select count(*) from liga.roles_usuario")).scalar() == 1
    with sesion_como(None) as db:
        assert db.execute(text("select current_user")).scalar() == "anon"
