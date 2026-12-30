"""Los estilos de las páginas públicas (estilos.json) son los del constructor.

Si cambia un estilo en el backend, la web lo muestra igual, o esta prueba falla.
"""

import json
from pathlib import Path

from app.liga.estrategias import _estilos_catalogo

RUTA = (Path(__file__).resolve().parents[3] / "frontend" / "src" / "app" / "(liga)" / "estrategias"
        / "estilos.json")


def test_estilos_web_son_los_del_constructor():
    assert json.loads(RUTA.read_text(encoding="utf-8")) == _estilos_catalogo()


def _textos(lang):
    ruta = (Path(__file__).resolve().parents[3] / "packages" / "textos" / "messages"
            / lang / "estrategias.json")
    return json.loads(ruta.read_text(encoding="utf-8"))


def test_la_tesis_de_calidad_explica_los_pesos_de_la_opcion_a():
    # calidad: negocio 50, precio 20, deuda 20, pronto 10 (opción A de la tarjeta).
    es = _textos("es")["estr_estilo_calidad_tesis_texto"]
    en = _textos("en")["estr_estilo_calidad_tesis_texto"]
    assert "dos veces y media" in es and "cinco veces" in es
    assert "el doble que el precio" not in es
    assert "two and a half" in en and "five times" in en
    assert "twice the weight" not in en
