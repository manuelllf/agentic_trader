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
