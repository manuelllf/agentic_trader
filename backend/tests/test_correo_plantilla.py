"""La plantilla de correo enlaza cada versión en su idioma."""

from app import correo_plantilla
from app.config import settings

BASE = settings.url_publica


def _render(idioma, ruta="/mias"):
    return correo_plantilla.render(
        idioma=idioma, asunto="Asunto", intro="Intro", enlace_texto="Ver",
        ruta=ruta, pie="Pie", ajustes_texto="Ajustes", legal_texto="Legal")


def test_correo_en_ingles_lleva_el_logo_y_lo_legal_a_su_version():
    texto, html = _render("en")
    assert f'href="{BASE}/en/liga"' in html
    assert f"{BASE}/en/legal/notice" in html
    assert f'href="{BASE}/legal/aviso"' not in html
    assert f'href="{BASE}/liga"' not in html


def test_correo_en_ingles_traduce_la_ruta_de_la_liga():
    texto, html = _render("en", ruta="/liga")
    assert f'href="{BASE}/en/liga"' in html
    assert f"{BASE}/en/liga" in texto
    assert f'href="{BASE}/liga"' not in html


def test_correo_en_espanol_no_cambia():
    texto, html = _render("es", ruta="/liga")
    assert f'href="{BASE}/liga"' in html
    assert f"{BASE}/legal/aviso" in html
    assert "/en/legal/notice" not in html
    assert "/en/liga" not in html
