"""Reparte los test_*.py en shards equilibrados por duracion medida.

Solo stdlib: corre en CI antes de instalar dependencias.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

# Pared media por fichero en la medicion (2,81 s): lo no medido vale esto.
DEFECTO = 2.8


def cargar_tiempos(ruta: Path) -> dict[str, float]:
    if not ruta.exists():
        return {}
    datos = json.loads(ruta.read_text(encoding="utf-8"))
    return {str(k): float(v) for k, v in datos.items()}


def asignar(ficheros, tiempos: dict[str, float], total: int,
            defecto: float = DEFECTO) -> list[list[str]]:
    if total < 1:
        raise ValueError("total debe ser al menos 1")
    # El mas lento primero al shard menos cargado: empate por nombre e indice.
    orden = sorted(ficheros, key=lambda f: (-tiempos.get(f, defecto), f))
    shards: list[list[str]] = [[] for _ in range(total)]
    cargas = [0.0] * total
    for fichero in orden:
        destino = min(range(total), key=lambda i: (cargas[i], i))
        shards[destino].append(fichero)
        cargas[destino] += tiempos.get(fichero, defecto)
    return [sorted(s) for s in shards]


def duracion(shard, tiempos: dict[str, float], defecto: float = DEFECTO) -> float:
    return sum(tiempos.get(f, defecto) for f in shard)


def main(argv=None) -> int:
    aqui = Path(__file__).resolve().parent
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--shard", type=int, required=True)
    parser.add_argument("--total", type=int, default=4)
    parser.add_argument("--tests", type=Path, default=Path("backend/tests"))
    parser.add_argument("--tiempos", type=Path, default=aqui / "tiempos.json")
    parser.add_argument("--report", action="store_true")
    args = parser.parse_args(argv)
    tiempos = cargar_tiempos(args.tiempos)
    ficheros = sorted(str(p.relative_to(args.tests.parent))
                       for p in args.tests.rglob("test_*.py"))
    shards = asignar(ficheros, tiempos, args.total)
    if args.report:
        for i, shard in enumerate(shards):
            print(f"shard {i}: {len(shard)} ficheros, "
                  f"{duracion(shard, tiempos):.1f} s estimados")
        return 0
    if not 0 <= args.shard < args.total:
        parser.error("--shard fuera de rango")
    for fichero in shards[args.shard]:
        print(fichero)
    return 0


if __name__ == "__main__":
    sys.exit(main())
