"""Validación pública de borradores de receta (`POST /liga/catalogo/validar`):
sin sesión, sin escribir nada, con límite por IP, tope de cuerpo y textos en español e inglés."""

from __future__ import annotations

import itertools
import json
import os

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import db as app_db
from app.liga import db as liga_db
from app.liga import estrategias, rutas, rutas_estrategias
from app.liga.motor.catalogo import CATALOGO_VERSION
from app.limite_cuerpo import CuerpoAcotado
from app.main import presentation_language

RUTA = "/liga/catalogo/validar"
_IPS = itertools.count(1)

PESOS_VALIDOS = {"negocio": 25, "precio": 25, "deuda": 25, "pronto": 25, "pregunta": 0}
RECETA_VALIDA = {
    "reglas": [{"clave": "deuda", "params": {"anios": 2}}],
    "excluidas": ["AAPL"],
    "pregunta": None,
    "pesos": PESOS_VALIDOS,
    "n_empresas": 5,
    "reparto": "igual",
    "max_por_sector": 2,
}


@pytest.fixture
def cliente() -> TestClient:
    app = FastAPI()
    app.middleware("http")(presentation_language)
    app.add_middleware(CuerpoAcotado, maximo=1024 * 1024, prefijo="/liga")
    app.include_router(rutas.router)
    return TestClient(app)


@pytest.fixture
def ip() -> dict[str, str]:
    """Una IP distinta por prueba porque el contador del límite vive en el proceso."""
    return {"x-forwarded-for": f"203.0.113.{next(_IPS)}"}


def test_receta_valida_sin_sesion_ni_idea(cliente: TestClient, ip: dict[str, str]) -> None:
    r = cliente.post(RUTA, json=RECETA_VALIDA, headers=ip)
    assert r.status_code == 200
    assert r.json() == {
        "valida": True,
        "errores": [],
        "catalogo_version": CATALOGO_VERSION,
    }


def test_receta_valida_con_idea_y_pregunta(cliente: TestClient, ip: dict[str, str]) -> None:
    cuerpo = {
        **RECETA_VALIDA,
        "idea": "Empresas con poca deuda y ventaja competitiva",
        "pregunta": "¿Tiene ventaja competitiva duradera?",
        "pesos": {**PESOS_VALIDOS, "pregunta": 20},
    }
    r = cliente.post(RUTA, json=cuerpo, headers=ip)
    assert r.status_code == 200
    assert r.json() == {
        "valida": True,
        "errores": [],
        "catalogo_version": CATALOGO_VERSION,
    }


@pytest.mark.parametrize(("cambios", "fragmento"), [
    ({"reglas": [{"clave": "regla_inventada", "params": {}}]}, "regla_inventada"),
    ({"reglas": [{"clave": "barata", "params": {"per": 999}}]}, "40"),
    ({"pesos": {"negocio": 0, "precio": 0, "deuda": 0, "pronto": 0, "pregunta": 0}}, "peso"),
    ({"pesos": {"negocio": 50}}, "cinco"),
    ({"pesos": {**PESOS_VALIDOS, "negocio": 12}}, "5 en 5"),
    ({"n_empresas": 4}, "3, 5, 7 o 10"),
    ({"reparto": "aleatorio"}, "partes iguales"),
    ({"pregunta": "¿Tiene ventaja competitiva?", "pesos": PESOS_VALIDOS}, "peso"),
    ({"pregunta": None, "pesos": {**PESOS_VALIDOS, "pregunta": 20}}, "escrito"),
])
def test_receta_invalida_devuelve_200_con_errores_legibles(
    cliente: TestClient, ip: dict[str, str], cambios: dict, fragmento: str,
) -> None:
    r = cliente.post(RUTA, json={**RECETA_VALIDA, **cambios}, headers=ip)
    assert r.status_code == 200
    datos = r.json()
    assert datos["valida"] is False
    assert datos["catalogo_version"] == CATALOGO_VERSION
    assert isinstance(datos["errores"], list) and len(datos["errores"]) >= 1
    assert any(fragmento in e for e in datos["errores"])


def test_varios_errores_se_devuelven_como_lista(cliente: TestClient, ip: dict[str, str]) -> None:
    cuerpo = {
        **RECETA_VALIDA,
        "pregunta": "¿Tiene foso?",
        "n_empresas": 4,
        "reparto": "aleatorio",
    }
    r = cliente.post(RUTA, json=cuerpo, headers=ip)
    assert r.status_code == 200
    datos = r.json()
    assert datos["valida"] is False
    assert len(datos["errores"]) == 3


def test_idiomas_espanol_e_ingles_por_cabecera(cliente: TestClient, ip: dict[str, str]) -> None:
    cuerpo = {
        **RECETA_VALIDA,
        "pregunta": "¿Tiene foso?",
        "n_empresas": 4,
        "reparto": "aleatorio",
    }
    r_es = cliente.post(RUTA, json=cuerpo, headers={**ip, "Accept-Language": "es"})
    r_en = cliente.post(RUTA, json=cuerpo, headers={**ip, "Accept-Language": "en"})
    assert r_es.status_code == 200 and r_en.status_code == 200
    es = r_es.json()["errores"]
    en = r_en.json()["errores"]
    assert len(es) == len(en) == 3
    assert any("pregunta" in e and "peso" in e for e in es)
    assert any("3, 5, 7 o 10" in e for e in es)
    assert any("question" in e and "weight" in e for e in en)
    assert any("3, 5, 7 or 10" in e for e in en)
    assert es != en


def test_no_abre_sesion_de_bd_al_validar(
    cliente: TestClient, ip: dict[str, str], monkeypatch: pytest.MonkeyPatch,
) -> None:
    def _prohibida():
        raise AssertionError("No debe abrir ninguna sesión de BD")

    monkeypatch.setattr(app_db, "SessionLocal", _prohibida)
    monkeypatch.setattr(app_db, "SessionLocalSistema", _prohibida)
    monkeypatch.setattr(liga_db, "SessionLocal", _prohibida)

    r = cliente.post(RUTA, json=RECETA_VALIDA, headers=ip)
    assert r.status_code == 200 and r.json()["valida"] is True

    receta, errores = estrategias.comprobar_entrada(
        None, RECETA_VALIDA["reglas"], RECETA_VALIDA["excluidas"], None,
        PESOS_VALIDOS, 5, "igual", 2, locale="en")
    assert errores == [] and receta.catalogo_version == CATALOGO_VERSION


def test_limites_duros_de_cuerpo_y_reglas(cliente: TestClient, ip: dict[str, str]) -> None:
    demasiadas = {**RECETA_VALIDA, "reglas": [{"clave": "deuda", "params": {"anios": 2}}] * 31}
    assert cliente.post(RUTA, json=demasiadas, headers=ip).status_code == 422

    grande = json.dumps({**RECETA_VALIDA, "idea": "a" * (1024 * 1024 + 100)}).encode()
    r = cliente.post(RUTA, content=grande,
                     headers={**ip, "content-type": "application/json"})
    assert r.status_code == 413


def test_limite_por_ip_protege_el_endpoint(cliente: TestClient, ip: dict[str, str]) -> None:
    tope = rutas_estrategias.TOPE_VALIDAR_POR_MINUTO
    for _ in range(tope):
        assert cliente.post(RUTA, json=RECETA_VALIDA, headers=ip).status_code == 200
    r = cliente.post(RUTA, json=RECETA_VALIDA, headers=ip)
    assert r.status_code == 429
    assert r.json() == {"detail": {"codigo": "demasiadas_peticiones"}}
    assert r.headers["retry-after"] == "60"
    otra = {"x-forwarded-for": f"198.51.100.{next(_IPS)}"}
    assert cliente.post(RUTA, json=RECETA_VALIDA, headers=otra).status_code == 200


@pytest.mark.skipif(
    not os.environ.get("LIGA_TEST_DATABASE_URL"),
    reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)",
)
def test_no_escribe_en_recetas_ni_estrategias_en_postgres(
    cliente: TestClient, ip: dict[str, str],
) -> None:
    psycopg = pytest.importorskip("psycopg")
    cx = psycopg.connect(os.environ["LIGA_TEST_DATABASE_URL"], autocommit=True)
    try:
        antes = (
            cx.execute("select count(*) from liga.recetas").fetchone()[0],
            cx.execute("select count(*) from liga.estrategias").fetchone()[0],
        )
        r = cliente.post(RUTA, json=RECETA_VALIDA, headers=ip)
        assert r.status_code == 200 and r.json()["valida"] is True
        despues = (
            cx.execute("select count(*) from liga.recetas").fetchone()[0],
            cx.execute("select count(*) from liga.estrategias").fetchone()[0],
        )
        assert despues == antes
    finally:
        cx.close()
