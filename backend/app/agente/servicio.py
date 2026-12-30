"""Servicio del agente: planificador de las tareas, recuperación al arrancar y /salud.
Arranque previsto: `uvicorn app.agente.servicio:app`."""

from __future__ import annotations

import logging
import threading
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, date, datetime, timedelta

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import select, text

from app.agente import api, base, reloj
from app.agente.config import AgenteSettings, ajustes
from app.agente.models import Ejecucion
from app.agente.reloj import Tarea
from app.agente.tareas import correr, liberar_huerfanas
from app.mercado.calendario import TZ_NUEVA_YORK

logger = logging.getLogger(__name__)

DIAS_RECUPERACION = 12
REINTENTO_PUNTA_MINUTOS = 10
REINTENTO_PUNTA_MAXIMO = 4 * 60
_TAREAS_EN_PUNTA = (Tarea.DESPERTAR, Tarea.EXPLORACION, Tarea.CONSOLIDACION)


def debe_reintentar(tarea: Tarea, ahora: datetime) -> bool:
    """Si la tarea se pospuso por hora punta de DeepSeek y toca reintentarla."""
    return tarea in _TAREAS_EN_PUNTA and reloj.en_hora_punta_deepseek(ahora)


def _programada(tarea: Tarea, fecha: date) -> bool:
    return tarea in {t for t, _ in reloj.programa_del_dia(fecha)}


def _reintentar_en_hora_punta(tarea: Tarea, fecha: date) -> None:
    """Espera a que acabe la hora punta el mismo día de Nueva York y corre una vez."""
    for _ in range(REINTENTO_PUNTA_MAXIMO // REINTENTO_PUNTA_MINUTOS):
        time.sleep(REINTENTO_PUNTA_MINUTOS * 60)
        ahora = datetime.now(TZ_NUEVA_YORK)
        if ahora.date() != fecha:
            return
        if debe_reintentar(tarea, ahora):
            continue
        if not _programada(tarea, fecha):
            return
        try:
            correr(tarea, fecha, ahora)
        except Exception:
            logger.exception("Fallo inesperado en el reintento de la tarea %s", tarea.value)
        return


def _trabajo(tarea: Tarea) -> None:
    ahora = datetime.now(TZ_NUEVA_YORK)
    hoy = ahora.date()
    if not _programada(tarea, hoy):
        return
    try:
        hecha = correr(tarea, hoy, ahora)
    except Exception:
        logger.exception("Fallo inesperado en la tarea %s", tarea.value)
        return
    if not hecha and debe_reintentar(tarea, ahora):
        threading.Thread(target=_reintentar_en_hora_punta, args=(tarea, hoy),
                         name=f"agente-reintento-{tarea.value}", daemon=True).start()


def crear_planificador(ajustes: AgenteSettings = ajustes) -> BackgroundScheduler:
    """Un trabajo por tarea, de lunes a viernes en hora de Nueva York."""
    planificador = BackgroundScheduler(timezone=TZ_NUEVA_YORK)
    for tarea in Tarea:
        hora = reloj.hora_de(tarea, ajustes)
        planificador.add_job(
            _trabajo,
            CronTrigger(day_of_week="mon-fri", hour=hora.hour, minute=hora.minute,
                        timezone=TZ_NUEVA_YORK),
            args=[tarea], id=f"agente_{tarea.value}", max_instances=1, coalesce=True,
            misfire_grace_time=600)
    return planificador


def recuperar_perdidas(ahora: datetime) -> None:
    """Corre en orden las tareas que debieron hacerse mientras el servicio estaba parado."""
    desde = ahora.astimezone(TZ_NUEVA_YORK).date() - timedelta(days=DIAS_RECUPERACION)
    with base.con_actor("agente"), base.sesion() as s:
        liberadas = liberar_huerfanas(s)
        if liberadas:
            logger.warning("%s tareas quedaron en curso tras una caída; se reintentan", liberadas)
        filas = s.execute(select(Ejecucion.tarea, Ejecucion.fecha_ny).where(
            Ejecucion.estado == "hecha", Ejecucion.fecha_ny >= desde)).all()
    hechas = {reloj.clave(Tarea(t), f) for t, f in filas}
    for tarea, fecha in reloj.pendientes_al_arrancar(ahora, hechas):
        correr(tarea, fecha, ahora)


def _recuperar_en_hilo() -> None:
    try:
        recuperar_perdidas(datetime.now(UTC))
    except Exception:
        logger.exception("No se pudieron recuperar las tareas perdidas")


@asynccontextmanager
async def _vida(_: FastAPI) -> AsyncIterator[None]:
    planificador = crear_planificador()
    planificador.start()
    # En un hilo aparte para que el arranque del servicio no espere a las descargas.
    threading.Thread(target=_recuperar_en_hilo, name="agente-recuperar", daemon=True).start()
    try:
        yield
    finally:
        planificador.shutdown(wait=False)


# Sin docs en ningún entorno: el esquema entero no se regala a quien pase por ahí.
app = FastAPI(lifespan=_vida, docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def _error_no_controlado(request: Request, call_next):
    # Dentro de CORS: un 500 que escapara saldría sin CORS y parecería «sin conexión».
    try:
        return await call_next(request)
    except Exception:
        logger.exception("Error no controlado en el servicio del agente: %s %s",
                         request.method, request.url.path)
        return JSONResponse({"detail": "Internal Server Error"}, status_code=500)


app.add_middleware(
    CORSMiddleware, allow_origins=[o.strip() for o in ajustes.origenes.split(",") if o.strip()],
    allow_methods=["GET", "POST"], allow_headers=["Authorization", "Content-Type"])

_CABECERAS_SEGURIDAD = {
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
}


@app.middleware("http")
async def cabeceras_de_seguridad(request: Request, call_next):
    # Por fuera de CORS, para que las lleven también los errores y los preflight.
    respuesta = await call_next(request)
    respuesta.headers.update(_CABECERAS_SEGURIDAD)
    return respuesta


app.include_router(api.router)


@app.get("/salud")
def salud() -> JSONResponse:
    try:
        with base.sesion() as s:
            s.execute(text("select 1"))
    except Exception:
        logger.exception("La base del agente no responde")
        return JSONResponse({"ok": False}, status_code=503)
    return JSONResponse({"ok": True})
