"""El mapa de rutas cambiadas a jobs: un falso salto es peor que no ahorrar."""

from __future__ import annotations

import importlib.util
from pathlib import Path

_RAIZ = Path(__file__).resolve().parents[2]
_RUTA = _RAIZ / ".github" / "ci" / "cambios.py"
_TODO = {"backend_lint", "backend_tests", "backend_audit", "frontend",
         "frontend_guard", "mobile"}


def _modulo():
    spec = importlib.util.spec_from_file_location("cambios_ci", _RUTA)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _jobs(*rutas: str) -> set[str]:
    return _modulo().jobs_para(set(rutas))


def test_solo_backend_no_arrastra_frontend_ni_mobile() -> None:
    assert _jobs("backend/app/liga/rutas.py") == {"backend_lint", "backend_tests"}
    assert _jobs("backend/app/agente/ciclo.py") == {"backend_tests"}
    assert _jobs("backend/tests/liga/test_x.py") == {"backend_lint", "backend_tests"}
    assert _jobs("backend/tests/test_x.py") == {"backend_tests"}


def test_las_dependencias_de_deps_arrastran_la_auditoria() -> None:
    esperado = {"backend_lint", "backend_tests", "backend_audit"}
    assert _jobs("backend/pyproject.toml") == esperado
    assert _jobs("backend/uv.lock") == esperado


def test_solo_frontend_no_arrastra_backend_salvo_el_contrato_de_rutas() -> None:
    assert _jobs("frontend/src/app/page.tsx") == {"frontend"}
    assert _jobs("frontend/src/app/(liga)/page.tsx") == {"frontend", "frontend_guard"}
    assert _jobs("frontend/src/lib/contrato/rutas.json") == {"frontend", "backend_tests"}


def test_los_ficheros_de_la_web_que_lee_el_backend_lo_arrastran() -> None:
    assert _jobs("frontend/src/app/(liga)/estrategias/estilos.json") == {
        "frontend", "frontend_guard", "backend_tests"}
    assert _jobs("frontend/public/0123abcd.txt") == {"frontend", "backend_tests"}
    assert _jobs("frontend/src/lib/enlaces/enlaces.ts") == {"frontend", "backend_tests"}
    assert _jobs("frontend/src/app/(liga)/entrar/page.tsx") == {
        "frontend", "frontend_guard", "backend_tests"}


def test_ninguna_prueba_lee_de_la_web_sin_estar_en_el_mapa() -> None:
    """Una prueba nueva que lea `frontend/` obliga a mapear esa ruta antes de poder saltarse."""
    lectoras = {f.name for f in (_RAIZ / "backend" / "tests").rglob("test_*.py")
                if 'parents[' in (t := f.read_text(encoding="utf-8"))
                and ('/ "frontend' in t or '"frontend/' in t) and not f.name.startswith("test_ci_")}
    assert lectoras == {"test_contrato_rutas.py", "test_estilos_web.py", "test_indexnow.py",
                        "test_recuperacion_2fa.py"}


def test_solo_mobile_no_arrastra_al_resto() -> None:
    assert _jobs("mobile/src/pantalla.tsx") == {"mobile"}


def test_cada_paquete_arrastra_a_quien_lo_importa() -> None:
    assert _jobs("packages/textos/messages/es/app.json") == {"frontend", "mobile"}
    assert _jobs("packages/tokens/tokens.json") == {"frontend", "mobile"}
    assert _jobs("packages/liga-dominio/src/x.ts") == {"frontend", "mobile"}
    assert _jobs("packages/liga-contrato/openapi-liga.json") == {
        "frontend", "mobile", "backend_tests"}


def test_ante_la_duda_corre_todo() -> None:
    for ruta in (".github/workflows/ci.yml", ".github/ci/shards.py", "package.json",
                 "server.json", "README.md", "ruta/nueva/desconocida.txt"):
        assert _jobs(ruta) == _TODO, ruta


def test_segundo_push_demandas_sin_cambios_no_salta_nada() -> None:
    mod = _modulo()
    assert mod.jobs_para(set()) == set()
    assert mod.decide("workflow_dispatch", "abc", "def", set()) == _TODO
    assert mod.decide("pull_request", "abc", "def", {"frontend/src/x.tsx"}) == _TODO
    assert mod.decide("push", None, "def", {"frontend/src/x.tsx"}) == _TODO
    assert mod.decide("push", "0" * 40, "def", {"frontend/src/x.tsx"}) == _TODO
    assert mod.decide("push", "abc", "def", {"frontend/src/x.tsx"}) == {"frontend"}
