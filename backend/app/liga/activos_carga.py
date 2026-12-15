"""Carga histórica del catálogo de la calculadora de activos: una sola vez y a mano.

    python -m app.liga.activos_carga --dry-run     # baja y cuenta, sin escribir nada
    python -m app.liga.activos_carga               # baja 10 años y los guarda en precio_cierre

Descarga por tandas pequeñas con pausa y reintentos, porque `precios.descargar` corta a los 10 s y
devuelve vacío si Yahoo tarda. Se puede repetir: guarda por (ticker, día) y salta lo ya cargado.
Después, la recarga diaria de `liga_diario` lo mantiene al día.
"""

from __future__ import annotations

import argparse
import logging
import sys
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Literal

from sqlalchemy import bindparam, text
from sqlalchemy.orm import Session

from app import precios
from app.liga import activos, activos_catalogo
from app.liga.activos import hace_anios
from app.liga.procesos.comun import Fabrica, fabrica_sistema, hoy_bolsa

logger = logging.getLogger(__name__)

ANIOS = 10
TANDA = 15
PAUSA_S = 5.0
REINTENTOS = 3
# Un ticker cuyo primer cierre guardado cae en estos días desde el inicio pedido ya tiene su
# historia entera (el inicio puede ser fin de semana o festivo).
_MARGEN_DE_INICIO = timedelta(days=10)

Estado = Literal["cargado", "ya_cargado", "sin_datos"]


@dataclass
class FilaInforme:
    ticker: str
    estado: Estado
    descargadas: int = 0
    primer_dia: date | None = None
    ultimo_dia: date | None = None
    en_bd: int | None = None     # filas en la BD tras guardar (no en dry-run)


def _ya_cargados(db: Session, tickers: list[str], desde: date) -> set[str]:
    return {t for t, (primero, _ultimo) in activos.rangos(db, tickers).items()
            if primero <= desde + _MARGEN_DE_INICIO}


def _descargar(tanda: list[str], desde: date, reintentos: int, pausa_s: float,
               dormir: Callable[[float], None]) -> dict[str, list[precios.Cierre]]:
    """Pide la tanda y repite solo con los tickers que no llegaron, esperando más cada vez."""
    obtenidos: dict[str, list[precios.Cierre]] = {}
    faltan = list(tanda)
    for intento in range(reintentos):
        if intento:
            dormir(pausa_s * intento)
        obtenidos.update(precios.descargar(faltan, desde))
        faltan = [t for t in tanda if t not in obtenidos]
        if not faltan:
            break
    return obtenidos


_FILAS = text("select ticker, count(*) as filas from precio_cierre where ticker in :tickers "
              "group by ticker").bindparams(bindparam("tickers", expanding=True))


def _filas_en_bd(db: Session, tickers: list[str]) -> dict[str, int]:
    return {f.ticker: f.filas for f in db.execute(_FILAS, {"tickers": tickers})}


def cargar(fabrica: Fabrica = fabrica_sistema, *, tickers: list[str] | None = None,
           anios: int = ANIOS, tanda: int = TANDA, pausa_s: float = PAUSA_S,
           reintentos: int = REINTENTOS, dry_run: bool = False, hoy: date | None = None,
           dormir: Callable[[float], None] = time.sleep) -> list[FilaInforme]:
    """Baja el catálogo (o `tickers`) desde hace `anios` años y devuelve una fila por ticker."""
    desde = hace_anios(hoy or hoy_bolsa(), anios)
    db = fabrica()
    try:
        lista = list(dict.fromkeys(tickers or activos_catalogo.tickers(db)))
        hechos = _ya_cargados(db, lista, desde) if lista else set()
        informe = {t: FilaInforme(t, "ya_cargado") for t in lista if t in hechos}
        pendientes = [t for t in lista if t not in hechos]
        for i in range(0, len(pendientes), tanda):
            if i:
                dormir(pausa_s)
            grupo = pendientes[i:i + tanda]
            bajados = _descargar(grupo, desde, reintentos, pausa_s, dormir)
            for t in grupo:
                informe[t] = _guardar(db, t, bajados.get(t), dry_run)
        if not dry_run:
            for t, n in _filas_en_bd(db, lista).items():
                informe[t].en_bd = n
        return [informe[t] for t in lista]
    finally:
        db.close()


def _guardar(db: Session, ticker: str, cierres: list[precios.Cierre] | None,
             dry_run: bool) -> FilaInforme:
    if not cierres:
        return FilaInforme(ticker, "sin_datos")
    if not dry_run:
        precios.guardar(db, ticker, cierres)
    return FilaInforme(ticker, "cargado", len(cierres), cierres[0].dia, cierres[-1].dia)


def formatear(informe: list[FilaInforme], dry_run: bool) -> str:
    """La tabla de filas por ticker y primer día con datos, y el resumen."""
    lineas = [f"{'TICKER':<10}{'ESTADO':<12}{'BAJADAS':>8}  {'PRIMER DÍA':<12}{'ÚLTIMO':<12}"
              f"{'EN BD':>6}"]
    for f in informe:
        lineas.append(f"{f.ticker:<10}{f.estado:<12}{f.descargadas:>8}  "
                      f"{str(f.primer_dia or '-'):<12}{str(f.ultimo_dia or '-'):<12}"
                      f"{'-' if f.en_bd is None else f.en_bd:>6}")
    estados = ("cargado", "ya_cargado", "sin_datos")
    cuenta = {e: sum(f.estado == e for f in informe) for e in estados}
    sin = [f.ticker for f in informe if f.estado == "sin_datos"]
    lineas.append(f"{'Simulación: no se ha escrito nada. ' if dry_run else ''}"
                  f"{cuenta['cargado']} cargados, {cuenta['ya_cargado']} ya cargados, "
                  f"{cuenta['sin_datos']} sin datos{': ' + ', '.join(sin) if sin else ''}.")
    return "\n".join(lineas)


def _argumentos(argv: list[str] | None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Carga histórica del catálogo de la calculadora.")
    p.add_argument("--dry-run", action="store_true", help="baja y cuenta, sin guardar")
    p.add_argument("--anios", type=int, default=ANIOS)
    p.add_argument("--tanda", type=int, default=TANDA, choices=range(10, 21),
                   metavar="10-20", help="tickers por descarga")
    p.add_argument("--pausa", type=float, default=PAUSA_S, help="segundos entre tandas")
    p.add_argument("--reintentos", type=int, default=REINTENTOS)
    p.add_argument("--tickers", help="solo estos, separados por comas (para repetir los fallidos)")
    return p.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = _argumentos(argv)
    tickers = [t.strip().upper() for t in args.tickers.split(",") if t.strip()] \
        if args.tickers else None
    informe = cargar(tickers=tickers, anios=args.anios, tanda=args.tanda, pausa_s=args.pausa,
                     reintentos=args.reintentos, dry_run=args.dry_run)
    print(formatear(informe, args.dry_run))
    return 1 if any(f.estado == "sin_datos" for f in informe) else 0


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    sys.exit(main())
