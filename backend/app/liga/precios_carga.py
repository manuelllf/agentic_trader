"""Cinco años de cierres diarios de todas las empresas de la última foto completa.

    python -m app.liga.precios_carga --tickers NVDA,MSFT --dry-run   # prueba con unos pocos
    python -m app.liga.precios_carga                                 # carga entera (~5.700)

Solo inserta días que faltan: nunca reescribe el cierre ni el dividendo de un día ya guardado
(los resultados de la liga dependen de ellos); de un día guardado solo se corrige el split si
traía uno vacío o 1 y la fuente trae uno real, como en la hoja de empresa. Una tanda descarga en
un hilo mientras el principal escribe la anterior (como mucho dos tandas en memoria) y hay una
única conexión de escritura. Se puede repetir: lo ya cargado se salta y la corrida continúa
donde iba. El mantenimiento de cada noche (`mantener`) trae solo los últimos días de los
tickers que ya tienen historia y que nadie más refresca.
"""

from __future__ import annotations

import argparse
import json
import logging
import math
import sys
import threading
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Literal

from sqlalchemy import bindparam, text
from sqlalchemy.orm import Session

from app import precios
from app.liga import activos
from app.liga.activos import hace_anios
from app.liga.hoja_empresa import _ultima_sesion_cerrada
from app.liga.procesos.comun import (
    ErrorProceso,
    Fabrica,
    fabrica_sistema,
    hoy_bolsa,
    sesion,
)
from app.liga.procesos.comun import (
    candado as candado_proceso,
)

logger = logging.getLogger(__name__)

ANIOS = 5
TANDA = 50
HILOS = 8
PAUSA_S = 1.0
REINTENTOS_S = (10, 30, 60)          # esperas solo si la tanda parece limitada
PAUSA_REINTENTO_CORTO_S = 1.0         # un reintento corto para los pocos que falten
SIN_DATOS_DIAS = 30                   # un ticker sin datos no se reintenta en este plazo
CLAVE_SIN_DATOS = "precios.sin_datos"  # memoria en liga.ajustes: {"tickers": {ticker: dia}}
CLAVE_COMPLETOS = "precios.completos"  # rangos enteros ya pedidos y respondidos: {ticker: desde}
CLAVE_VISTO = "precios.mantenimiento_visto"  # ultima noche que el mantenimiento pregunto por ticker
PARADO_DIAS = 180        # sin filas nuevas en este plazo, el mantenimiento pregunta poco
TOPE_REFRESCO_DIAS = 800  # ventana maxima de una noche para un ticker parado hace anos
MALAS_PARA_PARAR = 3                  # tandas malas seguidas antes de parar limpio
UMBRAL_FALTANTES = 0.20               # más del 20 % sin datos (tras reintentar) es mala
ESCRITURA_LENTA_S = 20.0              # escribir una tanda tarda más que esto: base lenta
PAUSA_TRAS_LENTA_S = 10.0             # pausa extra tras una escritura lenta
TOPE_BD_BYTES = 6_000_000_000         # por encima de 6 GB no se escribe nada
_MARGEN_INICIO = timedelta(days=10)
_REFRESCO_DIAS = 45

Estado = Literal["cargado", "ya_cargado", "sin_datos", "parado"]


@dataclass
class FilaInforme:
    ticker: str
    estado: Estado
    descargadas: int = 0
    nuevas: int = 0
    primer_dia: date | None = None
    ultimo_dia: date | None = None


@dataclass
class Informe:
    filas: list[FilaInforme] = field(default_factory=list)
    parada: str | None = None
    segundos: float = 0.0
    primera_tanda: int = 0
    ultima_tanda: int = 0
    tandas_totales: int = 0

    @property
    def cargados(self) -> int:
        return sum(f.estado == "cargado" for f in self.filas)

    @property
    def ya_cargados(self) -> int:
        return sum(f.estado == "ya_cargado" for f in self.filas)

    @property
    def sin_datos(self) -> int:
        return sum(f.estado == "sin_datos" for f in self.filas)

    @property
    def parados(self) -> int:
        return sum(f.estado == "parado" for f in self.filas)

    escritas: int = 0
    splits_distintos: dict[str, int] = field(default_factory=dict)

    @property
    def filas_escritas(self) -> int:
        return self.escritas or sum(f.nuevas for f in self.filas)

    def resumen(self) -> dict:
        return {"cargados": self.cargados, "ya_cargados": self.ya_cargados,
                "parados": self.parados,
                "sin_datos": self.sin_datos, "filas_escritas": self.filas_escritas,
                "minutos": round(self.segundos / 60, 2),
                "primera_tanda": self.primera_tanda, "ultima_tanda": self.ultima_tanda,
                "tandas_totales": self.tandas_totales, "parada": self.parada,
                "splits_distintos": dict(self.splits_distintos)}

    def formatear(self, dry_run: bool = False) -> str:
        lineas = [f"{'Simulación: no se ha escrito nada. ' if dry_run else ''}"
                  f"{self.cargados} cargados, {self.ya_cargados} ya cargados, "
                  f"{self.sin_datos} sin datos, {self.filas_escritas} filas escritas, "
                  f"{self.segundos / 60:.1f} minutos, "
                  f"tanda {self.ultima_tanda} de {self.tandas_totales} "
                  f"(primera {self.primera_tanda})."]
        if self.splits_distintos:
            total = sum(self.splits_distintos.values())
            nombres = ", ".join(sorted(self.splits_distintos)[:20])
            lineas.append(f"Splits distintos en la fuente (sin tocar): {total} filas "
                          f"en {len(self.splits_distintos)} tickers ({nombres}).")
        if self.parada:
            lineas.append(self.parada)
        return "\n".join(lineas)


_ESTADO: dict = {"en_marcha": False, "tanda": 0, "tandas": 0, "ultimo": None, "error": None}
_ESTADO_LOCK = threading.Lock()


def estado() -> dict:
    with _ESTADO_LOCK:
        return {"en_marcha": _ESTADO["en_marcha"], "tanda": _ESTADO["tanda"],
                "tandas": _ESTADO["tandas"], "ultimo": _ESTADO["ultimo"],
                "error": _ESTADO["error"]}


def _anotar_progreso(tanda: int, tandas: int) -> None:
    with _ESTADO_LOCK:
        _ESTADO.update(en_marcha=True, tanda=tanda, tandas=tandas, error=None)


def _anotar_fin(informe: Informe) -> None:
    with _ESTADO_LOCK:
        _ESTADO.update(en_marcha=False, tanda=informe.ultima_tanda,
                       tandas=informe.tandas_totales, ultimo=informe.resumen(), error=None)


def _anotar_error(exc: BaseException) -> None:
    with _ESTADO_LOCK:
        _ESTADO.update(en_marcha=False, error=str(exc)[:300])


def _tamano_bd(db: Session) -> int:
    if db.get_bind().dialect.name != "postgresql":
        return 0
    return int(db.execute(text("select pg_database_size(current_database())")).scalar() or 0)


def _leer_memoria(db: Session, clave: str) -> dict[str, str]:
    try:
        fila = db.execute(text("select valor from liga.ajustes where clave = :c"),
                          {"c": clave}).one_or_none()
    except Exception:
        return {}
    if fila is None:
        return {}
    valor = fila[0]
    if isinstance(valor, str):
        try:
            valor = json.loads(valor)
        except Exception:
            return {}
    if not isinstance(valor, dict) or not isinstance(valor.get("tickers"), dict):
        return {}
    return {str(t): str(f) for t, f in valor["tickers"].items()}


def _guardar_memoria(db: Session, clave: str, memoria: dict[str, str]) -> None:
    valor = json.dumps({"tickers": memoria})
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text(
            "insert into liga.ajustes (clave, valor) values (:c, cast(:v as jsonb)) "
            "on conflict (clave) do update set valor = excluded.valor, actualizado = now()"),
            {"c": clave, "v": valor})
    else:
        db.execute(text("delete from liga.ajustes where clave = :c"), {"c": clave})
        db.execute(text("insert into liga.ajustes (clave, valor) values (:c, :v)"),
                   {"c": clave, "v": valor})


def _ya_cargado(ticker: str, rangos: dict, completos: dict[str, str], desde: date) -> bool:
    # Probado, no adivinado: el primer dia guardado esta en el inicio pedido, o una carga
    # anterior pidio el rango entero para este ticker y quedo registrada en la misma escritura.
    if ticker in rangos and rangos[ticker][0] <= desde + _MARGEN_INICIO:
        return True
    pedido = completos.get(ticker)
    return bool(pedido) and date.fromisoformat(pedido) <= desde + _MARGEN_INICIO


def universo(db: Session) -> list[str]:
    """Los tickers de la ultima foto completa: el mismo universo que acepta la hoja."""
    return [str(f[0]).upper() for f in db.execute(text("""
        select distinct ticker from fundamentals_snapshot
        where foto_id = (select id from foto where estado = 'completa'
                         order by fin desc, id desc limit 1)
        order by ticker
    """))]


def vista_previa(fabrica: Fabrica = fabrica_sistema) -> dict:
    with sesion(fabrica) as db:
        lista = universo(db)
        desde = hace_anios(hoy_bolsa(), ANIOS)
        rangos = activos.rangos(db, lista) if lista else {}
        esperada = _ultima_sesion_cerrada()
        completos = _leer_memoria(db, CLAVE_COMPLETOS)
        pendientes = [t for t in lista
                      if not _ya_cargado(t, rangos, completos, desde)]
        guardadas = 0
        if pendientes:
            guardadas = int(db.execute(text(
                "select count(*) from precio_cierre where dia >= :d and ticker in :ts"
            ).bindparams(bindparam("ts", expanding=True)), {"d": desde, "ts": pendientes}).scalar())
        return {"tickers": len(lista), "ya_cargados": len(lista) - len(pendientes),
                "pendientes": len(pendientes), "filas_guardadas": guardadas,
                "filas_estimadas": max(0, len(pendientes) * 1255 - guardadas),
                "desde": desde.isoformat(), "esperada": esperada.isoformat()}


def _descargar_tanda(grupo: list[str], desde: date, hilos: int,
                     dormir: Callable[[float], None]
                     ) -> tuple[dict[str, list[precios.Cierre]], list[str], bool, bool]:
    # Solo red, sin conexion. Devuelve (obtenidos, faltan, mala, error_limite): mala solo si
    # el proveedor parece limitado (error o mas del 20 % faltante), no si faltan pocos.
    obtenidos: dict[str, list[precios.Cierre]] = {}
    error_limite = False

    def intento(faltan: list[str]) -> list[str]:
        nonlocal error_limite
        try:
            resueltos = precios.descargar(faltan, desde, hilos=hilos)
        except Exception:
            logger.exception("La fuente fallo al descargar %d tickers", len(faltan))
            error_limite = True
            resueltos = {}
        for ticker, filas in (resueltos or {}).items():
            if filas:
                obtenidos[ticker] = filas
        return [t for t in grupo if t not in obtenidos]

    faltan = intento(list(grupo))
    if faltan and not error_limite and len(faltan) <= UMBRAL_FALTANTES * len(grupo):
        dormir(PAUSA_REINTENTO_CORTO_S)
        faltan = intento(faltan)
    elif faltan:
        for espera in REINTENTOS_S:
            dormir(espera)
            faltan = intento(faltan)
            if not faltan:
                break
    mala = error_limite or len(faltan) > UMBRAL_FALTANTES * len(grupo)
    return obtenidos, faltan, mala, error_limite


def _escribir_lote(db: Session, lote: dict[str, list[precios.Cierre]],
                   por_dia: dict[str, dict[date, precios.Cierre]], esperada: date,
                   dry_run: bool,
                   completos: dict[str, str] | None = None) -> tuple[dict[str, int],
                                                       dict[str, int], int]:
    """Inserta solo dias nuevos (el resto de filas no se toca) y cuenta splits distintos.

    Con `completos`, el registro del rango pedido va en esta misma transaccion que las filas."""
    nuevos: list[tuple[str, precios.Cierre]] = []
    splits_distintos: dict[str, int] = {}
    for ticker, filas in lote.items():
        for c in filas:
            if c.dia > esperada or not math.isfinite(c.cierre) or c.cierre <= 0:
                continue
            previo = por_dia.get(ticker, {}).get(c.dia)
            if previo is None:
                nuevos.append((ticker, c))
            elif math.isfinite(c.split or 1) and not math.isclose(
                    float(previo.split or 1), float(c.split or 1), abs_tol=2e-6):
                splits_distintos[ticker] = splits_distintos.get(ticker, 0) + 1
    por_ticker = {ticker: sum(1 for t, _c in nuevos if t == ticker) for ticker in lote}
    if dry_run:
        return por_ticker, splits_distintos, len(nuevos)
    insertadas = precios.guardar_lote(db, nuevos) if nuevos else 0
    if completos:
        _guardar_memoria(db, CLAVE_COMPLETOS, completos)
    db.commit()
    return por_ticker, splits_distintos, insertadas


def _dias_guardados(db: Session, tickers: list[str],
                    desde: date) -> dict[str, dict[date, precios.Cierre]]:
    if not tickers:
        return {}
    salida: dict[str, dict[date, precios.Cierre]] = {}
    for f in db.execute(text(
            "select ticker, dia, cierre, dividendo, split from precio_cierre "
            "where ticker in :ts and dia >= :d order by ticker, dia"
        ).bindparams(bindparam("ts", expanding=True)), {"ts": tickers, "d": desde}):
        dia = f.dia if isinstance(f.dia, date) else date.fromisoformat(str(f.dia)[:10])
        salida.setdefault(str(f.ticker).upper(), {})[dia] = precios.Cierre(
            dia, float(f.cierre), float(f.dividendo or 0), float(f.split or 1))
    return salida


def _ejecutar(fabrica: Fabrica, lista: list[str], *, desde_fijo: date | None,
              refresco: bool, tanda: int, hilos: int, pausa_s: float, dry_run: bool,
              hoy: date, dormir: Callable[[float], None],
              reloj: Callable[[], float]) -> Informe:
    tandas = [lista[i:i + tanda] for i in range(0, len(lista), tanda)]
    informe = Informe(tandas_totales=len(tandas))
    inicio = reloj()
    lote_hilos = hilos
    pausa = pausa_s
    malas_seguidas = 0
    ralentizado = False
    executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="precios-descarga")

    def clasificar(grupo: list[str]) -> tuple[list[str], date, frozenset[str]]:
        # Devuelve (pendientes, desde, sin_filas): sin_filas, los pendientes sin ninguna fila.
        rangos = activos.rangos(db, grupo) if grupo else {}
        if refresco:
            # El mantenimiento nunca salta por memoria: lo que tiene historia se pide siempre,
            # salvo el parado de hace meses ya preguntado hace poco (ver CLAVE_VISTO).
            pendientes = []
            for t in grupo:
                ultimo = rangos.get(t, (None, None))[1]
                visto_el = visto.get(t)
                if ultimo is not None and ultimo < hoy - timedelta(days=PARADO_DIAS) \
                        and visto_el and (hoy - date.fromisoformat(visto_el)).days < SIN_DATOS_DIAS:
                    informe.filas.append(FilaInforme(t, "parado"))
                else:
                    pendientes.append(t)
            desde = min((rangos[t][1] - timedelta(days=_REFRESCO_DIAS)
                         for t in pendientes if t in rangos),
                        default=hoy - timedelta(days=_REFRESCO_DIAS))
            desde = max(desde, hoy - timedelta(days=TOPE_REFRESCO_DIAS))
            return pendientes, desde, frozenset()
        pendientes = []
        sin_filas: set[str] = set()
        for t in grupo:
            if _ya_cargado(t, rangos, completos, desde_fijo):
                informe.filas.append(FilaInforme(t, "ya_cargado"))
            elif t in frescos and t not in rangos:
                informe.filas.append(FilaInforme(t, "sin_datos"))
            else:
                pendientes.append(t)
                if t not in rangos:
                    sin_filas.add(t)
        return pendientes, desde_fijo or hoy, frozenset(sin_filas)

    try:
        with candado_proceso("precios", fabrica):
            db = fabrica()
            try:
                if not dry_run and _tamano_bd(db) > TOPE_BD_BYTES:
                    raise ErrorProceso(
                        "La base de datos supera los 6 GB: no se escribe nada.")
                esperada = _ultima_sesion_cerrada()
                memoria = {} if refresco else _leer_memoria(db, CLAVE_SIN_DATOS)
                completos = {} if refresco else _leer_memoria(db, CLAVE_COMPLETOS)
                visto = _leer_memoria(db, CLAVE_VISTO) if refresco else {}
                frescos = {t for t, f in memoria.items()
                           if f and (hoy - date.fromisoformat(f)).days < SIN_DATOS_DIAS}
                elegibles: set[str] = set()
                obtenidos_todos: set[str] = set()
                intentos_refresco: set[str] = set()
                _anotar_progreso(0, len(tandas))
                futuro = None
                preparado: tuple[list[str], date, frozenset[str]] | None = None
                for idx, grupo in enumerate(tandas):
                    numero = idx + 1
                    if preparado is None:
                        pendientes, desde, sin_filas = clasificar(grupo)
                    else:
                        pendientes, desde, sin_filas = preparado
                        preparado = None
                    intentos_refresco.update(pendientes)
                    if futuro is None and pendientes:
                        futuro = executor.submit(
                            _descargar_tanda, pendientes, desde, lote_hilos, dormir)
                    if futuro is not None:
                        obtenidos, faltan, mala, error_limite = futuro.result()
                    else:
                        obtenidos, faltan, mala, error_limite = {}, [], False, False
                    obtenidos_todos.update(obtenidos)
                    if not refresco and not error_limite:
                        # La fuente respondio: el que no existe se recuerda 30 dias. Con error
                        # o en mantenimiento no se recuerda a nadie (se reintenta en la siguiente).
                        elegibles.update(t for t in faltan if t in sin_filas)
                    if mala:
                        malas_seguidas += 1
                        if not ralentizado:
                            ralentizado = True
                            lote_hilos = 4
                            pausa = max(pausa_s * 4, pausa_s)
                    else:
                        malas_seguidas = 0
                    parar = malas_seguidas >= MALAS_PARA_PARAR
                    futuro_sig = None
                    if idx + 1 < len(tandas) and not parar:
                        if idx:
                            dormir(pausa)
                        preparado = clasificar(tandas[idx + 1])
                        if preparado[0]:
                            futuro_sig = executor.submit(
                                _descargar_tanda, preparado[0], preparado[1], lote_hilos, dormir)
                    por_dia = _dias_guardados(db, pendientes, desde) if pendientes else {}
                    antes = reloj()
                    if obtenidos:
                        if not refresco and not dry_run and desde_fijo is not None:
                            for t in obtenidos:
                                # Solo la barra de hoy sin cerrar no prueba que haya historia.
                                if any(c.dia <= esperada for c in obtenidos[t]):
                                    completos[t] = desde_fijo.isoformat()
                        por_ticker, splits, insertadas = _escribir_lote(
                            db, obtenidos, por_dia, esperada, dry_run,
                            None if refresco or dry_run else completos)
                    else:
                        por_ticker, splits, insertadas = {}, {}, 0
                    duracion = reloj() - antes
                    for t, n in splits.items():
                        informe.splits_distintos[t] = informe.splits_distintos.get(t, 0) + n
                    escritas_batch = insertadas if not dry_run else sum(por_ticker.values())
                    informe.escritas += escritas_batch
                    for t in pendientes:
                        if t in obtenidos:
                            filas_t = [c for c in obtenidos[t] if c.dia <= esperada]
                            informe.filas.append(FilaInforme(
                                t, "cargado", len(filas_t), por_ticker.get(t, 0),
                                filas_t[0].dia if filas_t else None,
                                filas_t[-1].dia if filas_t else None))
                        else:
                            informe.filas.append(FilaInforme(t, "sin_datos"))
                    informe.ultima_tanda = numero
                    informe.primera_tanda = informe.primera_tanda or numero
                    _anotar_progreso(numero, len(tandas))
                    if parar:
                        informe.parada = (
                            f"Parada limpia en la tanda {numero} de {len(tandas)}: "
                            f"{MALAS_PARA_PARAR} tandas malas seguidas "
                            f"({len(faltan)} de {len(pendientes)} sin datos en la ultima). "
                            "Relanzar continua donde iba.")
                        break
                    if duracion > ESCRITURA_LENTA_S:
                        dormir(PAUSA_TRAS_LENTA_S)
                    futuro = futuro_sig
                if not dry_run:
                    if refresco:
                        visto_nuevo = dict(visto)
                        for t in intentos_refresco:
                            visto_nuevo[t] = hoy.isoformat()
                        _guardar_memoria(db, CLAVE_VISTO, visto_nuevo)
                    else:
                        nuevos_memoria = {t: f for t, f in memoria.items()
                                          if t not in obtenidos_todos and t not in {
                                              fi.ticker for fi in informe.filas
                                              if fi.estado == "ya_cargado"}}
                        nuevos_memoria.update({t: hoy.isoformat() for t in elegibles})
                        _guardar_memoria(db, CLAVE_SIN_DATOS, nuevos_memoria)
                    db.commit()
            except BaseException:
                db.rollback()
                raise
            finally:
                db.close()
    finally:
        executor.shutdown(wait=True, cancel_futures=True)
        informe.segundos = reloj() - inicio
        _anotar_fin(informe)
    informe.filas.sort(key=lambda f: f.ticker)
    return informe


def cargar(fabrica: Fabrica = fabrica_sistema, *, tickers: list[str] | None = None,
           limite: int | None = None, anios: int = ANIOS, tanda: int = TANDA,
           hilos: int = HILOS, pausa_s: float = PAUSA_S, dry_run: bool = False,
           hoy: date | None = None, dormir: Callable[[float], None] = time.sleep,
           reloj: Callable[[], float] = time.monotonic) -> Informe:
    """Baja `anios` años de cada ticker (o de `tickers`, recortando a `limite` si se da)."""
    hoy_d = hoy or hoy_bolsa()
    if tickers is None:
        with sesion(fabrica) as db:
            lista = universo(db)
    else:
        lista = list(dict.fromkeys(t.strip().upper() for t in tickers if t.strip()))
    if limite is not None:
        lista = lista[:limite]
    return _ejecutar(fabrica, lista, desde_fijo=hace_anios(hoy_d, anios), refresco=False,
                     tanda=tanda, hilos=hilos, pausa_s=pausa_s, dry_run=dry_run, hoy=hoy_d,
                     dormir=dormir, reloj=reloj)


def mantener(fabrica: Fabrica = fabrica_sistema, excluir: frozenset[str] | set[str] = frozenset(),
             *, tanda: int = TANDA, hilos: int = HILOS, pausa_s: float = PAUSA_S,
             dormir: Callable[[float], None] = time.sleep,
             reloj: Callable[[], float] = time.monotonic) -> dict:
    """Ultimos dias de los tickers con historia que nadie mas refresca, en tandas."""
    hoy = hoy_bolsa()
    with sesion(fabrica) as db:
        ultimos = {str(f[0]).upper(): (f[1] if isinstance(f[1], date)
                                       else date.fromisoformat(str(f[1])[:10]))
                   for f in db.execute(text(
                       "select ticker, max(dia) from precio_cierre group by ticker"))}
    # Recientes primero y parados al final: una tanda no mezcla un parado de anos con vecinos.
    lista = [t for t in ultimos if t not in excluir]
    lista.sort(key=lambda t: (ultimos[t] < hoy - timedelta(days=PARADO_DIAS),
                              -ultimos[t].toordinal(), t))
    informe = _ejecutar(fabrica, lista, desde_fijo=None, refresco=True, tanda=tanda,
                        hilos=hilos, pausa_s=pausa_s, dry_run=False, hoy=hoy,
                        dormir=dormir, reloj=reloj)
    return {"tickers": len(informe.filas), **informe.resumen()}


def _argumentos(argv: list[str] | None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Carga de precios de todas las empresas.")
    p.add_argument("--limite", type=int, default=None, help="solo los primeros N tickers")
    p.add_argument("--tickers", help="solo estos, separados por comas")
    p.add_argument("--dry-run", action="store_true", help="baja y cuenta, sin escribir")
    return p.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO)
    args = _argumentos(argv)
    tickers = [t.strip().upper() for t in args.tickers.split(",") if t.strip()] \
        if args.tickers else None
    try:
        informe = cargar(fabrica_sistema, tickers=tickers, limite=args.limite,
                         dry_run=args.dry_run)
    except ErrorProceso as e:
        print(str(e))
        return 1
    print(informe.formatear(args.dry_run))
    return 1 if informe.parada else 0


if __name__ == "__main__":
    sys.exit(main())
