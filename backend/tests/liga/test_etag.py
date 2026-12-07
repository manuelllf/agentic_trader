"""ETag de las lecturas de la liga: 200 con etiqueta, 304 si no cambió, privada y aislada."""
from fastapi import FastAPI
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient

from app.liga.etag import EtagLiga

_estado = {"valor": 1}


def _cliente() -> TestClient:
    app = FastAPI()

    @app.get("/liga/dato")
    def dato() -> JSONResponse:
        return JSONResponse({"valor": _estado["valor"]})

    @app.get("/otra/dato")
    def otra() -> JSONResponse:
        return JSONResponse({"valor": 1})

    app.add_middleware(EtagLiga)
    return TestClient(app)


def test_200_con_etag_privada_y_304_si_no_cambio():
    _estado["valor"] = 1
    cliente = _cliente()
    primera = cliente.get("/liga/dato")
    assert primera.status_code == 200
    etag = primera.headers["etag"]
    assert primera.headers["cache-control"] == "private, no-cache"
    segunda = cliente.get("/liga/dato", headers={"If-None-Match": etag})
    assert segunda.status_code == 304
    assert segunda.content == b""
    assert "content-length" not in segunda.headers


def test_si_cambia_el_dato_manda_el_nuevo_con_otra_etiqueta():
    _estado["valor"] = 1
    cliente = _cliente()
    etag = cliente.get("/liga/dato").headers["etag"]
    _estado["valor"] = 2
    cambiada = cliente.get("/liga/dato", headers={"If-None-Match": etag})
    assert cambiada.status_code == 200
    assert cambiada.json() == {"valor": 2}
    assert cambiada.headers["etag"] != etag


def test_fuera_de_liga_no_se_toca():
    cabeceras = _cliente().get("/otra/dato").headers
    assert "etag" not in cabeceras
