"""Recuperación 2FA por correo (E1): solicitar, cancelar, listo y ejecutar.

Contra el Postgres de pruebas (se salta sin `LIGA_TEST_DATABASE_URL`). La Admin API de Supabase
Auth y el envío de correos se simulan siempre: nunca salen a la red. El token claro solo debe
aparecer en el enlace del correo capturado, nunca en la BD ni en los logs.
"""

from __future__ import annotations

import os
import re
import threading
import time
import uuid
from types import SimpleNamespace

import pytest

URL = os.environ.get("LIGA_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")

EMISOR = "https://proyecto.supabase.co"
SECRET = "sb_secret_prueba_no_va_a_logs"


class AdminFalso:
    """Admin API de factores: lista y borra factores en memoria, con fallos programables."""

    def __init__(self) -> None:
        self.factores: list[dict] = []
        self.llamadas: list[tuple[str, str]] = []
        self.fallo_lista: int | None = None
        self.fallo_borra: dict[str, int] = {}

    def request(self, metodo: str, url: str, headers: dict, timeout: float):  # noqa: ANN001, ANN202
        assert headers.get("apikey") == SECRET
        self.llamadas.append((metodo, url))
        if metodo == "GET" and url.endswith("/factors"):
            if self.fallo_lista:
                return SimpleNamespace(status_code=self.fallo_lista, json=lambda: {})
            return SimpleNamespace(status_code=200, json=lambda: {"factors": list(self.factores)})
        if metodo == "DELETE":
            fid = url.rsplit("/", 1)[-1]
            if fid in self.fallo_borra:
                return SimpleNamespace(status_code=self.fallo_borra[fid], json=lambda: {})
            self.factores = [f for f in self.factores if f["id"] != fid]
            return SimpleNamespace(status_code=200, json=lambda: {})
        raise AssertionError(f"Llamada inesperada: {metodo} {url}")

    def borrados(self) -> list[str]:
        return [u.rsplit("/", 1)[-1] for m, u in self.llamadas if m == "DELETE"]


@pytest.fixture
def api(monkeypatch):  # noqa: ANN001, ANN201
    psycopg = pytest.importorskip("psycopg")
    import jwt
    from cryptography.hazmat.primitives.asymmetric import ec
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    import app.correo as correo
    import app.db as app_db
    from app import supabase_auth
    from app.config import settings
    from app.liga import db as liga_db
    from app.liga import recuperacion
    from app.liga.rutas import router

    clave = ec.generate_private_key(ec.SECP256R1())

    class _JWKS:
        def get_signing_key_from_jwt(self, _token):  # noqa: ANN001, ANN202
            return type("Clave", (), {"key": clave.public_key()})()

    monkeypatch.setattr(settings, "supabase_url", EMISOR)
    monkeypatch.setattr(settings, "supabase_secret_key", SECRET)
    monkeypatch.setattr(supabase_auth.settings, "supabase_url", EMISOR)
    monkeypatch.setattr(supabase_auth, "_cliente_jwks", lambda: _JWKS())

    admin = AdminFalso()
    monkeypatch.setattr(recuperacion.httpx, "request", admin.request)

    correos: list[dict] = []
    correo_ok = {"valor": True}

    def enviar_falso(destino: str, asunto: str, texto: str, html: str | None = None,
                     cabeceras: dict | None = None) -> bool:  # noqa: ARG001
        correos.append({"destino": destino, "asunto": asunto, "texto": texto})
        return correo_ok["valor"]

    monkeypatch.setattr(correo, "enviar", enviar_falso)

    motor = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1))
    fabrica_sesion = sessionmaker(bind=motor)
    monkeypatch.setattr(liga_db, "SessionLocal", fabrica_sesion)
    monkeypatch.setattr(app_db, "SessionLocal", fabrica_sesion)
    monkeypatch.setattr(app_db, "SessionLocalSistema", fabrica_sesion)

    def token(uid: str, aal: str = "aal1", extra: dict | None = None) -> str:
        ahora = int(time.time())
        claims = {"sub": uid, "aud": "authenticated", "role": "authenticated",
                  "iss": EMISOR + "/auth/v1", "exp": ahora + 3600, "iat": ahora, "aal": aal}
        claims.update(extra or {})
        return jwt.encode(claims, clave, algorithm="ES256")

    def cab(uid: str, aal: str = "aal1", extra: dict | None = None) -> dict:
        return {"Authorization": f"Bearer {token(uid, aal, extra)}"}

    app = FastAPI()
    app.include_router(router)
    cliente = TestClient(app)

    cx = psycopg.connect(URL, autocommit=True)
    creado: list[str] = []

    def usuario(alias: str, con_factor: bool = True, admin_rol: bool = False) -> str:
        uid = uuid.uuid4()
        cx.execute(
            "insert into auth.users (id, email, email_confirmed_at) values (%s, %s, now())",
            (uid, f"{uid.hex[:12]}@prueba.local"))
        creado.append(str(uid))
        with cx.transaction():
            cx.execute("select set_config('request.jwt.claim.sub', %s, true)", (str(uid),))
            cx.execute("update liga.perfiles set alias = %s where id = %s", (alias, uid))
        if admin_rol:
            cx.execute("insert into liga.roles_usuario (usuario_id, rol) values (%s, 'admin')",
                       (uid,))
        fid = str(uuid.uuid4())
        if con_factor:
            cx.execute(
                "insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, "
                "updated_at) values (%s, %s, 'totp', 'verified', now(), now())", (fid, uid))
            admin.factores.append({"id": fid, "status": "verified", "factor_type": "totp"})
        cx.execute(
            "insert into liga.mcp_permisos (usuario_id, client_id, borradores) "
            "values (%s, 'asistente-prueba', true)", (uid,))
        return str(uid)

    def filas(uid: str) -> list[dict]:
        import psycopg.rows
        cur = cx.cursor(row_factory=psycopg.rows.dict_row).execute(
            "select estado, creada_en, lista_en, token_cancel_hash, token_final_hash, "
            "token_final_caduca_en, aviso_listo_en, ejecutada_en, actualizado_en "
            "from liga.recuperaciones_2fa where usuario_id = %s order by creada_en", (uid,))
        return cur.fetchall()

    def token_de(correo_dict: dict) -> str:
        m = re.search(r"token=([A-Za-z0-9_-]+)", correo_dict["texto"])
        assert m, correo_dict["texto"]
        return m.group(1)

    try:
        yield (cliente, cab, usuario, filas, token_de, correos, correo_ok, admin, cx, app)
    finally:
        for uid in creado:
            cx.execute("delete from auth.users where id = %s", (uid,))
        cx.close()
        motor.dispose()


def _solicitar(cliente, cab, uid: str):  # noqa: ANN001, ANN202
    return cliente.post("/liga/recuperacion/solicitar", headers=cab(uid))


def _listo(api, uid: str) -> str:
    """Pasa la espera, corre el trabajo de listo y devuelve el token final del correo."""
    (_, _, _, filas, token_de, correos, _, _, cx, _) = api
    cx.execute("update liga.recuperaciones_2fa set lista_en = now() - interval '1 minute' "
               "where usuario_id = %s and estado = 'pendiente'", (uid,))
    from app.liga import recuperacion
    recuperacion.job_listo()
    marcados = [c for c in correos
                if "Ya puedes recuperar" in c["asunto"] or "recover your access" in c["asunto"]]
    assert marcados, correos
    assert filas(uid)[0]["aviso_listo_en"] is not None
    return token_de(marcados[-1])


def test_solicitar_crea_la_fila_a_tres_dias_y_manda_el_correo(api) -> None:
    (cliente, cab, usuario, filas, token_de, correos, _, _, _, _) = api
    uid = usuario("con_factor")
    r = _solicitar(cliente, cab, uid)
    assert r.status_code == 200, r.text
    f = filas(uid)
    assert len(f) == 1 and f[0]["estado"] == "pendiente"
    assert f[0]["lista_en"] is not None and f[0]["token_final_hash"] is None
    assert r.json()["lista_en"]
    assert len(correos) == 1
    # Botón y pie propios de seguridad (sin baja imposible).
    assert "Cancelar la solicitud" in correos[0]["texto"]
    # El enlace vive fuera de /cuenta/* (que abre la app instalada) y el token en el
    # fragmento: ni la app lo intercepta ni el navegador lo manda al servidor.
    assert "/recuperar-acceso#token=" in correos[0]["texto"]
    assert "/cuenta/verificacion/recuperar" not in correos[0]["texto"]
    assert "/en/cuenta" not in correos[0]["texto"]
    assert "Recibes este correo porque alguien pidió recuperar el acceso" in correos[0]["texto"]
    assert "dejar de recibirlos" not in correos[0]["texto"]
    token = token_de(correos[0])
    assert f[0]["token_cancel_hash"] != token and len(f[0]["token_cancel_hash"]) == 64


def test_solicitar_sin_factor_o_ya_en_aal2_da_409(api) -> None:
    (cliente, cab, usuario, filas, _, _, _, _, _, _) = api
    uid = usuario("sin_factor", con_factor=False)
    assert _solicitar(cliente, cab, uid).status_code == 409
    assert filas(uid) == []
    uid2 = usuario("ya_aal2")
    r = cliente.post("/liga/recuperacion/solicitar", headers=cab(uid2, "aal2"))
    assert r.status_code == 409
    assert filas(uid2) == []


def test_solicitar_admin_da_403(api) -> None:
    (cliente, cab, usuario, filas, _, _, _, _, _, _) = api
    uid = usuario("jefa_admin", admin_rol=True)
    assert _solicitar(cliente, cab, uid).status_code == 403
    assert filas(uid) == []


def test_segunda_pendiente_409_y_cancelar_no_agota(api) -> None:
    (cliente, cab, usuario, filas, token_de, correos, _, _, cx, _) = api
    uid = usuario("con_factor")
    assert _solicitar(cliente, cab, uid).status_code == 200
    segunda = _solicitar(cliente, cab, uid)
    assert segunda.status_code == 409
    # La fecha de vuelta viaja en el detalle para que la pantalla la enseñe.
    assert segunda.json()["detail"]["lista_en"] == filas(uid)[0]["lista_en"].isoformat()
    token = token_de(correos[-1])
    r = cliente.post("/liga/recuperacion/cancelar", json={"token": token})
    assert r.status_code == 200
    assert filas(uid)[0]["estado"] == "cancelada"
    assert filas(uid)[0]["token_cancel_hash"] is None
    assert len(correos) == 2  # solicitud + cancelada
    # Las canceladas no cuentan para el límite de 30 días: se puede volver a pedir.
    assert _solicitar(cliente, cab, uid).status_code == 200


def test_cancelar_token_malo_responde_igual_y_sin_efecto(api) -> None:
    (cliente, cab, usuario, filas, _, correos, _, _, _, _) = api
    uid = usuario("con_factor")
    assert _solicitar(cliente, cab, uid).status_code == 200
    n = len(correos)
    r = cliente.post("/liga/recuperacion/cancelar", json={"token": "inventado"})
    assert r.status_code == 200 and r.json() == {"ok": True}
    assert filas(uid)[0]["estado"] == "pendiente"
    assert len(correos) == n
    # Y sin token ni sesión, lo mismo.
    r2 = cliente.post("/liga/recuperacion/cancelar", json={})
    assert r2.status_code == 200 and r2.json() == {"ok": True}
    assert filas(uid)[0]["estado"] == "pendiente"


def test_limite_30_dias_y_limite_diario_de_correos(api) -> None:
    (cliente, cab, usuario, filas, _, _, _, _, cx, _) = api
    uid = usuario("con_factor")
    for _ in range(3):
        cx.execute("insert into liga.recuperaciones_2fa (usuario_id, estado) "
                   "values (%s, 'ejecutada')", (uid,))
    assert _solicitar(cliente, cab, uid).status_code == 429
    uid2 = usuario("lleno_hoy")
    for _ in range(5):
        cx.execute("insert into liga.recuperaciones_2fa (usuario_id, estado) "
                   "values (%s, 'cancelada')", (uid2,))
    assert _solicitar(cliente, cab, uid2).status_code == 429
    assert filas(uid2)[-1]["estado"] == "cancelada"


def test_ejecutar_antes_de_listo_no_toca_nada(api) -> None:
    (cliente, cab, usuario, filas, _, _, _, admin, cx, _) = api
    uid = usuario("con_factor")
    cx.execute("insert into liga.recuperaciones_2fa (usuario_id, estado, token_final_hash) "
               "values (%s, 'pendiente', %s)",
               (uid, __import__("hashlib").sha256(b"token-final").hexdigest()))
    r = cliente.post("/liga/recuperacion/ejecutar", json={"token": "token-final"},
                     headers=cab(uid))
    assert r.status_code == 403
    assert admin.borrados() == []
    assert cx.execute("select 1 from liga.mcp_permisos where usuario_id = %s", (uid,)).fetchone()
    assert filas(uid)[0]["estado"] == "pendiente"


def test_ejecutar_completo_y_reuso_falla(api) -> None:
    (cliente, cab, usuario, filas, _, correos, _, admin, cx, _) = api
    uid = usuario("con_factor")
    fid = admin.factores[-1]["id"]
    assert _solicitar(cliente, cab, uid).status_code == 200
    token = _listo(api, uid)
    r = cliente.post("/liga/recuperacion/ejecutar", json={"token": token}, headers=cab(uid))
    assert r.status_code == 200, r.text
    assert admin.borrados() == [fid]
    assert not cx.execute("select 1 from liga.mcp_permisos where usuario_id = %s",
                          (uid,)).fetchone()
    f = filas(uid)[0]
    assert f["estado"] == "ejecutada" and f["ejecutada_en"] is not None
    assert f["token_final_hash"] is None and f["token_cancel_hash"] is None
    assert any("Acceso recuperado" in c["asunto"] for c in correos)
    # Reusar el token ya no vale.
    r2 = cliente.post("/liga/recuperacion/ejecutar", json={"token": token}, headers=cab(uid))
    assert r2.status_code == 403


def test_ejecutar_token_ajeno_o_caducado_falla(api) -> None:
    (cliente, cab, usuario, filas, _, _, _, admin, cx, _) = api
    uid = usuario("duena")
    otra = usuario("otra_duena")
    assert _solicitar(cliente, cab, uid).status_code == 200
    token = _listo(api, uid)
    r = cliente.post("/liga/recuperacion/ejecutar", json={"token": token}, headers=cab(otra))
    assert r.status_code == 403
    cx.execute("update liga.recuperaciones_2fa "
               "set token_final_caduca_en = now() - interval '1 hour' "
               "where usuario_id = %s", (uid,))
    r2 = cliente.post("/liga/recuperacion/ejecutar", json={"token": token}, headers=cab(uid))
    assert r2.status_code == 403
    assert admin.borrados() == []
    assert filas(uid)[0]["estado"] == "pendiente"


def test_ejecutar_admin_a_ultima_hora_403(api) -> None:
    (cliente, cab, usuario, filas, _, _, _, admin, cx, _) = api
    uid = usuario("con_factor")
    assert _solicitar(cliente, cab, uid).status_code == 200
    token = _listo(api, uid)
    cx.execute("insert into liga.roles_usuario (usuario_id, rol) values (%s, 'admin')", (uid,))
    r = cliente.post("/liga/recuperacion/ejecutar", json={"token": token}, headers=cab(uid))
    assert r.status_code == 403
    assert admin.borrados() == []
    assert filas(uid)[0]["estado"] == "pendiente"


def test_ejecutar_fallo_al_listar_y_al_borrar_se_reintenta(api) -> None:
    (cliente, cab, usuario, filas, _, _, _, admin, cx, _) = api
    uid = usuario("con_factor")
    fid = admin.factores[-1]["id"]
    assert _solicitar(cliente, cab, uid).status_code == 200
    token = _listo(api, uid)
    admin.fallo_lista = 500
    r = cliente.post("/liga/recuperacion/ejecutar", json={"token": token}, headers=cab(uid))
    assert r.status_code == 502
    assert filas(uid)[0]["estado"] == "pendiente"
    assert cx.execute("select 1 from liga.mcp_permisos where usuario_id = %s",
                      (uid,)).fetchone()
    admin.fallo_lista = None
    admin.fallo_borra[fid] = 500
    r2 = cliente.post("/liga/recuperacion/ejecutar", json={"token": token}, headers=cab(uid))
    assert r2.status_code == 502
    assert filas(uid)[0]["estado"] == "pendiente"
    admin.fallo_borra.pop(fid)
    r3 = cliente.post("/liga/recuperacion/ejecutar", json={"token": token}, headers=cab(uid))
    assert r3.status_code == 200, r3.text
    assert filas(uid)[0]["estado"] == "ejecutada"


def test_ejecutar_borrado_404_cuenta_como_hecho(api) -> None:
    (cliente, cab, usuario, filas, _, _, _, admin, _, _) = api
    uid = usuario("con_factor")
    fid = admin.factores[-1]["id"]
    assert _solicitar(cliente, cab, uid).status_code == 200
    token = _listo(api, uid)
    admin.fallo_borra[fid] = 404
    r = cliente.post("/liga/recuperacion/ejecutar", json={"token": token}, headers=cab(uid))
    assert r.status_code == 200
    assert filas(uid)[0]["estado"] == "ejecutada"


def test_sin_clave_secreta_503_intacto(api, monkeypatch) -> None:
    (cliente, cab, usuario, filas, _, _, _, admin, _, _) = api
    from app.config import settings
    uid = usuario("con_factor")
    monkeypatch.setattr(settings, "supabase_secret_key", "")
    assert _solicitar(cliente, cab, uid).status_code == 503
    assert filas(uid) == []
    monkeypatch.setattr(settings, "supabase_secret_key", SECRET)
    assert _solicitar(cliente, cab, uid).status_code == 200
    token = _listo(api, uid)
    monkeypatch.setattr(settings, "supabase_secret_key", "")
    r = cliente.post("/liga/recuperacion/ejecutar", json={"token": token}, headers=cab(uid))
    assert r.status_code == 503
    assert admin.borrados() == []
    assert filas(uid)[0]["estado"] == "pendiente"




def test_trabajo_listo_una_sola_vez_y_reintenta_si_falla_el_correo(api) -> None:
    (cliente, cab, usuario, filas, token_de, correos, correo_ok, _, cx, _) = api
    uid = usuario("con_factor")
    otro = usuario("otro_esperando")
    assert _solicitar(cliente, cab, uid).status_code == 200
    assert _solicitar(cliente, cab, otro).status_code == 200
    cx.execute("update liga.recuperaciones_2fa set lista_en = now() - interval '1 minute'")
    from app.liga import recuperacion
    correo_ok["valor"] = False
    recuperacion.job_listo()
    assert filas(uid)[0]["aviso_listo_en"] is None
    assert filas(uid)[0]["token_final_hash"] is None
    correos.clear()
    correo_ok["valor"] = True
    recuperacion.job_listo()
    recuperacion.job_listo()
    listos = [c for c in correos if "Ya puedes recuperar" in c["asunto"]]
    assert len(listos) == 2  # una por cuenta, ni una más al repetir el trabajo
    assert filas(uid)[0]["aviso_listo_en"] is not None


def test_yo_en_aal2_cancela_sin_correo_y_aal1_no(api) -> None:
    (cliente, cab, usuario, filas, _, correos, _, _, _, _) = api
    uid = usuario("con_factor")
    assert _solicitar(cliente, cab, uid).status_code == 200
    n = len(correos)
    r = cliente.get("/liga/yo", headers=cab(uid, "aal1"))
    # Con E4 la puerta aal2 responde antes que /yo: ni lee ni cancela en aal1.
    assert r.status_code == 403 and r.json()["detail"].startswith("falta_aal2")
    assert filas(uid)[0]["estado"] == "pendiente"
    r2 = cliente.get("/liga/yo", headers=cab(uid, "aal2"))
    assert r2.status_code == 200
    assert filas(uid)[0]["estado"] == "cancelada"
    assert filas(uid)[0]["token_cancel_hash"] is None
    assert len(correos) == n  # el dueño está delante: sin correo
    # Un token MCP nunca cancela: /liga/yo lo rechaza como cliente.
    uid2 = usuario("con_factor_dos")
    assert _solicitar(cliente, cab, uid2).status_code == 200
    r3 = cliente.get("/liga/yo", headers=cab(uid2, "aal2", {"client_id": "asistente-x"}))
    assert r3.status_code == 403
    assert filas(uid2)[0]["estado"] == "pendiente"


def test_yo_sin_pendiente_no_escribe(api) -> None:
    (cliente, cab, usuario, filas, _, _, _, _, cx, _) = api
    uid = usuario("con_factor")
    assert _solicitar(cliente, cab, uid).status_code == 200
    cliente.post("/liga/recuperacion/cancelar",
                 json={"token": _token_cancel(api, uid)})
    antes = filas(uid)[0]["actualizado_en"]
    for _ in range(2):
        assert cliente.get("/liga/yo", headers=cab(uid, "aal2")).status_code == 200
    assert filas(uid)[0]["actualizado_en"] == antes


def _token_cancel(api, uid: str) -> str:
    (_, _, _, _, token_de, correos, _, _, _, _) = api
    return token_de(correos[0])


def test_exportar_cubre_la_tabla_solo_lo_propio(api) -> None:
    (cliente, cab, usuario, _, _, _, _, _, _, _) = api
    uid = usuario("con_factor")
    otra = usuario("otra_cuenta")
    assert _solicitar(cliente, cab, uid).status_code == 200
    assert _solicitar(cliente, cab, otra).status_code == 200
    # Exportar datos exige el segundo paso a quien tiene factor (regla 6 de E4).
    r = cliente.get("/liga/yo/exportar", headers=cab(uid, "aal2"))
    assert r.status_code == 200, r.text
    filas = r.json()["recuperaciones_2fa"]
    assert len(filas) == 1 and filas[0]["estado"] == "pendiente"


def test_dos_ejecuciones_a_la_vez_una_sola_gana(api) -> None:
    (cliente, cab, usuario, filas, _, correos, _, admin, _, app) = api
    from fastapi.testclient import TestClient
    uid = usuario("con_factor")
    assert _solicitar(cliente, cab, uid).status_code == 200
    token = _listo(api, uid)
    resultados: list[int] = []

    def ejecutar() -> None:
        with TestClient(app, raise_server_exceptions=False) as c:
            r = c.post("/liga/recuperacion/ejecutar", json={"token": token}, headers=cab(uid))
            resultados.append(r.status_code)

    hilos = [threading.Thread(target=ejecutar) for _ in range(2)]
    for h in hilos:
        h.start()
    for h in hilos:
        h.join()
    assert sorted(resultados) == [200, 403]
    assert filas(uid)[0]["estado"] == "ejecutada"
    assert len([c for c in correos if "Acceso recuperado" in c["asunto"]]) == 1


def test_cancelar_y_ejecutar_a_la_vez_uno_gana(api) -> None:
    (cliente, cab, usuario, filas, token_de, correos, _, admin, _, app) = api
    from fastapi.testclient import TestClient
    uid = usuario("con_factor")
    assert _solicitar(cliente, cab, uid).status_code == 200
    token_cancel = token_de(correos[-1])
    token = _listo(api, uid)
    resultados: dict[str, int] = {}

    def cancelar() -> None:
        with TestClient(app, raise_server_exceptions=False) as c:
            r = c.post("/liga/recuperacion/cancelar", json={"token": token_cancel})
            resultados["cancelar"] = r.status_code

    def ejecutar() -> None:
        with TestClient(app, raise_server_exceptions=False) as c:
            r = c.post("/liga/recuperacion/ejecutar", json={"token": token}, headers=cab(uid))
            resultados["ejecutar"] = r.status_code

    hilos = [threading.Thread(target=cancelar), threading.Thread(target=ejecutar)]
    for h in hilos:
        h.start()
    for h in hilos:
        h.join()
    estado = filas(uid)[0]["estado"]
    if estado == "cancelada":
        assert resultados["ejecutar"] == 403
        assert admin.borrados() == []
    else:
        assert estado == "ejecutada"
        assert resultados["ejecutar"] == 200


def test_secretos_fuera_de_logs_y_bd(api, caplog) -> None:
    import logging
    (cliente, cab, usuario, filas, token_de, correos, _, _, _, _) = api
    uid = usuario("con_factor")
    with caplog.at_level(logging.DEBUG):
        assert _solicitar(cliente, cab, uid).status_code == 200
        token_cancel = token_de(correos[-1])
        token = _listo(api, uid)
        assert cliente.post("/liga/recuperacion/ejecutar", json={"token": token},
                            headers=cab(uid)).status_code == 200
    texto = caplog.text
    for secreto in (token, token_cancel, SECRET, "con_factor@"):
        assert secreto not in texto
    fila = filas(uid)[0]
    assert token not in str(fila) and token_cancel not in str(fila)


PIE_PROPIO = ("Recibes este correo porque alguien pidió recuperar el acceso "
              "a tu cuenta con tu contraseña.")
PIE_VIEJO = "dejar de recibirlos"


def test_correos_llevan_el_pie_propio(api) -> None:
    """Confirmación de la revisión E1: ningún correo promete apagar avisos por correo
    (esos envíos no consultan preferencias) y el de solicitud lleva su botón de cancelar."""
    (cliente, cab, usuario, filas, token_de, correos, _, _, _, _) = api
    uid = usuario("con_factor")
    assert _solicitar(cliente, cab, uid).status_code == 200
    token_cancel = token_de(correos[-1])
    assert "Cancelar la solicitud" in correos[-1]["texto"]
    _listo(api, uid)
    r = cliente.post("/liga/recuperacion/cancelar", json={"token": token_cancel})
    assert r.status_code == 200
    assert filas(uid)[0]["estado"] == "cancelada"
    assert len(correos) == 3  # solicitud, listo y cancelada
    for correo_dict in correos:
        assert PIE_PROPIO in correo_dict["texto"], correo_dict["asunto"]
        assert PIE_VIEJO not in correo_dict["texto"], correo_dict["asunto"]


def test_cancelar_con_token_cancela_esa_solicitud_aunque_haya_otra_sesion(api) -> None:
    (cliente, cab, usuario, filas, token_de, correos, _, _, _, _) = api
    uid_a = usuario("cuenta_a")
    uid_b = usuario("cuenta_b")
    assert _solicitar(cliente, cab, uid_a).status_code == 200
    token_a = token_de(correos[-1])
    assert _solicitar(cliente, cab, uid_b).status_code == 200
    n = len(correos)

    # Con token manda la solicitud del token, no la cuenta de la sesión abierta.
    r = cliente.post("/liga/recuperacion/cancelar", json={"token": token_a},
                     headers=cab(uid_b, "aal2"))
    assert r.status_code == 200 and r.json() == {"ok": True}
    assert filas(uid_a)[0]["estado"] == "cancelada"
    assert filas(uid_b)[0]["estado"] == "pendiente"
    assert len(correos) == n + 1
    assert correos[-1]["destino"].endswith("@prueba.local")
    asunto = correos[-1]["asunto"].lower()
    assert "cancelada" in asunto or "cancelled" in asunto

    # Un token que no existe tampoco cancela la cuenta de la sesión.
    r2 = cliente.post("/liga/recuperacion/cancelar", json={"token": "inventado"},
                      headers=cab(uid_b, "aal2"))
    assert r2.status_code == 200 and r2.json() == {"ok": True}
    assert filas(uid_b)[0]["estado"] == "pendiente"
    assert len(correos) == n + 1

    # Sin token, solo cancela la solicitud de la propia sesión y sin correo.
    r3 = cliente.post("/liga/recuperacion/cancelar", json={}, headers=cab(uid_b, "aal2"))
    assert r3.status_code == 200 and r3.json() == {"ok": True}
    assert filas(uid_b)[0]["estado"] == "cancelada"
    assert len(correos) == n + 1


def test_job_listo_si_la_cuenta_es_admin_cancela_sin_correo(api) -> None:
    (cliente, cab, usuario, filas, _, correos, _, admin, cx, _) = api
    uid = usuario("con_factor")
    assert _solicitar(cliente, cab, uid).status_code == 200
    cx.execute("insert into liga.roles_usuario (usuario_id, rol) values (%s, 'admin')", (uid,))
    cx.execute("update liga.recuperaciones_2fa set lista_en = now() - interval '1 minute' "
               "where usuario_id = %s and estado = 'pendiente'", (uid,))
    from app.liga import recuperacion
    recuperacion.job_listo()
    f = filas(uid)[0]
    assert f["estado"] == "cancelada"
    assert f["aviso_listo_en"] is None and f["token_final_hash"] is None
    assert f["token_cancel_hash"] is None
    assert len(correos) == 1  # solo la solicitud: sin correo de listo
    r = cliente.post("/liga/recuperacion/ejecutar", json={"token": "inventado"}, headers=cab(uid))
    assert r.status_code == 403
    assert admin.borrados() == []


def test_dos_solicitar_a_la_vez_uno_crea_y_el_otro_409(api) -> None:
    (cliente, cab, usuario, filas, _, correos, _, _, _, app) = api
    from fastapi.testclient import TestClient
    uid = usuario("con_factor")
    resultados: list[int] = []
    barrera = threading.Barrier(2)

    def solicitar() -> None:
        with TestClient(app, raise_server_exceptions=False) as c:
            barrera.wait(timeout=10)
            r = c.post("/liga/recuperacion/solicitar", headers=cab(uid))
            resultados.append(r.status_code)

    hilos = [threading.Thread(target=solicitar) for _ in range(2)]
    for h in hilos:
        h.start()
    for h in hilos:
        h.join()
    assert sorted(resultados) == [200, 409]
    assert len(filas(uid)) == 1
    de_solicitud = [c for c in correos
                    if "recuperación" in c["asunto"] or "recovery" in c["asunto"]]
    assert len(de_solicitud) == 1


def test_enlaces_de_los_cuatro_correos_existen_y_la_app_no_los_captura(api) -> None:
    """Cada correo (solicitud, cancelada, listo, completada) en es y en: su enlace apunta a una
    ruta web que existe en ese idioma y fuera de lo que abren las apps instaladas (RUTAS_APP)."""
    import pathlib
    import urllib.parse

    (cliente, cab, usuario, filas, token_de, correos, _, _, cx, _) = api
    raiz = pathlib.Path(__file__).resolve().parents[3]
    rutas_app = re.findall(r'"(/[^"]*)"',
                           (raiz / "frontend/src/lib/enlaces/enlaces.ts").read_text())
    assert "/cuenta/*" in rutas_app

    def ruta_web_existe(ruta: str) -> bool:
        if ruta == "/recuperar-acceso":
            return (raiz / "frontend/src/app/(acceso)/recuperar-acceso/page.tsx").exists()
        if ruta == "/entrar":
            return (raiz / "frontend/src/app/(liga)/entrar/page.tsx").exists()
        if ruta == "/en/sign-in":
            declarado = 'entrar: "sign-in"' in (raiz / "frontend/src/i18n/rutas.ts").read_text()
            return declarado and (raiz / "frontend/src/app/(liga)/entrar/page.tsx").exists()
        return False

    def comprobar(correo_dict: dict, ruta_esperada: str) -> None:
        m = re.search(r"https?://[^\s)]+", correo_dict["texto"])
        assert m, correo_dict["texto"]
        partes = urllib.parse.urlparse(m.group(0))
        assert partes.path == ruta_esperada, correo_dict["texto"]
        assert ruta_web_existe(partes.path), partes.path
        for patron in rutas_app:
            prefijo = patron[:-1] if patron.endswith("/*") else None
            capturada = partes.path.startswith(prefijo) if prefijo else partes.path == patron
            assert not capturada, f"{partes.path} lo captura {patron}"
        return partes

    for idioma, ruta_completada in (("es", "/entrar"), ("en", "/en/sign-in")):
        uid = usuario(f"con_factor_{idioma}")
        cx.execute("update liga.perfiles_privados set idioma = %s where id = %s", (idioma, uid))
        n0 = len(correos)
        assert _solicitar(cliente, cab, uid).status_code == 200
        r = cliente.post("/liga/recuperacion/cancelar",
                         json={"token": token_de(correos[n0])})
        assert r.status_code == 200
        assert _solicitar(cliente, cab, uid).status_code == 200
        cx.execute("update liga.recuperaciones_2fa set lista_en = now() - interval '1 minute' "
                   "where usuario_id = %s and estado = 'pendiente'", (uid,))
        from app.liga import recuperacion
        recuperacion.job_listo()
        assert any(f["aviso_listo_en"] is not None for f in filas(uid)), filas(uid)
        token_final = token_de(correos[n0 + 3])
        r = cliente.post("/liga/recuperacion/ejecutar", json={"token": token_final},
                         headers=cab(uid))
        assert r.status_code == 200, r.text
        solicitud, cancelada, _solicitud2, listo, completada = correos[n0:n0 + 5]
        for correo_dict in (solicitud, cancelada, listo):
            comprobar(correo_dict, "/recuperar-acceso")
        partes = comprobar(completada, ruta_completada)
        assert urllib.parse.parse_qs(partes.query)["next"] == ["/cuenta/verificacion"]


def test_t1_admin_con_clave_nueva_solo_apikey(monkeypatch):  # noqa: ANN001
    """`sb_secret_...` va solo en `apikey` (como la baja en producción): en Bearer cae."""
    from app.config import settings
    from app.liga import recuperacion

    capturado: dict = {}

    def pedir(metodo, url, headers, timeout):  # noqa: ANN001, ARG001
        capturado["headers"] = headers
        return SimpleNamespace(status_code=200, json=lambda: {"factors": []})

    monkeypatch.setattr(settings, "supabase_secret_key", "sb_secret_nueva")
    monkeypatch.setattr(settings, "supabase_url", EMISOR)
    monkeypatch.setattr(recuperacion.httpx, "request", pedir)
    assert recuperacion._listar_factores("u1") == []
    assert capturado["headers"].get("apikey") == "sb_secret_nueva"
    assert "Authorization" not in capturado["headers"]


def test_t1_admin_con_clave_legacy_lleva_bearer(monkeypatch):  # noqa: ANN001
    """Una `service_role` antigua (JWT) solo vale con `Authorization: Bearer`."""
    from app.config import settings
    from app.liga import recuperacion

    capturado: dict = {}

    def pedir(metodo, url, headers, timeout):  # noqa: ANN001, ARG001
        capturado["headers"] = headers
        return SimpleNamespace(status_code=200, json=lambda: {"factors": []})

    monkeypatch.setattr(settings, "supabase_secret_key", "eyJhbGciOiJIUzI1NiJ9.legado.firma")
    monkeypatch.setattr(settings, "supabase_url", EMISOR)
    monkeypatch.setattr(recuperacion.httpx, "request", pedir)
    assert recuperacion._listar_factores("u1") == []
    assert capturado["headers"].get("apikey") == "eyJhbGciOiJIUzI1NiJ9.legado.firma"
    assert capturado["headers"].get("Authorization") == "Bearer eyJhbGciOiJIUzI1NiJ9.legado.firma"


def test_t1_lista_malformada_es_fallo_reintentable_no_lista_vacia(monkeypatch):  # noqa: ANN001
    """`{"factors": null}` no es «sin factores»: es un fallo y la solicitud sigue pendiente."""
    from app.config import settings
    from app.liga import recuperacion

    def pedir(metodo, url, headers, timeout):  # noqa: ANN001, ARG001
        return SimpleNamespace(status_code=200, json=lambda: {"factors": None})

    monkeypatch.setattr(settings, "supabase_secret_key", "sb_secret_nueva")
    monkeypatch.setattr(settings, "supabase_url", EMISOR)
    monkeypatch.setattr(recuperacion.httpx, "request", pedir)
    with pytest.raises(recuperacion._FalloAdmin):
        recuperacion._listar_factores("u1")
