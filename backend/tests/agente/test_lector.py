"""Lector web: solo https a IP publicas, sin redirecciones privadas ni descargas grandes."""

from __future__ import annotations

import gzip
import logging
import ssl
import time

import httpx
import pytest

from app.agente import lector

HTML_LARGO = (
    "<html><body><article><h1>Titulo</h1>"
    + "".join(f"<p>Parrafo {i} con texto suficiente para extraer del articulo.</p>"
              for i in range(300))
    + "</article></body></html>"
)


def _sin_cliente() -> httpx.Client:
    raise AssertionError("no debe abrir cliente")


def _sin_resolver(host: str, port: int) -> list[str]:
    raise AssertionError(f"no debe resolver {host}")


def test_rechaza_http_y_direcciones_privadas_sin_pedir_nada(
        monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(lector, "_resolver", _sin_resolver)
    monkeypatch.setattr(lector, "_cliente", _sin_cliente)
    for url in [
        "http://example.com/",
        "https://127.0.0.1/",
        "https://169.254.169.254/latest/meta-data/",
        "https://10.0.0.5/",
        "https://[::1]/",
        "https://[::ffff:127.0.0.1]/",
        "https://user:clave@example.com/",
        "https://[fec0::1]/",
        "https://192.88.99.1/",
        "https://100.64.0.1/",
        "https://example.com:8443/",
        "https://example.com:80/",
        "https://example.com/\x01",
        "https://example.com/\x1f",
        "https://example.com/\x7f",
        "https://exa\x0bmple.com/",
    ]:
        with pytest.raises(lector.UrlNoPermitida):
            lector.leer(url)


@pytest.mark.parametrize(
    "ip", ["127.0.0.1", "169.254.169.254", "10.1.2.3", "::1", "fec0::1",
           "192.88.99.1", "100.64.0.1"])
def test_rechaza_nombres_que_resuelven_a_ips_privadas(
        ip: str, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(lector, "_resolver", lambda host, port: [ip])
    monkeypatch.setattr(lector, "_cliente", _sin_cliente)
    with pytest.raises(lector.UrlNoPermitida):
        lector.leer("https://interno.test/datos")


def test_lee_html_publico_pinando_la_ip_resuelta_y_recorta(
        monkeypatch: pytest.MonkeyPatch) -> None:
    pedidas: list[httpx.Request] = []

    def handler(req: httpx.Request) -> httpx.Response:
        pedidas.append(req)
        return httpx.Response(200, headers={"content-type": "text/html"},
                              content=HTML_LARGO.encode(), request=req)

    monkeypatch.setattr(lector, "_resolver", lambda host, port: ["93.184.216.34"])
    monkeypatch.setattr(lector, "_cliente",
                        lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    r = lector.leer("https://noticias.test/a?b=1")
    assert len(pedidas) == 1
    req = pedidas[0]
    assert str(req.url) == "https://93.184.216.34/a?b=1"
    assert req.headers["host"] == "noticias.test"
    assert req.extensions["sni_hostname"] == "noticias.test"
    assert r["url"] == "https://noticias.test/a?b=1"
    assert r["no_confiable"] is True
    assert r["recortado"] is True
    assert len(r["texto"]) == lector.MAX_CARACTERES
    assert "Parrafo 0" in r["texto"]


def test_redireccion_a_direccion_privada_se_rechaza_antes_de_seguirla(
        monkeypatch: pytest.MonkeyPatch) -> None:
    pedidas: list[httpx.Request] = []

    def handler(req: httpx.Request) -> httpx.Response:
        pedidas.append(req)
        return httpx.Response(302, headers={"location": "https://interno.test/privado"},
                              request=req)

    def resolver(host: str, port: int) -> list[str]:
        return ["93.184.216.34"] if host == "publico.test" else ["10.0.0.7"]

    monkeypatch.setattr(lector, "_resolver", resolver)
    monkeypatch.setattr(lector, "_cliente",
                        lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    with pytest.raises(lector.UrlNoPermitida):
        lector.leer("https://publico.test/x")
    assert len(pedidas) == 1


def test_redireccion_a_http_se_rechaza(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(lector, "_resolver", lambda host, port: ["93.184.216.34"])
    pedidas: list[httpx.Request] = []

    def handler(req: httpx.Request) -> httpx.Response:
        pedidas.append(req)
        return httpx.Response(301, headers={"location": "http://publico.test/x"}, request=req)

    monkeypatch.setattr(lector, "_cliente",
                        lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    with pytest.raises(lector.UrlNoPermitida):
        lector.leer("https://publico.test/x")
    assert len(pedidas) == 1


def test_cuerpo_de_tres_megas_por_content_length_se_rechaza(
        monkeypatch: pytest.MonkeyPatch) -> None:
    cuerpo = b"x" * (3 * 1024 * 1024)

    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, headers={"content-type": "text/html"},
                              content=cuerpo, request=req)

    monkeypatch.setattr(lector, "_resolver", lambda host, port: ["93.184.216.34"])
    monkeypatch.setattr(lector, "_cliente",
                        lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    with pytest.raises(lector.RespuestaDemasiadoGrande):
        lector.leer("https://grande.test/")


def test_cuerpo_de_tres_megas_en_stream_se_corta_sin_descargarlo_entero(
        monkeypatch: pytest.MonkeyPatch) -> None:
    class Flujo(httpx.SyncByteStream):
        def __init__(self) -> None:
            self.leidos = 0

        def __iter__(self):
            bloque = b"a" * (256 * 1024)
            for _ in range(12):
                self.leidos += len(bloque)
                yield bloque

    flujo = Flujo()

    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, headers={"content-type": "text/html"},
                              stream=flujo, request=req)

    monkeypatch.setattr(lector, "_resolver", lambda host, port: ["93.184.216.34"])
    monkeypatch.setattr(lector, "_cliente",
                        lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    with pytest.raises(lector.RespuestaDemasiadoGrande):
        lector.leer("https://grande.test/")
    assert flujo.leidos <= lector.MAX_BYTES + 256 * 1024
    assert flujo.leidos < 3 * 1024 * 1024


def test_paywall_por_estado_es_error_claro(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(lector, "_resolver", lambda host, port: ["93.184.216.34"])

    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(402, content=b"pay", request=req)

    monkeypatch.setattr(lector, "_cliente",
                        lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    with pytest.raises(lector.Paywall):
        lector.leer("https://pago.test/")


def test_paywall_por_marcas_en_html_es_error_claro(monkeypatch: pytest.MonkeyPatch) -> None:
    html = (b'<html><head><script type="application/ld+json">'
            b'{"isAccessibleForFree": false}</script></head>'
            b'<body><article><p>Texto de relleno suficiente para extraer algo.</p>'
            b'</article></body></html>')
    monkeypatch.setattr(lector, "_resolver", lambda host, port: ["93.184.216.34"])

    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, headers={"content-type": "text/html"},
                              content=html, request=req)

    monkeypatch.setattr(lector, "_cliente",
                        lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    with pytest.raises(lector.Paywall):
        lector.leer("https://pago.test/")


def test_extraccion_vacia_es_error_claro(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(lector, "_resolver", lambda host, port: ["93.184.216.34"])

    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, headers={"content-type": "text/html"},
                              content=b"<html><body></body></html>", request=req)

    monkeypatch.setattr(lector, "_cliente",
                        lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    with pytest.raises(lector.SinTexto):
        lector.leer("https://vacia.test/")


def test_tiempo_agotado_es_error_claro(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(lector, "_resolver", lambda host, port: ["93.184.216.34"])

    def handler(req: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("lento", request=req)

    monkeypatch.setattr(lector, "_cliente",
                        lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    with pytest.raises(lector.TiempoAgotado):
        lector.leer("https://lenta.test/")


class _FlujoContado(httpx.SyncByteStream):
    def __init__(self, bloques: list[bytes]) -> None:
        self.bloques = bloques
        self.leidos = 0

    def __iter__(self):
        for bloque in self.bloques:
            self.leidos += len(bloque)
            yield bloque


def test_gzip_rechazado_sin_leer_el_cuerpo(monkeypatch: pytest.MonkeyPatch) -> None:
    comprimido = gzip.compress(b"<html><body><article><p>Texto texto texto.</p>"
                                b"</article></body></html>")
    flujo = _FlujoContado([comprimido])
    pedidas: list[httpx.Request] = []

    def handler(req: httpx.Request) -> httpx.Response:
        pedidas.append(req)
        return httpx.Response(
            200, headers={"content-type": "text/html", "content-encoding": "gzip"},
            stream=flujo, request=req)

    monkeypatch.setattr(lector, "_resolver", lambda host, port: ["93.184.216.34"])
    monkeypatch.setattr(lector, "_cliente",
                        lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    with pytest.raises(lector.ErrorLectura):
        lector.leer("https://gzip.test/")
    assert pedidas[0].headers["accept-encoding"] == "identity"
    assert flujo.leidos == 0


@pytest.mark.parametrize("tipo", ["application/pdf", None])
def test_tipo_contenido_no_html_rechazado_sin_leer(
        tipo: str | None, monkeypatch: pytest.MonkeyPatch) -> None:
    flujo = _FlujoContado([b"<html><body><p>Texto texto texto.</p></body></html>"])
    cabeceras = {} if tipo is None else {"content-type": tipo}

    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, headers=cabeceras, stream=flujo, request=req)

    monkeypatch.setattr(lector, "_resolver", lambda host, port: ["93.184.216.34"])
    monkeypatch.setattr(lector, "_cliente",
                        lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    with pytest.raises(lector.ErrorLectura):
        lector.leer("https://tipo.test/")
    assert flujo.leidos == 0


def test_acepta_application_xhtml(monkeypatch: pytest.MonkeyPatch) -> None:
    html = (b"<html><body><article><p>Texto suficiente para extraer del "
            b"articulo con varias palabras seguidas aqui.</p></article></body></html>")

    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200, headers={"content-type": "application/xhtml+xml; charset=utf-8"},
            content=html, request=req)

    monkeypatch.setattr(lector, "_resolver", lambda host, port: ["93.184.216.34"])
    monkeypatch.setattr(lector, "_cliente",
                        lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    assert "Texto suficiente" in lector.leer("https://xhtml.test/")["texto"]


def test_content_length_oversized_deja_el_flujo_sin_leer(
        monkeypatch: pytest.MonkeyPatch) -> None:
    flujo = _FlujoContado([b"a" * 1024])

    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, headers={
            "content-type": "text/html",
            "content-length": str(lector.MAX_BYTES + 1),
        }, stream=flujo, request=req)

    monkeypatch.setattr(lector, "_resolver", lambda host, port: ["93.184.216.34"])
    monkeypatch.setattr(lector, "_cliente",
                        lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    with pytest.raises(lector.RespuestaDemasiadoGrande):
        lector.leer("https://grande.test/")
    assert flujo.leidos == 0


def test_plazo_total_cubre_la_espera_de_cabeceras(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(lector, "PLAZO_S", 0.2)
    html = (b"<html><body><article><p>Texto suficiente para extraer del "
            b"articulo con varias palabras seguidas aqui.</p></article></body></html>")

    def handler(req: httpx.Request) -> httpx.Response:
        time.sleep(0.6)
        return httpx.Response(200, headers={"content-type": "text/html"},
                              content=html, request=req)

    monkeypatch.setattr(lector, "_resolver", lambda host, port: ["93.184.216.34"])
    monkeypatch.setattr(lector, "_cliente",
                        lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    inicio = time.monotonic()
    with pytest.raises(lector.TiempoAgotado):
        lector.leer("https://lenta.test/")
    assert time.monotonic() - inicio < 0.5


def test_redireccion_a_puerto_no_443_se_rechaza(monkeypatch: pytest.MonkeyPatch) -> None:
    pedidas: list[httpx.Request] = []

    def handler(req: httpx.Request) -> httpx.Response:
        pedidas.append(req)
        return httpx.Response(
            302, headers={"location": "https://publico.test:8443/x"}, request=req)

    monkeypatch.setattr(lector, "_resolver", lambda host, port: ["93.184.216.34"])
    monkeypatch.setattr(lector, "_cliente",
                        lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    with pytest.raises(lector.UrlNoPermitida):
        lector.leer("https://publico.test/x")
    assert len(pedidas) == 1


def test_error_no_filtra_la_ip_resuelta(
        monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture) -> None:
    monkeypatch.setattr(lector, "_resolver", lambda host, port: ["10.0.0.7"])
    monkeypatch.setattr(lector, "_cliente", _sin_cliente)
    with caplog.at_level(logging.WARNING, logger=lector.__name__):
        with pytest.raises(lector.UrlNoPermitida) as exc:
            lector.leer("https://interno.test/datos")
    assert "10.0.0.7" not in str(exc.value)
    assert "10.0.0.7" in caplog.text


def test_error_de_red_no_filtra_el_error_crudo(
        monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture) -> None:
    def handler(req: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("boom 93.184.216.34 secreto", request=req)

    monkeypatch.setattr(lector, "_resolver", lambda host, port: ["93.184.216.34"])
    monkeypatch.setattr(lector, "_cliente",
                        lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    with caplog.at_level(logging.WARNING, logger=lector.__name__):
        with pytest.raises(lector.ErrorLectura) as exc:
            lector.leer("https://falla.test/")
    assert "boom" not in str(exc.value)
    assert "93.184.216.34" not in str(exc.value)
    assert "secreto" not in str(exc.value)
    assert "boom" in caplog.text


def test_cliente_real_es_https_estricto() -> None:
    cliente = lector._cliente()
    try:
        assert cliente.follow_redirects is False
        assert cliente.trust_env is False
        assert cliente._transport._pool._ssl_context.verify_mode == ssl.CERT_REQUIRED
    finally:
        cliente.close()
