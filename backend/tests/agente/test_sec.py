"""Modulo SEC: sin contacto no pide nada, lista presentaciones, lee documentos y limita el ritmo."""

from __future__ import annotations

import gzip
import logging
import ssl
import threading
import time

import httpx
import pytest

from app.agente import sec

CONTACTO = "analista@example.com"
SUBMISSIONS_URL = "https://data.sec.gov/submissions/CIK0000320193.json"
ARCHIVO_URL = "https://www.sec.gov/Archives/edgar/data/320193/000032019324000123/aapl.htm"


@pytest.fixture(autouse=True)
def _base_limpia(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(sec, "_TICKERS", None)
    monkeypatch.setattr(sec, "_ultimo_envio", 0.0)
    monkeypatch.setattr(sec, "INTERVALO_S", 0.0)


def _mock_http(monkeypatch: pytest.MonkeyPatch, handler) -> None:
    monkeypatch.setattr(sec, "_cliente",
                        lambda: httpx.Client(transport=httpx.MockTransport(handler)))


def test_sin_contacto_no_hace_ninguna_peticion(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("AGENTE_SEC_CONTACTO", raising=False)

    def prohibido(*args: object, **kwargs: object) -> None:
        raise AssertionError("no debe haber peticiones ni turno")

    monkeypatch.setattr(sec, "_cliente", prohibido)
    monkeypatch.setattr(sec, "_turno", prohibido)
    assert sec.configurada() is False
    with pytest.raises(sec.SinContacto):
        sec.recientes("AAPL")
    with pytest.raises(sec.SinContacto):
        sec.texto_filing(ARCHIVO_URL)
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", "   ")
    assert sec.configurada() is False
    with pytest.raises(sec.SinContacto):
        sec.recientes("AAPL")


def test_recientes_lista_presentaciones_y_manda_el_contacto(
        monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", CONTACTO)
    urls: list[str] = []

    def handler(req: httpx.Request) -> httpx.Response:
        urls.append(str(req.url))
        assert req.headers["user-agent"] == f"Vennett {CONTACTO}"
        if str(req.url) == sec.URL_TICKERS:
            return httpx.Response(200, request=req, json={
                "0": {"cik_str": 320193, "ticker": "AAPL", "title": "Apple Inc."},
                "1": {"cik_str": 789019, "ticker": "MSFT", "title": "Microsoft Corp"},
            })
        assert str(req.url) == SUBMISSIONS_URL
        return httpx.Response(200, request=req, json={"filings": {"recent": {
            "form": ["10-K", "10-Q", "8-K"],
            "filingDate": ["2024-11-01", "2024-08-02", "2024-07-15"],
            "accessionNumber": ["0000320193-24-000123", "0000320193-24-000100",
                                "0000320193-24-000090"],
            "primaryDocument": ["aapl.htm", "aapl-10q.htm", "aapl-8k.htm"],
            "reportDate": ["2024-09-28", "2024-06-29", ""],
        }}})

    _mock_http(monkeypatch, handler)
    filas = sec.recientes(" aapl ", limite=2)
    assert len(filas) == 2
    assert filas[0] == {
        "ticker": "AAPL", "cik": 320193, "formulario": "10-K", "fecha": "2024-11-01",
        "fecha_reporte": "2024-09-28", "accesion": "0000320193-24-000123",
        "documento": "aapl.htm",
        "url": "https://www.sec.gov/Archives/edgar/data/320193/000032019324000123/aapl.htm",
    }
    assert filas[1]["formulario"] == "10-Q"
    assert filas[1]["url"].endswith("/000032019324000100/aapl-10q.htm")
    assert urls == [sec.URL_TICKERS, SUBMISSIONS_URL]
    # El mapa de tickers queda en memoria: la segunda consulta no lo vuelve a pedir.
    sec.recientes("AAPL", limite=1)
    assert urls.count(sec.URL_TICKERS) == 1
    assert len(urls) == 3


def test_recientes_rechaza_ticker_desconocido_o_invalido(
        monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", CONTACTO)

    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, request=req, json={
            "0": {"cik_str": 1, "ticker": "AAA"}})

    _mock_http(monkeypatch, handler)
    with pytest.raises(sec.TickerDesconocido):
        sec.recientes("NOEXISTE")
    with pytest.raises(sec.TickerDesconocido):
        sec.recientes("../etc/passwd")


def test_texto_filing_extrae_recorta_y_marca_no_confiable(
        monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", CONTACTO)
    parrafos = "".join(f"<p>Parrafo {i} del documento con contenido suficiente.</p>"
                       for i in range(200))
    html = f"<html><body><article>{parrafos}</article></body></html>".encode()
    pedidas: list[httpx.Request] = []

    def handler(req: httpx.Request) -> httpx.Response:
        pedidas.append(req)
        assert req.headers["user-agent"] == f"Vennett {CONTACTO}"
        return httpx.Response(200, headers={"content-type": "text/html"},
                              content=html, request=req)

    _mock_http(monkeypatch, handler)
    r = sec.texto_filing(ARCHIVO_URL, limite_caracteres=1000)
    assert len(pedidas) == 1
    assert r["url"] == ARCHIVO_URL
    assert r["no_confiable"] is True
    assert "aviso" in r
    assert r["recortado"] is True
    assert len(r["texto"]) == 1000
    assert "Parrafo 0" in r["texto"]


def test_texto_filing_rechaza_urls_fuera_de_edgar(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", CONTACTO)

    def prohibido(*args: object, **kwargs: object) -> None:
        raise AssertionError("no debe pedir URLs fuera de EDGAR")

    monkeypatch.setattr(sec, "_cliente", prohibido)
    for url in [
        "http://www.sec.gov/Archives/edgar/data/320193/1/a.htm",
        "https://example.com/Archives/edgar/data/320193/1/a.htm",
        "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany",
    ]:
        with pytest.raises(sec.UrlNoPermitida):
            sec.texto_filing(url)


def test_texto_filing_vacio_es_error_claro(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", CONTACTO)

    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, headers={"content-type": "text/html"},
                              content=b"<html><body></body></html>", request=req)

    _mock_http(monkeypatch, handler)
    with pytest.raises(sec.SinTexto):
        sec.texto_filing(ARCHIVO_URL)


def test_limita_a_diez_peticiones_por_segundo(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(sec, "INTERVALO_S", 0.1)
    reloj = [1000.0]
    esperas: list[float] = []

    def dormir(s: float) -> None:
        esperas.append(s)
        reloj[0] += s

    monkeypatch.setattr(sec.time, "monotonic", lambda: reloj[0])
    monkeypatch.setattr(sec.time, "sleep", dormir)
    for _ in range(12):
        sec._turno()
    assert len(esperas) == 11
    assert all(e == pytest.approx(0.1) for e in esperas)
    assert sum(esperas) == pytest.approx(1.1)


def test_cada_peticion_pasa_por_el_limitador(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", CONTACTO)
    turnos: list[int] = []
    monkeypatch.setattr(sec, "_turno", lambda: turnos.append(1))

    def handler(req: httpx.Request) -> httpx.Response:
        if str(req.url) == sec.URL_TICKERS:
            return httpx.Response(200, request=req, json={
                "0": {"cik_str": 320193, "ticker": "AAPL"}})
        return httpx.Response(200, request=req, json={"filings": {"recent": {
            "form": ["10-K"], "filingDate": ["2024-11-01"],
            "accessionNumber": ["0000320193-24-000123"],
            "primaryDocument": ["aapl.htm"], "reportDate": ["2024-09-28"]}}})

    _mock_http(monkeypatch, handler)
    sec.recientes("AAPL")
    assert len(turnos) == 2


def test_redireccion_fuera_de_sec_se_rechaza(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", CONTACTO)

    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(302, headers={"location": "https://example.com/x"}, request=req)

    _mock_http(monkeypatch, handler)
    with pytest.raises(sec.UrlNoPermitida):
        sec.texto_filing(ARCHIVO_URL)


def test_respuesta_json_valida_y_errores_http(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", CONTACTO)

    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(503, content=b"no", request=req)

    _mock_http(monkeypatch, handler)
    with pytest.raises(sec.ErrorRespuesta):
        sec.recientes("AAPL")


class _FlujoContado(httpx.SyncByteStream):
    def __init__(self, bloques: list[bytes]) -> None:
        self.bloques = bloques
        self.leidos = 0

    def __iter__(self):
        for bloque in self.bloques:
            self.leidos += len(bloque)
            yield bloque


def _html_documental() -> bytes:
    return (b"<html><body><article><p>Texto suficiente del documento para "
            b"extraerlo con varias palabras seguidas aqui.</p></article></body></html>")


def test_texto_filing_rechaza_travesias_y_barras(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", CONTACTO)

    def prohibido(*args: object, **kwargs: object) -> None:
        raise AssertionError("no debe pedir URLs con travesia")

    monkeypatch.setattr(sec, "_cliente", prohibido)
    for url in [
        "https://www.sec.gov/Archives/edgar/data/../cgi-bin/x.htm",
        "https://www.sec.gov/Archives/edgar/data/320193/%2e%2e/%2e%2e/secret.htm",
        "https://www.sec.gov/Archives/edgar/data/320193/%2E%2E/secret.htm",
        "https://www.sec.gov/Archives/edgar/data/320193/%252e%252e/secret.htm",
        "https://www.sec.gov/Archives/edgar/data\\320193\\a.htm",
        "https://www.sec.gov/Archives/edgar/data/320193/./a.htm",
        "https://data.sec.gov/Archives/edgar/data/320193/1/a.htm",
        "https://www.sec.gov/Archives/edgar/data/320193/1/a\x01.htm",
    ]:
        with pytest.raises(sec.UrlNoPermitida) as exc:
            sec.texto_filing(url)
        assert "cgi-bin" not in str(exc.value)
        assert "secret" not in str(exc.value)


def test_texto_filing_redireccion_dentro_del_archivo_ok(
        monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", CONTACTO)
    pedidas: list[str] = []

    def handler(req: httpx.Request) -> httpx.Response:
        pedidas.append(str(req.url))
        if len(pedidas) == 1:
            return httpx.Response(
                302, headers={"location": "/Archives/edgar/data/320193/0001/b.htm"},
                request=req)
        return httpx.Response(200, headers={"content-type": "text/html"},
                              content=_html_documental(), request=req)

    _mock_http(monkeypatch, handler)
    r = sec.texto_filing(ARCHIVO_URL)
    assert len(pedidas) == 2
    assert r["url"] == ARCHIVO_URL
    assert "Texto suficiente" in r["texto"]


@pytest.mark.parametrize("location", [
    "https://www.sec.gov/cgi-bin/x",
    "https://data.sec.gov/Archives/edgar/data/320193/1/a.htm",
    "../../../../cgi-bin/x",
    "/Archives/edgar/data/320193/%2e%2e/%2e%2e/cgi-bin/x",
])
def test_texto_filing_redireccion_fuera_del_archivo_rechazada(
        location: str, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", CONTACTO)
    pedidas: list[str] = []

    def handler(req: httpx.Request) -> httpx.Response:
        pedidas.append(str(req.url))
        return httpx.Response(302, headers={"location": location}, request=req)

    _mock_http(monkeypatch, handler)
    with pytest.raises(sec.UrlNoPermitida):
        sec.texto_filing(ARCHIVO_URL)
    assert len(pedidas) == 1


def test_texto_filing_descarga_acotada_corta_el_flujo(
        monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", CONTACTO)
    monkeypatch.setattr(sec, "MAX_BYTES", 1024 * 1024)
    bloque = b"<p>" + b"texto " * 40000 + b"</p>"
    flujo = _FlujoContado([b"<html><body><article>"] + [bloque] * 12)

    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, headers={"content-type": "text/html"},
                              stream=flujo, request=req)

    _mock_http(monkeypatch, handler)
    r = sec.texto_filing(ARCHIVO_URL)
    total = 21 + 12 * len(bloque)
    assert flujo.leidos < total
    assert flujo.leidos <= sec.MAX_BYTES + len(bloque)
    assert len(r["texto"]) == sec.MAX_CARACTERES
    assert r["recortado"] is True


def test_texto_filing_gzip_acotado_por_tamano_descomprimido(
        monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", CONTACTO)
    monkeypatch.setattr(sec, "MAX_BYTES", 1024 * 1024)
    parrafos = b"".join(b"<p>Parrafo %d con texto suficiente para extraer.</p>" % i
                         for i in range(30000))
    comprimido = gzip.compress(b"<html><body><article>" + parrafos + b"</article></body></html>")
    trozos = [comprimido[i:i + 65536] for i in range(0, len(comprimido), 65536)]
    flujo = _FlujoContado(trozos)

    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200, headers={"content-type": "text/html", "content-encoding": "gzip"},
            stream=flujo, request=req)

    _mock_http(monkeypatch, handler)
    r = sec.texto_filing(ARCHIVO_URL)
    assert flujo.leidos < len(comprimido)
    assert "Parrafo 0" in r["texto"]


def test_recientes_json_oversized_acotado(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", CONTACTO)
    monkeypatch.setattr(sec, "MAX_BYTES", 1024 * 1024)
    bloque = b"x" * (256 * 1024)
    flujo = _FlujoContado([bloque] * 12)

    def handler(req: httpx.Request) -> httpx.Response:
        if str(req.url) == sec.URL_TICKERS:
            return httpx.Response(200, request=req, json={
                "0": {"cik_str": 320193, "ticker": "AAPL"}})
        return httpx.Response(200, headers={"content-type": "application/json"},
                              stream=flujo, request=req)

    _mock_http(monkeypatch, handler)
    with pytest.raises(sec.ErrorRespuesta):
        sec.recientes("AAPL")
    assert flujo.leidos <= sec.MAX_BYTES + len(bloque)
    assert flujo.leidos < 12 * len(bloque)


def test_texto_filing_tipo_no_admitido_sin_leer(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", CONTACTO)
    flujo = _FlujoContado([_html_documental()])

    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, headers={"content-type": "application/pdf"},
                              stream=flujo, request=req)

    _mock_http(monkeypatch, handler)
    with pytest.raises(sec.ErrorRespuesta):
        sec.texto_filing(ARCHIVO_URL)
    assert flujo.leidos == 0


def test_plazo_total_sec_cubre_la_espera_larga(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", CONTACTO)
    monkeypatch.setattr(sec, "PLAZO_S", 0.2)

    def handler(req: httpx.Request) -> httpx.Response:
        time.sleep(0.6)
        return httpx.Response(200, headers={"content-type": "text/html"},
                              content=_html_documental(), request=req)

    _mock_http(monkeypatch, handler)
    inicio = time.monotonic()
    with pytest.raises(sec.ErrorRespuesta):
        sec.texto_filing(ARCHIVO_URL)
    assert time.monotonic() - inicio < 0.5


def test_error_sec_no_filtra_el_error_crudo(
        monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture) -> None:
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", CONTACTO)

    def handler(req: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("boom secreto sec", request=req)

    _mock_http(monkeypatch, handler)
    with caplog.at_level(logging.WARNING, logger=sec.__name__):
        with pytest.raises(sec.ErrorRespuesta) as exc:
            sec.recientes("AAPL")
    assert "boom" not in str(exc.value)
    assert "secreto" not in str(exc.value)
    assert "boom" in caplog.text


def test_ritmo_con_varios_hilos(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(sec, "INTERVALO_S", 0.05)
    monkeypatch.setattr(sec, "_ultimo_envio", 0.0)
    instantes: list[float] = []
    cerrojo = threading.Lock()

    def trabajo() -> None:
        sec._turno()
        with cerrojo:
            instantes.append(time.monotonic())

    hilos = [threading.Thread(target=trabajo) for _ in range(8)]
    inicio = time.monotonic()
    for hilo in hilos:
        hilo.start()
    for hilo in hilos:
        hilo.join()
    assert len(instantes) == 8
    assert time.monotonic() - inicio >= 0.3
    assert max(instantes) - min(instantes) >= 0.3


def test_texto_filing_acota_tiempo_y_entrada_de_la_extraccion(
        monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", CONTACTO)
    monkeypatch.setattr(sec, "PLAZO_S", 0.2)
    html = b"<p>documento</p>" * 300_000

    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, headers={"content-type": "text/html"},
                              content=html, request=req)

    _mock_http(monkeypatch, handler)
    tamanos: list[int] = []

    def extraccion_lenta(contenido, **kw):
        tamanos.append(len(contenido))
        time.sleep(0.6)
        return "texto"

    monkeypatch.setattr(sec.trafilatura, "extract", extraccion_lenta)
    inicio = time.monotonic()
    with pytest.raises(sec.ErrorRespuesta):
        sec.texto_filing(ARCHIVO_URL)
    assert time.monotonic() - inicio < 0.5
    assert tamanos and tamanos[0] <= sec.MAX_ENTRADA_EXTRACCION


def test_cliente_real_sec_es_https_estricto() -> None:
    cliente = sec._cliente()
    try:
        assert cliente.follow_redirects is False
        assert cliente.trust_env is False
        assert cliente._transport._pool._ssl_context.verify_mode == ssl.CERT_REQUIRED
    finally:
        cliente.close()


def test_recientes_con_plazo_corta_el_mapa_lento(monkeypatch: pytest.MonkeyPatch) -> None:
    """El plazo por llamada incluye el mapa de tickers: si EDGAR tarda en darlo, la llamada
    se corta en su plazo y no en el general."""
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", CONTACTO)

    def handler(req: httpx.Request) -> httpx.Response:
        time.sleep(3.0)
        return httpx.Response(200, request=req, json={"0": {"cik_str": 774376, "ticker": "PEP"}})

    _mock_http(monkeypatch, handler)
    inicio = time.monotonic()
    with pytest.raises(sec.ErrorRespuesta, match="timed out"):
        sec.recientes("PEP", plazo_s=0.3)
    assert time.monotonic() - inicio < 2.0


def test_recientes_con_plazo_reparte_mapa_y_submissions(monkeypatch: pytest.MonkeyPatch) -> None:
    """Mapa rápido y submissions lentas: el mismo plazo cubre las dos peticiones."""
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", CONTACTO)

    def handler(req: httpx.Request) -> httpx.Response:
        if str(req.url) == sec.URL_TICKERS:
            return httpx.Response(200, request=req,
                                  json={"0": {"cik_str": 774376, "ticker": "PEP"}})
        time.sleep(3.0)
        return httpx.Response(200, request=req, json={"filings": {"recent": {}}})

    _mock_http(monkeypatch, handler)
    inicio = time.monotonic()
    with pytest.raises(sec.ErrorRespuesta, match="timed out"):
        sec.recientes("PEP", plazo_s=0.3)
    assert time.monotonic() - inicio < 2.0


def test_recientes_sin_plazo_conserva_el_general(monkeypatch: pytest.MonkeyPatch) -> None:
    """Los demás usos de `recientes` no pasan plazo: sigue mandando PLAZO_S."""
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", CONTACTO)
    monkeypatch.setattr(sec, "PLAZO_S", 0.3)

    def handler(req: httpx.Request) -> httpx.Response:
        if str(req.url) == sec.URL_TICKERS:
            return httpx.Response(200, request=req,
                                  json={"0": {"cik_str": 774376, "ticker": "PEP"}})
        time.sleep(3.0)
        return httpx.Response(200, request=req, json={"filings": {"recent": {}}})

    _mock_http(monkeypatch, handler)
    inicio = time.monotonic()
    with pytest.raises(sec.ErrorRespuesta, match="timed out"):
        sec.recientes("PEP")
    assert time.monotonic() - inicio < 2.0
