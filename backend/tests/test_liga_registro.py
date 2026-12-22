"""Registro con proveedor simulado: cierre, límites y destinos sin acceso a producción."""

import json
import logging
import threading
import uuid

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from starlette.requests import Request

from app.i18n import present_error_detail
from app.liga import acceso, registro

ALTA_RECHAZADA_ES = "No se pudo crear la cuenta. Revisa los datos o entra si ya tienes cuenta."
ALTA_RECHAZADA_EN = ("Could not create your account. Check your details or sign in if you "
                     "already have an account.")


@pytest.fixture
def cliente(monkeypatch):
    monkeypatch.setattr(registro.settings, "supabase_url", "https://auth.invalid")
    monkeypatch.setattr(registro.settings, "supabase_publishable_key", "publica-prueba")
    monkeypatch.setattr(registro.settings, "cors_origins", "http://localhost:3000")
    monkeypatch.setattr(registro.gestion, "registro_abierto", lambda: True)
    monkeypatch.setattr(registro, "_limite", acceso.LimiteFrecuencia(5, 900))
    monkeypatch.setattr(registro, "_altas", acceso.LimiteFrecuencia(100, 900))
    monkeypatch.setattr(registro, "_ultimo_aviso_pico", float("-inf"))
    pedidos = []
    def enviar(url, **kwargs):
        pedidos.append((url, kwargs))
        return httpx.Response(200, json={"id": "usuario", "access_token": "privado-no-devolver"})
    monkeypatch.setattr(registro.httpx, "post", enviar)
    app = FastAPI()
    app.include_router(registro.router)
    return TestClient(app), pedidos


def datos(**cambios):
    return {"email": "Usuario@correo.es", "origen": "http://localhost:3000",
            "alias": "usuario", "clave": "Segura!123", "acepta_terminos": True,
            "edad": 30, **cambios}


def test_alta_no_devuelve_tokens_y_envia_solo_metadata_de_perfil(cliente):
    client, pedidos = cliente
    assert client.post("/registro", json=datos()).json() == {"ok": True}
    url, llamada = pedidos[0]
    assert url.endswith("/signup")
    assert llamada["json"]["email"] == "usuario@correo.es"
    assert llamada["json"]["data"] == {
        "alias": "usuario", "terminos_version": registro.VERSION_TERMINOS, "idioma": "es",
        "edad": 30}
    assert "Authorization" not in llamada["headers"]


def test_alta_menor_de_14_no_llama_al_proveedor(cliente, monkeypatch):
    client, pedidos = cliente

    def impedir_envio(*args, **kwargs):
        pytest.fail("Una edad menor de 14 no debe llegar al proveedor")

    monkeypatch.setattr(httpx, "post", impedir_envio)
    respuesta = client.post("/registro", json=datos(edad=13))
    assert respuesta.status_code == 422
    assert respuesta.json() == {"detail": "Vennett es para mayores de 14 años."}
    assert not pedidos


@pytest.mark.parametrize("cambios", [
    {"clave": "corta!"}, {"clave": "sinmayuscula!"}, {"clave": "SinSimbolo123"},
    {"clave": "Mayuscula "}, {"clave": "A!" * 101}, {"alias": "admin"},
    {"alias": "nombre con espacios"}, {"email": "no-es-email"},
    {"acepta_terminos": False}, {"origen": "https://atacante.example"},
    {"origen": "http://localhost:3000@atacante.example"},
    {"origen": "http://localhost:3000/otra"},
    {"origen": "http://["},
])
def test_datos_invalidos_no_llegan_al_proveedor(cliente, cambios):
    client, pedidos = cliente
    assert client.post("/registro", json=datos(**cambios)).status_code == 422
    assert not pedidos


def test_cierre_bloquea_alta_pero_permite_correos(cliente, monkeypatch):
    client, pedidos = cliente
    monkeypatch.setattr(registro.gestion, "registro_abierto", lambda: False)
    assert client.post("/registro", json=datos()).status_code == 403
    assert not pedidos
    for ruta, proveedor, cuerpo, enlace in (
        ("/recuperar", "recover", {"email": "usuario@correo.es"}, registro.ENLACE_CLAVE),
        ("/reenviar", "resend", {"type": "signup", "email": "usuario@correo.es"},
         registro.ENLACE_CONFIRMAR),
    ):
        respuesta = client.post("/registro" + ruta, json=datos())
        assert respuesta.status_code == 200
        assert respuesta.json() == {"ok": True}
        url, llamada = pedidos[-1]
        assert url == "https://auth.invalid/auth/v1/" + proveedor
        assert llamada["json"] == cuerpo
        assert llamada["params"] == {"redirect_to": "http://localhost:3000" + enlace}
    assert len(pedidos) == 2


@pytest.mark.parametrize("idioma", ["en", "EN-US,en;q=0.9"])
def test_alta_guarda_idioma_ingles(cliente, idioma):
    client, pedidos = cliente
    respuesta = client.post("/registro", json=datos(), headers={"Accept-Language": idioma})
    assert respuesta.status_code == 200
    assert pedidos[0][1]["json"]["data"] == {
        "alias": "usuario", "terminos_version": registro.VERSION_TERMINOS, "idioma": "en",
        "edad": 30}


def test_alta_con_idioma_en_el_cuerpo_manda_sobre_la_cabecera(cliente):
    client, pedidos = cliente
    respuesta = client.post("/registro", json=datos(idioma="en"),
                            headers={"Accept-Language": "es"})
    assert respuesta.status_code == 200
    assert pedidos[0][1]["json"]["data"] == {
        "alias": "usuario", "terminos_version": registro.VERSION_TERMINOS, "idioma": "en",
        "edad": 30}


def test_alta_con_idioma_invalido_no_llega_al_proveedor(cliente):
    client, pedidos = cliente
    respuesta = client.post("/registro", json=datos(idioma="fr"),
                            headers={"Accept-Language": "en"})
    assert respuesta.status_code == 422
    assert not pedidos


@pytest.mark.parametrize("ruta", ["/recuperar", "/reenviar"])
def test_correo_oculta_rechazo_del_proveedor(cliente, monkeypatch, ruta):
    client, _ = cliente
    monkeypatch.setattr(registro.httpx, "post", lambda *a, **k: httpx.Response(
        400, json={"message": "Cuenta existente: privado@correo.es"}))
    respuesta = client.post("/registro" + ruta, json=datos())
    assert respuesta.status_code == 200
    assert respuesta.json() == {"ok": True}


@pytest.mark.parametrize("estado, esperado", [(429, 429), (500, 503), (401, 503), (403, 503)])
def test_recuperacion_conserva_errores_del_proveedor(cliente, monkeypatch, estado, esperado):
    client, _ = cliente
    monkeypatch.setattr(registro.httpx, "post", lambda *a, **k: httpx.Response(estado))
    assert client.post("/registro/recuperar", json=datos()).status_code == esperado


@pytest.mark.parametrize("ruta", ["/recuperar", "/reenviar"])
@pytest.mark.parametrize("cambios", [
    {"email": "no-es-email"}, {"origen": "https://atacante.example"},
])
def test_correo_invalido_no_llega_al_proveedor(cliente, ruta, cambios):
    client, pedidos = cliente
    assert client.post("/registro" + ruta, json=datos(**cambios)).status_code == 422
    assert not pedidos


def test_limite_frena_altas_repetidas(cliente):
    client, pedidos = cliente
    for _ in range(5):
        assert client.post("/registro", json=datos()).status_code == 200
    assert client.post("/registro", json=datos()).status_code == 429
    assert len(pedidos) == 5


def test_un_pico_de_altas_avisa_una_vez_y_no_bloquea(cliente, monkeypatch):
    client, pedidos = cliente
    avisos = []
    monkeypatch.setattr(registro, "_limite", acceso.LimiteFrecuencia(50, 900))
    monkeypatch.setattr(registro, "_altas", acceso.LimiteFrecuencia(3, 900))
    monkeypatch.setattr("app.push.send_to_all", lambda *a, **k: avisos.append(k["title"]))
    monkeypatch.setattr("app.liga.procesos.comun.fabrica_sistema",
                        lambda: type("Db", (), {"close": lambda self: None})())
    for _ in range(8):
        assert client.post("/registro", json=datos()).status_code == 200
    assert len(pedidos) == 8
    assert avisos == ["Vennett: pico de altas"]


@pytest.mark.parametrize("estado", [400, 422, 500])
def test_alta_rechazada_responde_con_mensaje_generico_sin_datos_del_proveedor(
        cliente, monkeypatch, estado):
    client, _ = cliente
    monkeypatch.setattr(registro.httpx, "post", lambda *a, **k: httpx.Response(
        estado, json={"message": "Cuenta existente: privado@correo.es"}))
    respuesta = client.post("/registro", json=datos())
    assert respuesta.status_code == 503
    assert respuesta.json() == {"detail": ALTA_RECHAZADA_ES}
    assert present_error_detail(ALTA_RECHAZADA_ES, "en") == ALTA_RECHAZADA_EN
    assert "privado" not in respuesta.text


def test_alta_con_confirmacion_activa_sin_sesion_del_proveedor_es_correcta(cliente, monkeypatch):
    client, _ = cliente
    monkeypatch.setattr(registro.httpx, "post", lambda *a, **k: httpx.Response(
        200, json={"id": "pendiente", "email": "usuario@correo.es"}))
    respuesta = client.post("/registro", json=datos())
    assert respuesta.status_code == 200
    assert respuesta.json() == {"ok": True}


@pytest.mark.parametrize("ruta", ["", "/reenviar"])
@pytest.mark.parametrize("origen", ["http://localhost:3000", "http://localhost:3000/"])
def test_el_correo_de_confirmacion_lleva_a_confirmar(cliente, ruta, origen):
    client, pedidos = cliente
    assert client.post("/registro" + ruta, json=datos(origen=origen)).status_code == 200
    _, llamada = pedidos[0]
    assert llamada["params"] == {"redirect_to": "http://localhost:3000/confirmar"}


def test_auth_sin_configuracion_no_envia_correo(cliente, monkeypatch):
    client, pedidos = cliente
    monkeypatch.setattr(registro.settings, "supabase_url", "")
    assert client.post("/registro", json=datos()).status_code == 503
    assert not pedidos
    assert client.get("/registro").json() == {
        "correo_disponible": False, "registro_abierto": False,
    }


# ---- procedencia: se apunta tras el alta, jamás la bloquea -------------------------------------


class _DbFalsa:
    def __init__(self, fallar: bool = False):
        self.ejecuciones: list = []
        self.fallar = fallar
        self.cerrado = False

    def execute(self, sentencia, params=None):  # noqa: ANN001, ANN202
        self.ejecuciones.append((str(sentencia), params))
        if self.fallar:
            raise RuntimeError("bd caída")

    def commit(self) -> None:
        pass

    def close(self) -> None:
        self.cerrado = True


def _bd(monkeypatch, fallar: bool = False) -> _DbFalsa:
    db = _DbFalsa(fallar)
    monkeypatch.setattr("app.liga.procesos.comun.fabrica_sistema", lambda: db)
    return db


def _proveedor(monkeypatch, cuerpo: dict, estado: int = 200) -> list:
    pedidos = []

    def enviar(url, **kwargs):  # noqa: ANN001, ANN202
        pedidos.append((url, kwargs))
        return httpx.Response(estado, json=cuerpo)

    monkeypatch.setattr(registro.httpx, "post", enviar)
    return pedidos


def test_alta_con_procedencia_valida_la_apunta_y_no_cambia_los_metadatos(cliente, monkeypatch):
    client, _ = cliente
    uid = str(uuid.uuid4())
    pedidos = _proveedor(monkeypatch, {"id": uid, "identities": [{"id": "identidad"}]})
    db = _bd(monkeypatch)
    respuesta = client.post("/registro", json=datos(procedencia={
        "plataforma": "web", "idioma": "es", "ruta": "/screener",
        "referente": "www.google.com", "utm_source": "LinkedIn",
        "utm_medium": "Social", "utm_campaign": "boletin-1"}))
    assert respuesta.status_code == 200
    assert respuesta.json() == {"ok": True}
    assert pedidos[0][1]["json"]["data"] == {
        "alias": "usuario", "terminos_version": registro.VERSION_TERMINOS, "idioma": "es",
        "edad": 30}
    assert len(db.ejecuciones) == 1
    sentencia, params = db.ejecuciones[0]
    assert "anotar_procedencia_de" in sentencia
    assert params["uid"] == uid
    assert json.loads(params["p"]) == {
        "plataforma": "web", "idioma": "es", "ruta": "/screener",
        "referente": "www.google.com", "utm_source": "linkedin",
        "utm_medium": "social", "utm_campaign": "boletin-1"}
    assert db.cerrado


def test_alta_sin_procedencia_no_toca_la_bd(cliente, monkeypatch):
    client, _ = cliente
    _proveedor(monkeypatch, {"id": str(uuid.uuid4()), "identities": [{"id": "identidad"}]})
    db = _bd(monkeypatch)
    respuesta = client.post("/registro", json=datos())
    assert respuesta.status_code == 200
    assert respuesta.json() == {"ok": True}
    assert db.ejecuciones == []


def test_alta_con_procedencia_basura_solo_guarda_lo_valido(cliente, monkeypatch):
    client, _ = cliente
    _proveedor(monkeypatch, {"id": str(uuid.uuid4()), "identities": [{"id": "identidad"}]})
    db = _bd(monkeypatch)
    respuesta = client.post("/registro", json=datos(procedencia={
        "plataforma": "web", "idioma": "fr", "ruta": "/con espacios",
        "referente": "https://google.com/buscar", "utm_source": "no vale!",
        "utm_medium": "", "utm_campaign": "ok_1"}))
    assert respuesta.status_code == 200
    assert respuesta.json() == {"ok": True}
    assert len(db.ejecuciones) == 1
    assert json.loads(db.ejecuciones[0][1]["p"]) == {"plataforma": "web", "utm_campaign": "ok_1"}


@pytest.mark.parametrize("procedencia", [
    {"plataforma": "tv", "utm_source": "linkedin"},
    {"utm_source": "linkedin"},
    {"plataforma": 123, "utm_source": "linkedin"},
    "basura",
])
def test_alta_con_procedencia_inutil_no_anota_ni_rechaza(cliente, monkeypatch, procedencia):
    client, _ = cliente
    _proveedor(monkeypatch, {"id": str(uuid.uuid4()), "identities": [{"id": "identidad"}]})
    db = _bd(monkeypatch)
    respuesta = client.post("/registro", json=datos(procedencia=procedencia))
    assert respuesta.status_code == 200
    assert respuesta.json() == {"ok": True}
    assert db.ejecuciones == []


def test_fallo_al_anotar_la_procedencia_no_bloquea_el_alta(cliente, monkeypatch):
    client, _ = cliente
    _proveedor(monkeypatch, {"id": str(uuid.uuid4()), "identities": [{"id": "identidad"}]})
    db = _bd(monkeypatch, fallar=True)
    respuesta = client.post("/registro", json=datos(procedencia={"plataforma": "web"}))
    assert respuesta.status_code == 200
    assert respuesta.json() == {"ok": True}
    assert len(db.ejecuciones) == 1


def test_correo_ya_existente_no_anota_la_procedencia(cliente, monkeypatch):
    client, _ = cliente
    _proveedor(monkeypatch, {"id": str(uuid.uuid4()), "identities": []})
    db = _bd(monkeypatch)
    respuesta = client.post("/registro", json=datos(procedencia={"plataforma": "web"}))
    assert respuesta.status_code == 200
    assert respuesta.json() == {"ok": True}
    assert db.ejecuciones == []


def test_alta_rechazada_no_anota_la_procedencia(cliente, monkeypatch):
    client, _ = cliente
    _proveedor(monkeypatch, {"message": "Cuenta existente"}, estado=400)
    db = _bd(monkeypatch)
    respuesta = client.post("/registro", json=datos(procedencia={"plataforma": "web"}))
    assert respuesta.status_code == 503
    assert respuesta.json() == {"detail": ALTA_RECHAZADA_ES}
    assert db.ejecuciones == []


class _FondoFalso:
    def __init__(self) -> None:
        self.tareas: list = []

    def add_task(self, funcion, *args, **kwargs) -> None:  # noqa: ANN001, ANN202
        self.tareas.append((funcion, args, kwargs))


class _DbLenta(_DbFalsa):
    def __init__(self) -> None:
        super().__init__()
        self.liberar = threading.Event()

    def execute(self, sentencia, params=None):  # noqa: ANN001, ANN202
        self.ejecuciones.append((str(sentencia), params))
        self.liberar.wait(timeout=10)


def test_el_alta_responde_sin_esperar_a_la_bd_y_anota_despues(cliente, monkeypatch):
    _proveedor(monkeypatch, {"id": str(uuid.uuid4()), "identities": [{"id": "identidad"}]})
    db = _DbLenta()
    monkeypatch.setattr("app.liga.procesos.comun.fabrica_sistema", lambda: db)
    peticion = Request({"type": "http", "method": "POST",
                        "headers": [[b"accept-language", b"es"]],
                        "client": ("127.0.0.1", 12345)})
    cuerpo = registro.RegistroIn(**datos(procedencia={"plataforma": "web", "idioma": "es"}))
    fondo = _FondoFalso()
    assert registro.registrar(cuerpo, peticion, fondo) == {"ok": True}
    assert db.ejecuciones == []
    assert len(fondo.tareas) == 1
    funcion, args, kwargs = fondo.tareas[0]
    db.liberar.set()
    funcion(*args, **kwargs)
    assert len(db.ejecuciones) == 1
    assert "anotar_procedencia_de" in db.ejecuciones[0][0]


def test_el_fallo_al_anotar_no_escribe_id_ni_procedencia_en_el_log(cliente, monkeypatch, caplog):
    client, _ = cliente
    uid = str(uuid.uuid4())
    _proveedor(monkeypatch, {"id": uid, "identities": [{"id": "identidad"}]})

    class _DbQueFiltra(_DbFalsa):
        def execute(self, sentencia, params=None):  # noqa: ANN001, ANN202
            raise RuntimeError(f"insert con parametros {params}")

    monkeypatch.setattr("app.liga.procesos.comun.fabrica_sistema", lambda: _DbQueFiltra())
    with caplog.at_level(logging.ERROR, logger="app.liga.registro"):
        respuesta = client.post("/registro", json=datos(procedencia={
            "plataforma": "web", "utm_source": "linkedin"}))
    assert respuesta.status_code == 200
    assert "No se pudo anotar la procedencia" in caplog.text
    assert uid not in caplog.text
    assert "linkedin" not in caplog.text
