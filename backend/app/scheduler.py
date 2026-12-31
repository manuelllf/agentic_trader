"""Scheduler de escaneo (cron mensual, anclado a la hora del mercado US).

APScheduler `BackgroundScheduler` (síncrono), coherente con el resto del backend.
Se arranca/para desde el lifespan de FastAPI (ver `main.py`). Solo tickea mientras el proceso
del backend esté VIVO → en producción requiere un servidor always-on (Railway), no serverless.
Se puede desactivar con ENABLE_SCHEDULER=false (tests, o escaneos solo bajo demanda vía API).
"""

from __future__ import annotations

import logging
from datetime import date, datetime
from zoneinfo import ZoneInfo

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger

from app import proceso_hijo, procesos_datos, recursos, scan_config, scan_progress
from app.config import settings
from app.db import SessionLocal
from app.scan_state import write_scan_failure

logger = logging.getLogger(__name__)
scheduler = BackgroundScheduler(timezone="UTC")


def _scan_job() -> None:
    """Único escaneo programado: mensual, universo entero, solo las notas de Jev (foto, macro,
    prescore y la cartera de Lambda). Lo de Alpha ya no pasa por aquí: lo lleva el agente. El
    semanal (muestra rotatoria) se retiró: el mercado no cambia lo bastante en una semana para
    justificar miles de llamadas de pago (ver docs/plan-datos-observability.md)."""
    db = SessionLocal()
    try:
        # Config por etapa guardada para el escaneo con decisión; `None` = defaults de `settings`.
        overrides = scan_config.get_decide_overrides(db)
        scan_progress.reset()
        result = proceso_hijo.ejecutar(
            "app.tareas_hijo:escaneo",
            {"sample_size": None, "decide": True, "llm_overrides": overrides, "solo_jev": True},
            on_estado=scan_progress.aplicar)
        logger.info("Escaneo completado: %s", result)
    except Exception as exc:
        logger.exception("Fallo en el job de escaneo")
        try:
            write_scan_failure(db, exc, decide=True)   # sin esto, un cron caído es invisible
        except Exception:
            logger.exception("Tampoco se pudo persistir el informe del fallo.")
    finally:
        db.close()


@recursos.medido("cierre de la curva")
def _snapshot_job() -> None:
    """Cierre diario: la curva histórica (equity por libro + SPY) y la FOTO DEL UNIVERSO.

    Corre tras el cierre US (16:00 ET) con margen para el retraso de ~15 min de yfinance.
    Si un día no corrió (deploy, caída), el siguiente rellena los huecos solo.

    La foto del universo va aquí y no en el escaneo porque el volumen que publica NASDAQ es el
    de la sesión EN CURSO: pedido a las 10:15 ET deja fuera casi todo el mercado. Con la bolsa
    cerrada, el dato del día está completo y cualquier escaneo posterior parte del mercado entero.
    """
    from app import history

    db = SessionLocal()
    try:
        n = history.record_snapshots(db)
        if n:
            logger.info("Curva histórica: %s cierre(s) apuntado(s).", n)
    except Exception:
        logger.exception("Fallo en el job de snapshot de la curva")
    finally:
        db.close()


@recursos.medido("foto del universo")
def _universe_job() -> None:
    """Fotografía el universo NASDAQ. Corre el día 15 de cada mes.

    Depende de una fuente ajena (NASDAQ), que puede rechazar la petición: un fallo queda en el log
    y no se reintenta hasta el mes siguiente."""
    from app.screener import universe as universe_mod

    db = SessionLocal()
    try:
        hoy = datetime.now(ZoneInfo(settings.scan_timezone)).date()
        if universe_mod.snapshot_date(db) == hoy:
            return                                  # ya hay foto de esta sesión: nada que hacer
        with procesos_datos.marcar("foto"):
            total = universe_mod.refresh_snapshot(db)
        logger.info("Foto del universo actualizada: %s nombres elegibles.", total)
    except Exception:
        logger.exception("No se pudo fotografiar el universo")
    finally:
        db.close()


@recursos.medido("universo global")
def _universo_global_job() -> None:
    """Sincroniza el universo global de HuggingFace, mensual. El catálogo de tickers no se
    mueve rápido; esto solo ensancha lo que se puede FOTOGRAFIAR, el escaneo sigue en NASDAQ."""
    from app.screener import universe_global

    db = SessionLocal()
    try:
        with procesos_datos.marcar("global"):
            info = universe_global.sincronizar(db)
        logger.info("Universo global sincronizado: %s tickers.", info["tickers"])
    except Exception:
        logger.exception("No se pudo sincronizar el universo global")
    finally:
        db.close()


@recursos.medido("tasas de cambio")
def _fx_job() -> None:
    """Tasas de cambio a USD + recálculo de `market_cap_usd` (ver `app/screener/fx.py`) --
    5:00 Europa/Madrid, antes de la analítica, para que el scan "top market cap global" del día
    ya tenga la tasa fresca."""
    from app.screener import fx as fx_mod

    db = SessionLocal()
    try:
        with procesos_datos.marcar("fx"):
            info = fx_mod.sincronizar(db)
        logger.info("FX sincronizado: %s", info)
    except Exception:
        logger.exception("No se pudo sincronizar las tasas de cambio")
    finally:
        try:
            fx_mod.avisar_tasas_atrasadas(db)
        except Exception:
            logger.exception("No se pudo avisar de las tasas de cambio atrasadas")
        db.close()


def _analytics_sync_job() -> None:
    """Reconstruye el fichero DuckDB persistente de `/analytics/*` desde Postgres. Fuera de
    horas de mercado, a propósito no atado a ningún escaneo — la analítica acepta estar hasta
    24h desatualizada (ver `app/analytics_sync.py`), así que basta con una pasada diaria."""
    try:
        with procesos_datos.marcar("analitica"):
            counts = proceso_hijo.ejecutar("app.tareas_hijo:analitica")
        logger.info("Analítica DuckDB sincronizada: %s", counts)
    except Exception:
        logger.exception("No se pudo sincronizar la analítica DuckDB")


def procesar_señales(db, todas: list[dict], universo: list[str] | None = None) -> dict:  # noqa: ANN001 — Session, evitar el circular
    """Inserta las señales nuevas de `todas` y actualiza a resuelta las que ya estaban abiertas
    y desde entonces cruzaron objetivo o 90 días. Extraído de `run_momentum_scan` el 8-sep-2026
    para reutilizarlo también al incorporar un candidato: así "Incorporar" hace exactamente el
    mismo trabajo que ya hace cualquiera de los 34 fijos (historial + alerta activa si la tiene)
    en el momento, en vez de esperar al cron de mañana (ver `candidatos.backfill_señales`).

    `universo`: para calcular UNA vez el termómetro de régimen (`app.momentum.regimen`) y
    congelarlo en cada señal que nace HOY -- informativo, nunca bloquea nada (ver `regimen.py`).
    Una señal de backfill con `entry_date` de otro día (ticker incorporado tarde) queda con
    `cesta_60d`/`gate_regimen` en NULL: la cesta de hoy no describe un régimen de hace meses. Si
    no se pasa `universo`, quedan NULL siempre (p.ej. en los tests)."""
    import pandas as pd
    from sqlalchemy import text, update

    from app import avisos_admin
    from app.models import MomentumSenal
    from app.momentum import regimen

    # Tickers apagados: se escanean y sus señales se guardan igual, pero no avisan ni cuentan
    # como "nuevas" (ver `momentum_universo_estado.mantener`).
    apagados = {r[0] for r in db.execute(text(
        "select ticker from momentum_universo_estado where mantener = false")).all()}
    cesta = regimen.cesta_60d(universo) if universo else None
    # None = no medido (sin universo, o falló la descarga) -- distinto de False (medido y sano).
    gate_regimen = None if cesta is None else (cesta < regimen.UMBRAL)
    # La cesta de HOY solo describe la señal si nace HOY (escaneo diario real). Un backfill
    # inserta señales con entry_date de meses atrás (p.ej. al incorporar un ticker nuevo) -- ahí
    # pegar la cesta de hoy sería mentir sobre cuándo se midió. Sin dato es mejor que un dato falso.
    hoy = datetime.now(ZoneInfo(settings.scan_timezone)).date()
    nuevas, tickers_nuevos, filas_nuevas = 0, [], []
    reactivadas = []            # descartadas de suelo que vuelven a zona de entrada (misma señal)
    tipos_reactivadas: dict[str, str] = {}   # ticker → tipo, para la tabla del correo
    resueltas_ejecutadas = []   # posiciones REALES (estado='ejecutada') que acaban de resolverse
    añadidas: set[tuple] = set()
    for s in todas:
        entry_date = s["entry_date"].date()
        # `compute_signals()` pasa por un DataFrame internamente (para resolver 'ambos') --
        # eso puede colar NaT/NaN en vez de None en exit_date/motivo. SIEMPRE pd.notna(),
        # nunca `is not None` (bug real, ya nos mordió con esto antes).
        exit_val = s.get("exit_date")
        motivo_val = s.get("motivo")
        motivo_final = motivo_val if pd.notna(motivo_val) else None
        exit_final = exit_val.date() if pd.notna(exit_val) else None
        # `ret` y `dias` son NaN (float) en TODA señal aún sin resolver. SQLite lo traga; Postgres
        # NO (`dias` es integer) y revienta el escaneo con un error de SQL. Se normaliza a None
        # igual que ya se hacía con exit_date/motivo.
        ret_final = float(s["ret"]) if pd.notna(s.get("ret")) else None
        dias_final = int(s["dias"]) if pd.notna(s.get("dias")) else None
        # Igual criterio que ret/dias: NaN (float) en cualquier señal con menos de 4 sesiones de
        # datos -- se normaliza a None (ver `resolver_salida`, que ahora siempre los calcula).
        caida_max_final = float(s["caida_max_pct"]) if pd.notna(s.get("caida_max_pct")) else None
        dias_hasta_min_final = (
            int(s["dias_hasta_min"]) if pd.notna(s.get("dias_hasta_min")) else None)
        fila = db.execute(text("""
            select id, resuelta, estado, gate_resultado from momentum_senales
            where ticker=:t and tipo=:tp and entry_date=:d
        """), {"t": s["ticker"], "tp": s["tipo"], "d": entry_date}).mappings().first()
        if fila:
            esta = update(MomentumSenal).where(MomentumSenal.id == fila["id"])
            if (not fila["resuelta"]) and s["resuelta"]:
                db.execute(esta.values(
                    resuelta=True, exit_date=exit_final, ret=ret_final, motivo=motivo_final,
                    dias=dias_final, caida_max_pct=caida_max_final,
                    dias_hasta_min=dias_hasta_min_final,
                ))
                if fila["estado"] == "ejecutada":
                    resueltas_ejecutadas.append(
                        {"ticker": s["ticker"], "ret": ret_final, "motivo": motivo_final})
            # Suelo VETADO POR EL GATE que sigue abierto y el precio ha vuelto a la banda tras
            # salir de ella: es la MISMA señal, vuelve a 'nueva' y se limpia el veredicto (la
            # noticia que la vetó pudo quedar vieja). Un descarte A MANO NO se reactiva: es una
            # decisión explícita, se respeta hasta que la señal se resuelva.
            elif (not fila["resuelta"] and fila["estado"] == "descartada"
                  and fila["gate_resultado"] == "falla" and s.get("reactivar")):
                db.execute(esta.values(
                    estado="nueva", gate_resultado=None, gate_detalle="",
                    caida_max_pct=caida_max_final, dias_hasta_min=dias_hasta_min_final,
                ))
                if s["ticker"] not in apagados:
                    reactivadas.append(s["ticker"])
                    tipos_reactivadas[s["ticker"]] = s["tipo"]
            elif not fila["resuelta"]:
                # Sigue abierta, sin cruce ni reactivación: la ventana de caída máxima sigue
                # creciendo cada día -- se refresca aquí (antes esto no se tocaba nunca hasta
                # que la señal resolvía o se reactivaba, así que se quedaba congelado en null).
                db.execute(esta.values(caida_max_pct=caida_max_final,
                                       dias_hasta_min=dias_hasta_min_final))
            continue
        clave = (s["ticker"], s["tipo"], entry_date)
        if clave in añadidas:     # repetida en la misma tanda: la sesión aún no la ha volcado
            continue
        añadidas.add(clave)
        db.add(MomentumSenal(
            ticker=s["ticker"], sector=s["sector"], tipo=s["tipo"], entry_date=entry_date,
            entry_price=s["entry_price"], ref_label=s["ref_label"], ref_price=s["ref_price"],
            caida_pct=s["caida_pct"], resuelta=s["resuelta"], exit_date=exit_final,
            ret=ret_final, motivo=motivo_final, dias=dias_final, estado="nueva", ath=s["ath"],
            desde_noticias=s["desde_noticias"].date(),
            cesta_60d=cesta if entry_date == hoy else None,
            gate_regimen=gate_regimen if entry_date == hoy else None,
            # Solo presente en señales 'ambos' salidas de `_combinar_ambos` -- ausente en dicts
            # construidos a mano (tests, `señales_de_ticker` suelto), de ahí el .get().
            ref_price_pico=s.get("ref_price_pico"),
            caida_max_pct=caida_max_final, dias_hasta_min=dias_hasta_min_final,
        ))
        if s["ticker"] not in apagados:
            nuevas += 1
            tickers_nuevos.append(s["ticker"])
            filas_nuevas.append((s["ticker"], s["tipo"]))
    db.commit()
    if nuevas:
        logger.info("Momentum: %s señal(es) nueva(s) detectada(s), gate pendiente.", nuevas)
        plural = "es" if nuevas != 1 else ""
        avisos_admin.avisar(
            db, "omega_nuevas", title=f"Omega: {nuevas} señal{plural} nueva{plural and 's'}",
            body=", ".join(tickers_nuevos), url="/admin/omega", tag="agentic-omega",
            filas=filas_nuevas, count=nuevas,
        )
    if reactivadas:
        logger.info("Momentum: %s señal(es) de suelo reactivada(s) (vuelven a zona).",
                    len(reactivadas))
        plural = "es" if len(reactivadas) != 1 else ""
        avisos_admin.avisar(
            db, "omega_reactivadas",
            title=f"Omega: {len(reactivadas)} señal{plural} vuelve{'n' if plural else ''} a zona",
            body=", ".join(dict.fromkeys(reactivadas)), url="/admin/omega", tag="agentic-omega",
            filas=list(tipos_reactivadas.items()), count=len(tipos_reactivadas),
        )
    for r in resueltas_ejecutadas:
        motivo_txt = "objetivo alcanzado" if r["motivo"] == "objetivo" else "90 días cumplidos"
        avisos_admin.avisar(
            db, "omega_resueltas", title=f"Omega: {r['ticker']} -- {motivo_txt}",
            body=f"Resultado {r['ret']:+.1f}%. Revisa si toca vender.",
            url="/admin/omega", tag="agentic-omega",
            ticker=r["ticker"], motivo="objetivo" if r["motivo"] == "objetivo" else "plazo",
            ret=r["ret"],
        )
    return {"nuevas": nuevas, "reactivadas": len(reactivadas),
            "resueltas": len(resueltas_ejecutadas)}


def run_momentum_scan(db) -> dict:  # noqa: ANN001 — Session, evitar el import circular con db.py
    """Escaneo del universo fijo de momentum (34 tickers): detecta señales nuevas y actualiza
    las que ya estaban abiertas y desde entonces se resolvieron de verdad (objetivo o 90 días).
    Reutilizable: la llama el cron y también `POST /admin/scan` (rescate manual). Deja subir la
    excepción -- cada llamador decide cómo reportarla.

    El gate se evalúa aparte, con un clic explícito de Manuel (ver `POST
    /momentum/gate/evaluar-pendientes` en momentum/routes.py) -- separar las dos cosas es la
    decisión de diseño del 7-sep-2026: el dinero lo controla él, nunca un cron silencioso."""
    from app.momentum import candidatos as momentum_candidatos
    from app.momentum import signals as momentum_signals

    # Los tickers que ya incorporaste desde el pipeline de descubrimiento entran aquí también,
    # sin tocar código (ver candidatos.sincronizar_universo -- decidido 8-sep-2026).
    momentum_candidatos.sincronizar_universo(db)
    todas = momentum_signals.compute_signals()
    resultado = procesar_señales(db, todas, universo=list(momentum_signals.UNIVERSO))
    return {**resultado, "total_universo": len(todas)}


@recursos.medido("escaneo de Omega")
def _momentum_scan_job() -> None:
    """Wrapper del cron: abre su propia sesión y se traga el error (logueado) -- un cron caído
    no puede tirar el proceso. El rescate manual (`run_momentum_scan` desde el endpoint) SÍ deja
    subir la excepción, para que el panel la enseñe."""
    db = SessionLocal()
    try:
        run_momentum_scan(db)
    except Exception:
        logger.exception("Fallo en el job de escaneo de momentum")
    finally:
        db.close()


@recursos.medido("ApeWisdom")
def _apewisdom_job() -> None:
    """Wrapper del cron: captura (fase 1) + detección de rupturas de menciones (fase 2, gratis,
    sin LLM -- ver `momentum/candidatos.py`). Si ApeWisdom cae o cambia de forma, se loguea y no
    toca nada más."""
    db = SessionLocal()
    try:
        from app.momentum import apewisdom, candidatos
        n = apewisdom.capturar(db)
        nuevos = candidatos.detectar_rupturas(db)
        logger.info("ApeWisdom: %s tickers capturados, %s candidato(s) nuevo(s).", n, nuevos)
    except Exception:
        logger.exception("Fallo en la captura diaria de ApeWisdom")
    finally:
        db.close()


@recursos.medido("cierre de la jornada")
def _liga_cerrar_job() -> None:
    from app.liga.procesos import cerrar

    cerrar.job()


def _liga_omega_captura_job() -> None:
    """Foto de alertas y sincronizado de las jornadas en juego."""
    from sqlalchemy import select

    from app.liga.models import Jornada
    from app.liga.procesos import omega
    from app.liga.procesos.comun import candado, fabrica_sistema, hoy_bolsa, sesion

    try:
        with candado("omega_captura", fabrica_sistema), sesion(fabrica_sistema) as db:
            omega.capturar_alertas(db)
            # La foto se guarda aunque el sincronizado falle.
            db.commit()
            for j in db.scalars(select(Jornada).where(Jornada.estado == "formada")):
                omega.sincronizar(db, j, hoy_bolsa())
            db.commit()
    except Exception:
        logger.exception("Fallo de la captura de Omega")


@recursos.medido("premio de la temporada")
def _liga_premio_job() -> None:
    from app.liga.procesos import premio

    premio.job()


@recursos.medido("cierres de la liga")
def _liga_diario_job() -> None:
    """Cierres diarios de la liga. El propio proceso comprueba que sea día de bolsa (calendario
    NYSE) y que su interruptor en `liga.ajustes` esté encendido; si no, no hace nada."""
    from app.liga.procesos import diario

    diario.job()


@recursos.medido("avisos de la jornada")
def _liga_avisos_cambios_job() -> None:
    """Una hora antes del cierre de cambios y al abrir la bolsa el primer día, a cada cuenta con
    cartera formada (una vez por jornada y aviso)."""
    from app.liga import avisos

    avisos.job_cambios_cierran()
    avisos.job_empieza()


@recursos.medido("mantenimiento de precios")
def _liga_precios_mantenimiento_job() -> None:
    """Ultimos dias de todas las empresas con historia, tras el cierre diario de la liga."""
    from app.liga.procesos import precios

    precios.job()


@recursos.medido("precios en lote de la liga")
def _liga_precios_job() -> None:
    """Cada 2 minutos en horario de mercado, si el interruptor de precios en lote está encendido."""
    from app.liga.procesos import diario

    diario.job_precios_en_lote()


def _reservas_huerfanas_job() -> None:
    """Repone los créditos reservados por una prueba que murió con el proceso (reinicio o
    despliegue a mitad de la llamada a la IA)."""
    from app.liga.ia import comun

    try:
        comun.devolver_reservas_huerfanas()
    except Exception:
        logger.exception("No se pudieron devolver las reservas de créditos abandonadas")


def trigger_escaneo_mensual() -> CronTrigger:
    """Cada día laborable del final del mes, 16:45 de Nueva York. `_escaneo_mensual_job` deja pasar
    solo el último día de BOLSA (si el mes acaba en fin de semana o festivo, es el viernes o el
    jueves anterior): el escaneo corre tras el cierre y la jornada siguiente tiene notas oficiales
    antes de su corte, a las 18:00 ET de ese mismo día."""
    return CronTrigger(day="24-31", day_of_week="mon-fri", hour=settings.scan_cron_hour,
                       minute=settings.scan_cron_minute, timezone=settings.scan_timezone)


def _escaneo_mensual_job(hoy: date | None = None) -> None:
    from app.liga.motor import calendario

    hoy = hoy or datetime.now(ZoneInfo(settings.scan_timezone)).date()
    if not calendario.es_ultimo_dia_de_bolsa(hoy):
        return
    _scan_job()


@recursos.medido("formación de la jornada")
def _liga_formar_job() -> None:
    from app.liga.procesos import formar

    formar.job()


@recursos.medido("entradas tardías de la jornada")
def _liga_entradas_tardias_job() -> None:
    from app.liga import cambios

    cambios.job()


def _liga_warm_job() -> None:
    # Con la bolsa abierta las copias caducan a los 60 s: se recalientan aquí cada 5 min,
    # para que la primera visita tras un rato sin tráfico no pague el cálculo frío.
    from app.liga.rutas_publicas import _sesion_mercado, calentar_clasificacion_portada

    if _sesion_mercado()[1]:
        calentar_clasificacion_portada()
    # Las pantallas, a cualquier hora: tras un escaneo nuevo la primera visita las encuentra hechas.
    from app.liga.procesos import pantallas

    pantallas.mantener_caliente()
    from app.liga import portada_demo

    portada_demo.mantener_caliente()


def start_scheduler() -> None:
    if not settings.enable_scheduler:
        logger.info("Scheduler desactivado (ENABLE_SCHEDULER=false)")
        return
    trigger = trigger_escaneo_mensual()
    # Gracia de misfire: con el default (~1 s), un proceso ocupado/reiniciándose justo a la hora
    # del cron SALTARÍA el escaneo en silencio hasta el mes siguiente (snapshot y reconcile
    # se auto-curan huecos; el escaneo no). Un día de margen lo cubre; coalesce=True evita
    # ejecutarlo dos veces si se acumularan varios misfires.
    scheduler.add_job(_escaneo_mensual_job, trigger=trigger, id="monthly_scan",
                      replace_existing=True, misfire_grace_time=86400, coalesce=True)
    # Cierre diario de la curva histórica: lun-vie 16:30 ET (cierre + retraso de yfinance).
    scheduler.add_job(
        _snapshot_job,
        CronTrigger(day_of_week="mon-fri", hour=16, minute=30, timezone=settings.scan_timezone),
        id="equity_snapshot", replace_existing=True,
    )
    # Foto del universo NASDAQ: día 15 de cada mes, a las 03:00 NY.
    scheduler.add_job(
        _universe_job,
        CronTrigger(day=15, hour=3, minute=0, timezone=settings.scan_timezone),
        id="universe_snapshot", replace_existing=True, misfire_grace_time=86400, coalesce=True,
    )
    # Universo global (HuggingFace): día 1 de cada mes, de madrugada y fuera de horas de mercado.
    scheduler.add_job(
        _universo_global_job,
        CronTrigger(day=1, hour=3, minute=0, timezone=settings.scan_timezone),
        id="universo_global", replace_existing=True, misfire_grace_time=86400, coalesce=True,
    )
    # Tasas de cambio a USD: 5:00 Europa/Madrid, antes de la analítica -- ver _fx_job.
    scheduler.add_job(
        _fx_job,
        CronTrigger(hour=5, minute=0, timezone="Europe/Madrid"),
        id="fx_sync", replace_existing=True, misfire_grace_time=3600, coalesce=True,
    )
    # Fichero DuckDB de /analytics/*: 6:00 hora española (no la del mercado US, esta la mira
    # Manuel, no el escaneo) — una vez al día basta (ver _analytics_sync_job).
    # POST /admin/sync-analytics existe para no esperar a esta hora.
    scheduler.add_job(
        _analytics_sync_job,
        CronTrigger(hour=6, minute=0, timezone="Europe/Madrid"),
        id="analytics_sync", replace_existing=True, misfire_grace_time=3600, coalesce=True,
    )
    # Momentum: detección diaria de señales nuevas (sin gate, coste cero) -- 16:05 ET, justo tras
    # el cierre (16:00 ET). Antes eran las 16:45, que en España son las 22:45 -- con el mercado
    # cerrado, sin ventana real para actuar. Manuel opera en after-market con el cierre real
    # (decidido 8-sep-2026), así que no hace falta esperar más que el margen de yfinance.
    scheduler.add_job(
        _momentum_scan_job,
        CronTrigger(day_of_week="mon-fri", hour=16, minute=5, timezone=settings.scan_timezone),
        id="momentum_scan", replace_existing=True, misfire_grace_time=3600, coalesce=True,
    )
    # ApeWisdom (desactivado a mano; ver momentum/apewisdom.py para reactivarlo):
    # scheduler.add_job(
    #     _apewisdom_job,
    #     CronTrigger(day_of_week="mon-fri", hour=16, minute=10, timezone=settings.scan_timezone),
    #     id="apewisdom_capture", replace_existing=True, misfire_grace_time=3600, coalesce=True,
    # )
    # Liga: formar la jornada que ya puede formarse (pasado su corte de las 18:00 ET del día base).
    # Cada 5 minutos: si falta algo o el proceso se reinicia, vuelve a intentarlo solo.
    scheduler.add_job(_liga_formar_job, "interval", minutes=5, id="liga_formar",
                      replace_existing=True, coalesce=True)
    # Liga: entre el corte y las 09:00 NY del día de inicio, recoge a quien se apuntó tras el
    # corte y aún no tiene inscripción en la jornada formada (red tras la entrada al momento).
    scheduler.add_job(_liga_entradas_tardias_job, "interval", minutes=5,
                      id="liga_entradas_tardias", replace_existing=True, coalesce=True)
    scheduler.add_job(_liga_warm_job, "interval", minutes=5, id="liga_warm",
                      replace_existing=True, coalesce=True)
    # Liga: cierres de lo que está en cartera + SPY, 17:15 ET (cierre + margen de la fuente).
    scheduler.add_job(
        _liga_diario_job,
        CronTrigger(day_of_week="mon-fri", hour=17, minute=15, timezone="America/New_York"),
        id="liga_diario", replace_existing=True, misfire_grace_time=3600, coalesce=True,
    )
    # Liga: cerrar sola la jornada que acaba hoy, desde las 17:30 ET (el propio proceso lo decide).
    scheduler.add_job(_liga_omega_captura_job, "interval", minutes=15, id="liga_omega_captura",
                      replace_existing=True, misfire_grace_time=600, coalesce=True)
    scheduler.add_job(_liga_cerrar_job, "interval", minutes=5, id="liga_cerrar",
                      replace_existing=True, coalesce=True)
    # Liga: el premio anual, una sola vez, cuando se cierra la última jornada de la temporada.
    scheduler.add_job(_liga_avisos_cambios_job, "interval", minutes=5, id="liga_avisos_cambios",
                      replace_existing=True, coalesce=True)
    # Liga: mantenimiento de precios de todas las empresas, 19:00 ET (tras el diario de
    # las 17:15, que incluye el dividendo tardio, y la foto de las 16:30).
    scheduler.add_job(
        _liga_precios_mantenimiento_job,
        CronTrigger(day_of_week="mon-fri", hour=19, minute=0, timezone="America/New_York"),
        id="liga_precios_mantenimiento", replace_existing=True, misfire_grace_time=3600,
        coalesce=True,
    )
    scheduler.add_job(_liga_precios_job, "interval", minutes=2, id="liga_precios_lote",
                      replace_existing=True, coalesce=True)
    # Premio de temporada apagado a mano: sin esto, cada 30 min calcularía premios pendientes.
    # scheduler.add_job(_liga_premio_job, "interval", minutes=30, id="liga_premio",
    #                   replace_existing=True, coalesce=True)
    from app import indexnow
    from app.criptico import envio
    from app.liga import blog_procesos, recuperacion, resumenes

    scheduler.add_job(envio.job_enviar,
                      CronTrigger(hour=7, minute=0, timezone="Europe/Madrid"), args=["es"],
                      id="criptico_envio_es", replace_existing=True,
                      misfire_grace_time=3600, coalesce=True)
    scheduler.add_job(envio.job_enviar,
                      CronTrigger(hour=7, minute=0, timezone="America/New_York"), args=["en"],
                      id="criptico_envio_en", replace_existing=True,
                      misfire_grace_time=3600, coalesce=True)

    # Pasada la medianoche de Madrid el acertijo del día ya se ve: se avisa a Bing y a los demás.
    scheduler.add_job(indexnow.job_criptico,
                      CronTrigger(hour=0, minute=15, timezone="Europe/Madrid"),
                      id="indexnow_criptico", replace_existing=True,
                      misfire_grace_time=3600, coalesce=True)
    scheduler.add_job(blog_procesos.job_publicar, "interval", minutes=1,
                      id="blog_publicar", replace_existing=True, coalesce=True)
    scheduler.add_job(blog_procesos.job_enviar_lote, "interval", minutes=15,
                      id="blog_boletin", replace_existing=True, coalesce=True)
    scheduler.add_job(blog_procesos.job_limpiar,
                      CronTrigger(hour=4, minute=30, timezone="Europe/Madrid"),
                      id="blog_limpieza", replace_existing=True, coalesce=True)

    # Correo de «listo» de la recuperación 2FA: cada 10 minutos mira las esperas cumplidas.
    scheduler.add_job(recuperacion.job_listo, "interval", minutes=10,
                      id="liga_recuperacion_listo", replace_existing=True, coalesce=True)
    scheduler.add_job(resumenes.job_pendientes,
                      CronTrigger(hour=9, minute=5, timezone="Europe/Madrid"),
                      id="liga_resumen_pendientes", replace_existing=True, coalesce=True)
    # La semana cierra el viernes 17:30 Nueva York; el sábado a mediodía están todos los cierres.
    scheduler.add_job(resumenes.job_mensual,
                      CronTrigger(day_of_week="sat", hour=12, minute=0,
                                  timezone="Europe/Madrid"),
                      id="liga_resumen_mensual", replace_existing=True, coalesce=True)
    # Reservas huérfanas apagado a mano: devolvía créditos de pruebas que murieron a medias.
    # scheduler.add_job(_reservas_huerfanas_job, "interval", minutes=10,
    #                   id="reservas_huerfanas", replace_existing=True, coalesce=True)
    scheduler.add_job(recursos.registrar_estado, "interval", minutes=10,
                      id="memoria_proceso", replace_existing=True, coalesce=True)
    scheduler.start()
    logger.info(
        "Scheduler arrancado: escaneo mensual el último día de bolsa a las %02d:%02d %s",
        settings.scan_cron_hour, settings.scan_cron_minute, settings.scan_timezone,
    )


def stop_scheduler() -> None:
    if scheduler.running:
        scheduler.shutdown(wait=False)
