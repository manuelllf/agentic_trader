"""Límite de frecuencia en memoria: cuenta por ventana y olvida las claves ya caducadas."""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.liga import acceso
from app.liga.acceso import LimiteFrecuencia


@pytest.fixture
def reloj(monkeypatch):  # noqa: ANN001, ANN201
    ahora = [1000.0]
    monkeypatch.setattr(acceso.time, "monotonic", lambda: ahora[0])
    return ahora


def test_deja_pasar_hasta_el_tope_y_vuelve_al_salir_de_la_ventana(reloj) -> None:  # noqa: ANN001
    limite = LimiteFrecuencia(tope=2, ventana_s=60)
    assert limite.permitido("ana") and limite.permitido("ana")
    assert not limite.permitido("ana")
    assert limite.permitido("beto")
    reloj[0] += 61
    assert limite.permitido("ana")


def test_las_claves_caducadas_se_olvidan(reloj) -> None:  # noqa: ANN001
    # Claves como IP o uid: sin esto el dict crece con cada visitante que pasó una vez.
    limite = LimiteFrecuencia(tope=2, ventana_s=60)
    for i in range(3000):
        limite.permitido(f"ip-{i}")
    assert len(limite._golpes) == 3000
    reloj[0] += 61
    limite.permitido("recien-llegado")
    assert list(limite._golpes) == ["recien-llegado"]


def _peticion(xff: str | None = None, host: str = "10.0.0.1") -> SimpleNamespace:
    cabeceras = {"x-forwarded-for": xff} if xff else {}
    return SimpleNamespace(headers=cabeceras, client=SimpleNamespace(host=host))


def test_la_dependencia_por_ip_corta_con_429_y_retry_after(reloj) -> None:  # noqa: ANN001
    dependencia = acceso.limite_por_ip(tope=2, ventana_s=30)
    dependencia(_peticion("1.1.1.1"))
    dependencia(_peticion("1.1.1.1"))
    with pytest.raises(HTTPException) as e:
        dependencia(_peticion("1.1.1.1"))
    assert e.value.status_code == 429
    assert e.value.detail == {"codigo": "demasiadas_peticiones"}
    assert e.value.headers == {"Retry-After": "30"}
    dependencia(_peticion("2.2.2.2"))               # otra IP, otro contador
    reloj[0] += 31
    dependencia(_peticion("1.1.1.1"))               # la ventana ya pasó


def test_la_dependencia_usa_la_ip_que_anoto_el_proxy_y_cada_una_su_contador(
        reloj) -> None:  # noqa: ANN001
    una, otra = acceso.limite_por_ip(1), acceso.limite_por_ip(1)
    una(_peticion("9.9.9.9, 1.1.1.1"))
    with pytest.raises(HTTPException):
        una(_peticion("8.8.8.8, 1.1.1.1"))      # lo de la izquierda lo escribe el cliente
    otra(_peticion("1.1.1.1"))                  # contador propio: no comparte con `una`
    una(_peticion(host="10.0.0.9"))             # sin cabecera, la IP de la conexión


def test_un_tope_de_claves_evita_que_el_contador_crezca_sin_limite(reloj):  # noqa: ANN001, ANN201
    lim = acceso.LimiteFrecuencia(tope=1, ventana_s=60, max_claves=3)
    for ip in ("a", "b", "c", "d", "e"):
        assert lim.permitido(ip)
    assert len(lim._golpes) <= 3
