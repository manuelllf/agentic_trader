"""Mapa de rutas cambiadas a jobs: ante la duda corre todo.

Solo stdlib: lo usa el job de cambios antes de decidir saltos.
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys

TODOS = {"backend_lint", "backend_tests", "backend_audit", "frontend",
         "frontend_guard", "mobile"}
_CERO = "0" * 40


def _jobs_de(ruta: str) -> set[str]:
    if ruta.startswith(".github/") or "/" not in ruta:
        return set(TODOS)
    if ruta == "frontend/src/lib/contrato/rutas.json":
        # tests/test_contrato_rutas.py lo lee y lo contrasta con el backend.
        return {"frontend", "backend_tests"}
    if ruta.startswith("backend/"):
        if ruta in ("backend/pyproject.toml", "backend/uv.lock"):
            return {"backend_lint", "backend_tests", "backend_audit"}
        if ruta.startswith(("backend/app/liga/", "backend/tests/liga/")):
            return {"backend_lint", "backend_tests"}
        if ruta.startswith(("backend/app/", "backend/tests/", "backend/sql/",
                            "backend/scripts/")):
            return {"backend_tests"}
        return {"backend_lint", "backend_tests", "backend_audit"}
    if ruta.startswith("frontend/"):
        jobs = {"frontend"}
        if ruta.startswith("frontend/src/app/(liga)/"):
            jobs.add("frontend_guard")
        # test_estilos_web y test_indexnow leen estos ficheros de la web;
        # test_recuperacion_2fa contrasta los enlaces de sus correos con estas rutas.
        if ruta in ("frontend/src/app/(liga)/estrategias/estilos.json",
                    "frontend/src/lib/enlaces/enlaces.ts",
                    "frontend/src/i18n/rutas.ts",
                    "frontend/src/app/(acceso)/recuperar-acceso/page.tsx",
                    "frontend/src/app/(liga)/entrar/page.tsx") or ruta.startswith(
                "frontend/public/"):
            jobs.add("backend_tests")
        return jobs
    if ruta.startswith("mobile/"):
        return {"mobile"}
    if ruta.startswith("packages/liga-contrato/"):
        # El backend regenera su openapi; web y app consumen sus tipos.
        return {"frontend", "mobile", "backend_tests"}
    if ruta.startswith("packages/"):
        if ruta.split("/")[1] in ("textos", "tokens", "liga-dominio"):
            return {"frontend", "mobile"}
        return set(TODOS)
    return set(TODOS)


def jobs_para(cambiados: set[str]) -> set[str]:
    jobs: set[str] = set()
    for ruta in cambiados:
        jobs |= _jobs_de(ruta)
    return jobs


def decide(evento, antes, sha, cambiados) -> set[str]:
    if evento != "push" or not antes or antes == _CERO or not sha:
        return set(TODOS)
    return jobs_para(cambiados)


def _git(*args: str) -> bool:
    return subprocess.run(["git", *args], capture_output=True,
                          check=False).returncode == 0


def _diff(antes: str, sha: str) -> set[str] | None:
    # Sin base o con force push (antes no es ancestro) no se acierta el mapa.
    if antes == _CERO or not _git("cat-file", "-e", antes + "^{commit}"):
        return None
    if not _git("merge-base", "--is-ancestor", antes, sha):
        return None
    res = subprocess.run(["git", "diff", "--name-only", antes, sha],
                         capture_output=True, text=True, check=False)
    if res.returncode != 0:
        return None
    return {ln.strip() for ln in res.stdout.splitlines() if ln.strip()}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--evento", default=os.environ.get("GITHUB_EVENT_NAME", ""))
    parser.add_argument("--antes", default=os.environ.get("BASE_SHA", ""))
    parser.add_argument("--sha", default=os.environ.get("GITHUB_SHA", ""))
    parser.add_argument("--files", default="")
    args = parser.parse_args(argv)
    if args.files:
        from pathlib import Path
        cambiados = {ln.strip() for ln in Path(args.files).read_text(
            encoding="utf-8").splitlines() if ln.strip()}
        jobs = decide(args.evento, args.antes, args.sha, cambiados)
    elif args.evento != "push":
        jobs = set(TODOS)
    else:
        cambiados = _diff(args.antes, args.sha)
        jobs = set(TODOS) if cambiados is None else jobs_para(cambiados)
    salida = os.environ.get("GITHUB_OUTPUT", "")
    for job in sorted(TODOS):
        valor = "true" if job in jobs else "false"
        print(f"{job}={valor}")
        if salida:
            with open(salida, "a", encoding="utf-8") as fh:
                fh.write(f"{job}={valor}\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
