"""Endurecimiento del servicio del agente sin base real: /salud minima, docs apagados,
puerta de admin antes que el 2FA y cabeceras de seguridad en toda respuesta."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import pytest
from fastapi import HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.testclient import TestClient

from app.agente import api, base, servicio
from app.agente.config import ajustes
from app.supabase_auth import Identidad

ADMIN = "11111111-1111-1111-1111-111111111111"
AJENO = "22222222-2222-2222-2222-222222222222"
CABECERAS_SEGURIDAD = {
    "strict-transport-security": "max-age=31536000; includeSubDomains",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "DENY",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
}
CAB = {"Authorization": "Bearer token-de-prueba"}


@pytest.fixture
def cliente() -> TestClient:
    return TestClient(servicio.app)


def _afirmar_cabeceras(respuesta: Any) -> None:  # noqa: ANN401
    for clave, valor in CABECERAS_SEGURIDAD.items():
        assert respuesta.headers.get(clave) == valor, clave


def _origen_permitido() -> str:
    for intermedio in servicio.app.user_middleware:
        if intermedio.cls is CORSMiddleware and intermedio.kwargs.get("allow_origins"):
            return intermedio.kwargs["allow_origins"][0]
    raise AssertionError("sin origen CORS configurado")


class _ResultadoFalso:
    def scalar(self) -> int:
        return 1

    def all(self) -> list:
        return []


class _SesionFalsa:
    def __init__(self) -> None:
        self.consultas: list[Any] = []

    def execute(self, sentencia: Any) -> _ResultadoFalso:  # noqa: ANN401
        self.consultas.append(sentencia)
        return _ResultadoFalso()


def _con_base_falsa(monkeypatch: pytest.MonkeyPatch) -> _SesionFalsa:
    falsa = _SesionFalsa()

    @contextmanager
    def sesion() -> Iterator[_SesionFalsa]:
        yield falsa

    monkeypatch.setattr(base, "sesion", sesion)
    return falsa


def _como(monkeypatch: pytest.MonkeyPatch, uid: str, aal: str = "aal2",
          claims: dict[str, Any] | None = None) -> dict[str, str]:  # noqa: ANN401
    monkeypatch.setattr(
        api, "verificar",
        lambda token: Identidad(uid=uid, aal=aal, claims=claims or {}))
    return CAB


def _admin_valido(monkeypatch: pytest.MonkeyPatch, uid: str, aal: str = "aal2",
                  claims: dict[str, Any] | None = None) -> dict[str, str]:  # noqa: ANN401
    monkeypatch.setattr(ajustes, "admin_ids", ADMIN)
    return _como(monkeypatch, uid, aal, claims)


def test_salud_ok_solo_ok_y_consulta_la_base(cliente: TestClient,
                                             monkeypatch: pytest.MonkeyPatch) -> None:
    falsa = _con_base_falsa(monkeypatch)
    r = cliente.get("/salud")
    assert r.status_code == 200
    assert r.json() == {"ok": True}
    assert falsa.consultas, "la salud tiene que consultar la base de verdad"


def test_salud_sin_base_503_solo_ok(cliente: TestClient,
                                    monkeypatch: pytest.MonkeyPatch) -> None:
    @contextmanager
    def sesion_rota() -> Iterator[Any]:  # noqa: ANN401
        raise RuntimeError("base caida")
        yield  # pragma: no cover

    monkeypatch.setattr(base, "sesion", sesion_rota)
    r = cliente.get("/salud")
    assert r.status_code == 503
    assert r.json() == {"ok": False}


@pytest.mark.parametrize("ruta", ["/docs", "/redoc", "/openapi.json"])
def test_docs_apagados(cliente: TestClient, ruta: str) -> None:
    assert cliente.get(ruta).status_code == 404


def test_sin_token_401(cliente: TestClient) -> None:
    assert cliente.get("/v1/hoy").status_code == 401


def test_token_invalido_401(cliente: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    def verificar_malo(token: str) -> Identidad:
        raise HTTPException(401, "Sesión no válida. Vuelve a entrar.")

    monkeypatch.setattr(api, "verificar", verificar_malo)
    r = cliente.get("/v1/hoy", headers=CAB)
    assert r.status_code == 401


def test_token_de_cliente_oauth_403_como_hoy(cliente: TestClient,
                                              monkeypatch: pytest.MonkeyPatch) -> None:
    cab = _admin_valido(monkeypatch, ADMIN, "aal2", {"client_id": "cliente-1"})
    assert cliente.get("/v1/hoy", headers=cab).status_code == 403
    cab = _admin_valido(monkeypatch, AJENO, "aal1", {"client_id": "cliente-1"})
    assert cliente.get("/v1/hoy", headers=cab).status_code == 403


def test_no_admin_aal1_y_aal2_404_mismo_cuerpo_que_ruta_inexistente(
        cliente: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    inexistente = cliente.get("/ruta-que-no-existe")
    assert inexistente.status_code == 404
    for aal in ("aal1", "aal2"):
        cab = _admin_valido(monkeypatch, AJENO, aal)
        r = cliente.get("/v1/hoy", headers=cab)
        assert r.status_code == 404
        assert r.json() == inexistente.json() == {"detail": "Not Found"}


def test_admin_aal1_403_mensaje_2fa(cliente: TestClient,
                                    monkeypatch: pytest.MonkeyPatch) -> None:
    cab = _admin_valido(monkeypatch, ADMIN, "aal1")
    r = cliente.get("/v1/hoy", headers=cab)
    assert r.status_code == 403
    assert r.json() == {"detail": "Falta el código de verificación en dos pasos."}


def test_admin_aal2_pasa_la_puerta(monkeypatch: pytest.MonkeyPatch) -> None:
    _admin_valido(monkeypatch, ADMIN, "aal2")
    ident = api.admin_agente(authorization="Bearer token-de-prueba")
    assert (ident.uid, ident.aal) == (ADMIN, "aal2")


def test_lista_admins_vacia_404_para_ambos_aal(cliente: TestClient,
                                               monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(ajustes, "admin_ids", "")
    for aal in ("aal1", "aal2"):
        cab = _como(monkeypatch, ADMIN, aal)
        r = cliente.get("/v1/hoy", headers=cab)
        assert r.status_code == 404
        assert r.json() == {"detail": "Not Found"}


def test_cabeceras_en_200_salud(cliente: TestClient,
                                monkeypatch: pytest.MonkeyPatch) -> None:
    _con_base_falsa(monkeypatch)
    r = cliente.get("/salud")
    assert r.status_code == 200
    _afirmar_cabeceras(r)


def test_cabeceras_en_401(cliente: TestClient) -> None:
    r = cliente.get("/v1/hoy")
    assert r.status_code == 401
    _afirmar_cabeceras(r)


def test_cabeceras_en_403(cliente: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    cab = _admin_valido(monkeypatch, ADMIN, "aal1")
    r = cliente.get("/v1/hoy", headers=cab)
    assert r.status_code == 403
    _afirmar_cabeceras(r)


def test_cabeceras_en_404(cliente: TestClient) -> None:
    r = cliente.get("/ruta-que-no-existe")
    assert r.status_code == 404
    _afirmar_cabeceras(r)


def test_cabeceras_en_405(cliente: TestClient) -> None:
    r = cliente.post("/salud")
    assert r.status_code == 405
    _afirmar_cabeceras(r)


def test_cabeceras_en_422(cliente: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    cab = _admin_valido(monkeypatch, ADMIN, "aal2")
    r = cliente.get("/v1/decisiones?limite=0", headers=cab)
    assert r.status_code == 422
    _afirmar_cabeceras(r)


def test_cabeceras_y_cors_en_preflight_permitido(cliente: TestClient) -> None:
    origen = _origen_permitido()
    r = cliente.options("/v1/hoy", headers={
        "Origin": origen, "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "authorization"})
    assert r.status_code == 200
    assert r.headers.get("access-control-allow-origin") == origen
    _afirmar_cabeceras(r)


def test_cabeceras_en_preflight_origen_no_permitido(cliente: TestClient) -> None:
    r = cliente.options("/v1/hoy", headers={
        "Origin": "https://no-permitido.example",
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "authorization"})
    assert r.status_code == 400
    _afirmar_cabeceras(r)


def test_cabeceras_en_500_no_controlado(monkeypatch: pytest.MonkeyPatch) -> None:
    def verificar_que_explota(token: str) -> Identidad:
        raise RuntimeError("fallo inesperado de prueba")

    monkeypatch.setattr(api, "verificar", verificar_que_explota)
    origen = _origen_permitido()
    r = TestClient(servicio.app, raise_server_exceptions=False).get(
        "/v1/hoy", headers={**CAB, "Origin": origen})
    assert r.status_code == 500
    _afirmar_cabeceras(r)
    assert r.headers.get("access-control-allow-origin") == origen
