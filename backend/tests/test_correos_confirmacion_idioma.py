"""Los correos de confirmación en inglés llevan a las páginas en inglés."""

from app.config import settings
from app.criptico import rutas as criptico_rutas
from app.liga import rutas_blog

BASE = settings.url_publica


def _capturar(monkeypatch, modulo):  # noqa: ANN001
    llamadas = []

    def enviar(destino, asunto, texto, html):
        llamadas.append((destino, asunto, texto, html))
        return True

    monkeypatch.setattr(modulo.correo, "enviar", enviar)
    return llamadas


def test_confirmacion_del_criptico_en_ingles(monkeypatch) -> None:  # noqa: ANN001
    llamadas = _capturar(monkeypatch, criptico_rutas)
    criptico_rutas._correo_confirmacion(  # noqa: SLF001
        "ana@ejemplo.com", "en", "alta-token", "baja-token")
    _, _, texto, html = llamadas[0]
    assert f"{BASE}/en/criptico/confirm?token=alta-token" in texto
    assert f"{BASE}/en/criptico/unsubscribe?token=baja-token" in texto
    assert f"{BASE}/en/criptico/confirm?token=alta-token" in html
    assert f"{BASE}/en/criptico/unsubscribe?token=baja-token" in html
    assert "/en/criptico/confirmar" not in texto
    assert "/en/criptico/baja" not in texto


def test_confirmacion_del_boletin_en_ingles(monkeypatch) -> None:  # noqa: ANN001
    llamadas = _capturar(monkeypatch, rutas_blog)
    rutas_blog._correo_confirmacion(  # noqa: SLF001
        "ana@ejemplo.com", "en", "alta-token", "baja-token")
    _, _, texto, html = llamadas[0]
    assert f"{BASE}/en/blog/newsletter/confirm?token=alta-token" in texto
    assert f"{BASE}/en/blog/newsletter/unsubscribe?token=baja-token" in texto
    assert f"{BASE}/en/blog/newsletter/confirm?token=alta-token" in html
    assert f"{BASE}/en/blog/newsletter/unsubscribe?token=baja-token" in html
    assert "/en/blog/boletin" not in texto


def test_confirmacion_del_criptico_en_espanol_no_cambia(monkeypatch) -> None:  # noqa: ANN001
    llamadas = _capturar(monkeypatch, criptico_rutas)
    criptico_rutas._correo_confirmacion(  # noqa: SLF001
        "ana@ejemplo.com", "es", "alta-token", "baja-token")
    _, _, texto, html = llamadas[0]
    assert f"{BASE}/criptico/confirmar?token=alta-token" in texto
    assert f"{BASE}/criptico/baja?token=baja-token" in texto
    assert "/en/criptico" not in texto
