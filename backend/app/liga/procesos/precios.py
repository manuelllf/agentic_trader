"""Control manual del cargador de precios de todas las empresas desde /admin.

La corrida va en un hilo aparte (dura unos minutos): el candado del propio cargador impide dos a la
vez y el progreso se lee en `estado()`.
"""

from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable
from datetime import datetime

from app.liga import activos_catalogo, gestion, precios_carga
from app.liga.motor import calendario
from app.liga.procesos.comun import (
    Fabrica,
    ProcesoOcupado,
    auditar,
    candado,
    fabrica_sistema,
    hoy_bolsa,
    sesion,
)

AJUSTE_MANTENIMIENTO = "procesos.precios.auto"

logger = logging.getLogger(__name__)


def estado(fabrica: Fabrica = fabrica_sistema) -> dict:  # noqa: ARG001
    return precios_carga.estado()


def vista_previa(fabrica: Fabrica = fabrica_sistema) -> dict:
    return precios_carga.vista_previa(fabrica)


def _correr(fabrica: Fabrica, actor: str | None) -> None:
    try:
        informe = precios_carga.cargar(fabrica)
    except Exception as e:
        precios_carga._anotar_error(e)
        logger.exception("Fallo el cargador de precios de todas las empresas")
        return
    try:
        with sesion(fabrica) as db:
            auditar(db, "proceso.precios", None, informe.resumen(), actor)
            db.commit()
    except Exception:
        logger.exception("No se pudo auditar la carga de precios")


def ejecutar(fabrica: Fabrica = fabrica_sistema, actor: str | None = None) -> dict:
    if precios_carga.estado()["en_marcha"]:
        raise ProcesoOcupado("El proceso «precios» ya está en marcha.")
    threading.Thread(target=_correr, args=(fabrica, actor), daemon=True,
                     name="precios-todas").start()
    return {"en_marcha": True}


ESPERA_DIARIO_S = 300          # pausa entre intentos de turno frente al diario
ESPERAS_DIARIO_MAX = 12          # 12 x 5 min = hasta 60 min esperando al cierre de la liga


def _diario_libre(fabrica: Fabrica) -> bool:
    try:
        with candado("diario", fabrica):
            return True
    except ProcesoOcupado:
        return False


def _fallo(fabrica: Fabrica, detalle: dict, cuerpo: str) -> None:
    try:
        with sesion(fabrica) as db:
            auditar(db, "proceso.precios_mantenimiento.fallo", None, detalle, None)
            db.commit()
    except Exception:
        logger.exception("No se pudo auditar el fallo del mantenimiento de precios")
    try:
        from app import push

        with sesion(fabrica) as db:
            push.send_to_all(db, title="Vennett: fallo el mantenimiento de precios",
                             body=cuerpo[:140], url="/admin", tag="agentic-precios")
    except Exception:
        logger.exception("Tampoco se pudo avisar por push")


def job(fabrica: Fabrica = fabrica_sistema, ahora: datetime | None = None,
        dormir: Callable[[float], None] = time.sleep) -> dict | None:
    """El del scheduler (19:00 ET, tras diario, cierre y foto): solo en día de bolsa y con su
    interruptor. Espera su turno si el diario aun corre (hasta 60 min); un fallo —excepcion,
    parada o sin turno— deja auditoria .fallo y un push; la noche siguiente lo rellena."""
    if not calendario.es_dia_de_bolsa(hoy_bolsa(ahora)):
        return None
    try:
        if not gestion._ajuste_booleano(AJUSTE_MANTENIMIENTO, True):
            return None
        esperas = 0
        while not _diario_libre(fabrica):
            if esperas >= ESPERAS_DIARIO_MAX:
                _fallo(fabrica, {"error": "el cierre diario seguia ocupado tras 60 min"},
                       "El cierre diario seguia ocupado tras 60 min de espera")
                return None
            dormir(ESPERA_DIARIO_S)
            esperas += 1
        from app.liga.procesos import diario

        with sesion(fabrica) as db:
            excluir = set(diario._inicios(db))
            if gestion._ajuste_booleano(activos_catalogo.AJUSTE, True):
                excluir |= set(activos_catalogo.tickers(db))
        resultado = precios_carga.mantener(fabrica, excluir=excluir)
        if resultado.get("parada"):
            _fallo(fabrica, resultado, str(resultado["parada"]))
            return resultado
        with sesion(fabrica) as db:
            auditar(db, "proceso.precios_mantenimiento", None, resultado, None)
            db.commit()
        return resultado
    except Exception as e:
        logger.exception("Fallo el mantenimiento de precios de todas las empresas")
        _fallo(fabrica, {"error": str(e)[:300]}, str(e))
        return None
