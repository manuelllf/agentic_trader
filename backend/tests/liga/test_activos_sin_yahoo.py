"""Ninguna visita a la calculadora de activos puede llamar a Yahoo: los módulos del endpoint no
importan `yfinance`, ni directa ni transitivamente. Cada comprobación va en un proceso nuevo para
que lo que importaron otros tests no cuente."""

from __future__ import annotations

import ast
import subprocess
import sys
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[2]
CON_YFINANCE = 42
MODULOS_DEL_ENDPOINT = ["app.liga.rutas_activos", "app.liga.activos", "app.liga.activos_catalogo"]


def _importa_yfinance(modulos: list[str]) -> bool:
    codigo = ("import importlib, sys\n"
              f"for m in {modulos!r}:\n    importlib.import_module(m)\n"
              f"sys.exit({CON_YFINANCE} if 'yfinance' in sys.modules else 0)")
    codigo_salida = subprocess.run([sys.executable, "-c", codigo], cwd=RAIZ, check=False,
                                   capture_output=True).returncode
    # Un fallo al importar también sale con código distinto de 0: no cuenta como «importa».
    assert codigo_salida in (0, CON_YFINANCE), "no se pudieron importar los módulos"
    return codigo_salida == CON_YFINANCE


def test_el_modulo_del_endpoint_no_importa_yfinance() -> None:
    assert not _importa_yfinance(MODULOS_DEL_ENDPOINT)


def test_la_comprobacion_detecta_un_import_transitivo_de_yfinance() -> None:
    # `app.tracking` importa `yfinance` al cargarse: si esto no lo ve, el test de arriba no vale.
    assert _importa_yfinance(["app.tracking"])
    assert _importa_yfinance([*MODULOS_DEL_ENDPOINT, "app.tracking"])


@pytest.mark.parametrize("modulo", MODULOS_DEL_ENDPOINT)
def test_el_codigo_no_importa_yfinance_ni_usa_las_funciones_que_descargan(modulo: str) -> None:
    arbol = ast.parse((RAIZ / (modulo.replace(".", "/") + ".py")).read_text(encoding="utf-8"))
    importados = {a.name.split(".")[0] for n in ast.walk(arbol) if isinstance(n, ast.Import)
                  for a in n.names}
    importados |= {(n.module or "").split(".")[0] for n in ast.walk(arbol)
                   if isinstance(n, ast.ImportFrom)}
    usados = {n.attr for n in ast.walk(arbol) if isinstance(n, ast.Attribute)}
    usados |= {n.id for n in ast.walk(arbol) if isinstance(n, ast.Name)}
    assert "yfinance" not in importados
    assert not usados & {"descargar", "al_dia"}
