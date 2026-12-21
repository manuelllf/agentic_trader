"""El reparto en shards debe cubrir cada fichero una sola vez y ser estable."""

from __future__ import annotations

import importlib.util
from pathlib import Path

_RAIZ = Path(__file__).resolve().parents[2]
_RUTA = _RAIZ / ".github" / "ci" / "shards.py"


def _modulo():
    spec = importlib.util.spec_from_file_location("shards_ci", _RUTA)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_cada_fichero_cae_en_exactamente_un_shard() -> None:
    mod = _modulo()
    ficheros = sorted(str(p.relative_to(_RAIZ / "backend"))
                       for p in (_RAIZ / "backend" / "tests").rglob("test_*.py"))
    assert len(ficheros) > 100
    for total in (1, 2, 4, 7):
        shards = mod.asignar(ficheros, {}, total)
        planos = [f for shard in shards for f in shard]
        assert sorted(planos) == ficheros
        assert len(set(planos)) == len(planos)


def test_los_ficheros_lentos_no_se_juntan_en_el_mismo_shard() -> None:
    mod = _modulo()
    tiempos = {"a.py": 36.0, "b.py": 12.0, "c.py": 11.0, "d.py": 10.0}
    shards = mod.asignar(sorted(tiempos), tiempos, 4, defecto=1.0)
    assert [len(s) for s in shards] == [1, 1, 1, 1]
    assert sorted(s[0] for s in shards) == ["a.py", "b.py", "c.py", "d.py"]


def test_lo_desconocido_usa_el_defecto_y_el_empate_es_determinista() -> None:
    mod = _modulo()
    ficheros = ["z.py", "a.py", "m.py"]
    uno = mod.asignar(ficheros, {"a.py": 5.0}, 2, defecto=2.0)
    dos = mod.asignar(list(reversed(ficheros)), {"a.py": 5.0}, 2, defecto=2.0)
    assert uno == dos
    assert mod.asignar(ficheros, {"a.py": 5.0}, 2, defecto=2.0) == uno


def test_las_claves_del_fichero_de_tiempos_son_rutas_de_tests() -> None:
    mod = _modulo()
    tiempos = mod.cargar_tiempos(_RAIZ / ".github" / "ci" / "tiempos.json")
    assert tiempos
    for ruta, segundos in tiempos.items():
        assert ruta.startswith("tests/") and ruta.endswith(".py")
        assert segundos > 0
