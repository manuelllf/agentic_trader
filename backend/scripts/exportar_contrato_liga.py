"""Exporta el contrato de la liga (rutas /liga/*) a packages/liga-contrato/openapi-liga.json.

La web y la app generan sus tipos desde ese fichero. CI comprueba que sale igual que el commiteado.
"""

import json
import re
from pathlib import Path

from app.main import app

RAIZ = Path(__file__).resolve().parents[2]
SALIDA = RAIZ / "packages" / "liga-contrato" / "openapi-liga.json"
_REF = re.compile(r"#/components/schemas/([^\"]+)")


def _referencias(objeto) -> set[str]:
    return set(_REF.findall(json.dumps(objeto, sort_keys=True)))


def contrato_liga() -> dict:
    esquema = app.openapi()
    rutas = {ruta: v for ruta, v in esquema["paths"].items() if ruta.startswith("/liga")}
    todos = esquema.get("components", {}).get("schemas", {})
    # Solo los esquemas que alcanzan las rutas de la liga, con cierre transitivo.
    pendientes = list(_referencias(rutas))
    usados: set[str] = set()
    while pendientes:
        nombre = pendientes.pop()
        if nombre in usados or nombre not in todos:
            continue
        usados.add(nombre)
        pendientes.extend(_referencias(todos[nombre]))
    return {
        "openapi": esquema["openapi"],
        "info": {"title": "Vennett · liga", "version": esquema["info"]["version"]},
        "paths": dict(sorted(rutas.items())),
        "components": {"schemas": {n: todos[n] for n in sorted(usados)}},
    }


def main() -> None:
    SALIDA.parent.mkdir(parents=True, exist_ok=True)
    texto = json.dumps(contrato_liga(), indent=2, ensure_ascii=False, sort_keys=True) + "\n"
    SALIDA.write_text(texto, encoding="utf-8")
    print(f"escrito {SALIDA.relative_to(RAIZ)}")


if __name__ == "__main__":
    main()
