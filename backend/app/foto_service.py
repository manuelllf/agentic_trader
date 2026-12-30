"""Foto de fundamentales A DEMANDA, desacoplada del escaneo.

Existe para separar dos cosas que hasta ahora iban pegadas: RECOGER los datos y PUNTUARLOS. Con
esto se puede fotografiar el mercado a las 10:00 y lanzar el scoring off-peak a las 13:00 (la
mitad de tarifa), porque el escaneo reutiliza la foto de las últimas 12h en vez de volver a
pedirle todo a Yahoo (ver `fundamentals.foto_reciente`).

Ritmo real: 4 hilos y 0,4s de pausa por petición (validado en vivo, ver `scan_service`) →
~3.000 nombres son ~20 min. El universo global de 63.000 son horas, no minutos: por eso
`limite` existe.
"""

from __future__ import annotations

import logging
import queue
import threading
from collections import Counter
from datetime import UTC, datetime, timedelta

from app import proceso_hijo, scan_progress

logger = logging.getLogger(__name__)

# Circuit breaker: fallos SEGUIDOS (se resetea a 0 en cuanto hay un éxito) antes de cortar la
# tanda entera. Un bloqueo real de Yahoo se ve como una racha sostenida, no fallos sueltos
# (medido en local, 24-ago-2026: a 6 hilos pasa de 100% a ~85% en un puñado de cientos de
# tickers una vez empieza) -- 100 seguidos no lo explica el ruido normal (deslistados sueltos).
_CORTE_FALLOS_SEGUIDOS = 100

_state: dict = {
    "status": "idle",       # idle | running | done | error
    "started_at": None,
    "finished_at": None,
    "result": None,
    "error": None,
}
_lock = threading.Lock()


def get_status() -> dict:
    with _lock:
        return dict(_state)


def _tickers(db, alcance: str, limite: int | None,  # noqa: ANN001
            countries: list[str] | None = None,
            exchanges: list[str] | None = None) -> list[tuple[str, str | None]]:
    """(ticker, yahoo_symbol) -- `yahoo_symbol` solo viene relleno para `alcance=global` en
    mercados no-US (ver `universe_global._resolver_simbolos`); NASDAQ ya cotiza bare en Yahoo."""
    from app.screener import universe as universe_mod
    from app.screener import universe_global

    if alcance == "global":
        nombres = universe_global.simbolos(db, asset_type="Stock",
                                           countries=countries, exchanges=exchanges)
        if not nombres:
            raise RuntimeError("No hay universo global sincronizado todavía "
                               "(POST /admin/universo-global), o el filtro país/mercado no "
                               "encuentra ningún ticker.")
    else:
        # Captura TODO lo elegible, no solo lo que se va a escanear (`universe_for_scan` aplica
        # además liquidez+tope) -- así bajar el suelo de liquidez no obliga a recapturar.
        tickers = universe_mod.tickers_elegibles(db)
        if not tickers:
            raise RuntimeError("Sin universo: no hay foto del cierre de NASDAQ todavía.")
        nombres = [(t, None) for t in tickers]
    return nombres[:limite] if limite else nombres


def _abrir_foto(db, alcance: str, pedidos: int) -> int:  # noqa: ANN001
    """Crea la fila `capturando`. Si queda otra `capturando`, es de un proceso que murió a mitad
    (reinicio o deploy): se cierra como `fallida`, porque la BD solo admite una a la vez."""
    from app.models import Foto

    ahora = datetime.now(UTC)
    db.query(Foto).filter(Foto.estado == "capturando").update(
        {"estado": "fallida", "fin": ahora}, synchronize_session=False)
    foto = Foto(alcance=alcance, inicio=ahora, estado="capturando", pedidos=pedidos)
    db.add(foto)
    db.commit()
    return foto.id


def _cerrar_foto(db, foto_id: int, estado: str, capturados: int) -> None:  # noqa: ANN001
    """Publica la foto de golpe: una sola sentencia la saca de `capturando`."""
    from app.models import Foto

    db.query(Foto).filter(Foto.id == foto_id, Foto.estado == "capturando").update(
        {"estado": estado, "fin": datetime.now(UTC), "capturados": capturados},
        synchronize_session=False)
    db.commit()


_COBERTURA_MINIMA = 0.9


def foto_del_escaneo(db, tickers: list[str], ttl_h: float) -> tuple[int, bool]:  # noqa: ANN001
    """La foto con la que puntúa un escaneo de decisión: una completa de menos de `ttl_h` horas
    que ya tenga casi todos sus nombres, o una nueva que el propio escaneo va capturando.
    Devuelve (id, nueva); si es nueva, el escaneo la cierra con `cerrar_foto`."""
    from sqlalchemy import distinct, func

    from app.models import Foto, FundamentalsSnapshot

    desde = datetime.now(UTC) - timedelta(hours=ttl_h)
    candidata = (db.query(Foto)
                 .filter(Foto.alcance == "nasdaq", Foto.estado == "completa", Foto.fin >= desde)
                 .order_by(Foto.fin.desc()).first())
    if candidata is not None and tickers:
        dentro = (db.query(func.count(distinct(FundamentalsSnapshot.ticker)))
                  .filter(FundamentalsSnapshot.foto_id == candidata.id,
                          FundamentalsSnapshot.ticker.in_(tickers)).scalar())
        if dentro >= _COBERTURA_MINIMA * len(tickers):
            return candidata.id, False
    return _abrir_foto(db, "nasdaq", len(tickers)), True


def cerrar_foto(db, foto_id: int, completa: bool, capturados: int) -> None:  # noqa: ANN001
    """Cierra la foto que abrió `foto_del_escaneo`: completa si el escaneo recorrió todos los
    nombres, fallida si se abortó antes."""
    _cerrar_foto(db, foto_id, "completa" if completa else "fallida", capturados)
    if completa:
        # Foto nueva en la BD: la referencia cacheada de la previa ya no vale.
        try:
            from app.liga.estrategias import (
                olvidar_jornada_referencia,
                olvidar_nombres_foto,
                precargar_contexto_referencia,
            )

            olvidar_jornada_referencia()
            olvidar_nombres_foto()
            precargar_contexto_referencia()
        except Exception:
            pass
        try:
            from app.liga.rutas_publicas import marcar_olvido

            marcar_olvido(db)
        except Exception:  # noqa: BLE001
            pass


def capturar(db, alcance: str = "nasdaq", limite: int | None = None,  # noqa: ANN001
            countries: list[str] | None = None, exchanges: list[str] | None = None) -> dict:
    """Recorre el universo pedido y guarda una foto por nombre. No puntúa nada.

    Siempre dato fresco (`ttl_h=0`): una foto es el mercado de un momento, no una mezcla con
    capturas de horas antes. Nace `capturando` y se cierra `completa` solo si se recorrieron
    todos los nombres (los que Yahoo no tiene cuentan como recorridos); `cortada` si saltó el
    circuit breaker y `fallida` si el proceso reventó.

    Cola + workers (no `ThreadPoolExecutor.map`): con `.map` TODA la lista se lanza a la cola
    de una vez, así que un corte a mitad de tanda no frena los hilos ya en marcha. Con cola
    compartida, cada worker mira `corte` antes de coger el siguiente ticker -- el circuit
    breaker para peticiones de verdad, no solo deja de contar."""
    from app import scan_service
    from app.screener import fundamentals as fund_mod
    from app.screener import noticias

    nombres = _tickers(db, alcance, limite, countries=countries, exchanges=exchanges)
    fund_mod._GATHER_PACE_S = scan_service._GATHER_PACE_S
    noticias.reiniciar()
    scan_progress.reset()
    scan_progress.set_stage("foto", total=len(nombres), unit="tickers")
    inicio = datetime.now(UTC)
    foto_id = _abrir_foto(db, alcance, len(nombres))

    cola: queue.Queue[tuple[str, str | None]] = queue.Queue()
    for t in nombres:
        cola.put(t)

    stats_lock = threading.Lock()
    stats = {"ok": 0, "fallos": 0, "seguidos": 0}
    categorias: Counter[str] = Counter()
    corte = threading.Event()
    motivo_corte: list[str] = []

    def _worker() -> None:
        while not corte.is_set():
            try:
                ticker, yahoo_symbol = cola.get_nowait()
            except queue.Empty:
                return
            try:
                data, err = fund_mod.gather(ticker, db=db, yahoo_symbol=yahoo_symbol,
                                            es_dataset=(alcance == "global"), ttl_h=0,
                                            foto_id=foto_id)
            except Exception as exc:  # noqa: BLE001 — un fallo de BD no puede matar el hilo
                with fund_mod._FOTO_LOCK:
                    db.rollback()
                data, err = None, f"{type(exc).__name__}: {exc}"
            with stats_lock:
                if data is not None:
                    stats["ok"] += 1
                    stats["seguidos"] = 0
                else:
                    stats["fallos"] += 1
                    stats["seguidos"] += 1
                    categorias[fund_mod.categoria_fallo(err)] += 1
                    if stats["seguidos"] >= _CORTE_FALLOS_SEGUIDOS and not corte.is_set():
                        corte.set()
                        motivo_corte.append(
                            f"{_CORTE_FALLOS_SEGUIDOS} fallos seguidos (último: {ticker}: {err})")
                scan_progress.tick(ok=data is not None,
                                   reason=f"{ticker}: {err}" if data is None else None)
                hechos = stats["ok"] + stats["fallos"]
                if hechos % 250 == 0:
                    logger.info("foto (%s) %d/%d: %d ok, %d fallidos",
                               alcance, hechos, len(nombres), stats["ok"], stats["fallos"])

    try:
        hilos = [threading.Thread(target=_worker, daemon=True)
                 for _ in range(scan_service._GATHER_WORKERS)]
        for h in hilos:
            h.start()
        for h in hilos:
            h.join()
    except BaseException:
        db.rollback()
        _cerrar_foto(db, foto_id, "fallida", stats["ok"])
        raise
    scan_progress.set_stage("done")

    dur = (datetime.now(UTC) - inicio).total_seconds()
    cortado = bool(motivo_corte)
    recorridos = stats["ok"] + stats["fallos"]
    estado = ("cortada" if cortado
              else "completa" if recorridos == len(nombres) else "fallida")
    _cerrar_foto(db, foto_id, estado, stats["ok"])
    if cortado:
        logger.warning("Foto (%s) CORTADA: %s", alcance, motivo_corte[0])
    logger.info("Foto %d (%s, %s): %d/%d nombres capturados en %.0fs.",
               foto_id, alcance, estado, stats["ok"], len(nombres), dur)
    if aviso_noticias := noticias.incidencia():
        logger.warning("Foto (%s): %s", alcance, aviso_noticias)
    else:
        logger.info("Foto (%s), noticias: %s", alcance, noticias.resumen())
    if categorias:
        logger.info("Foto (%s), fallos por tipo: %s",
                    alcance, ", ".join(f"{k}={v}" for k, v in categorias.most_common()))
    return {"foto_id": foto_id, "estado": estado, "alcance": alcance,
            "pedidos": len(nombres), "capturados": stats["ok"],
            "sin_datos": stats["fallos"], "segundos": round(dur, 1),
            "at": inicio.isoformat(), "cortado": cortado,
            "motivo_corte": motivo_corte[0] if motivo_corte else None}


def _run(alcance: str, limite: int | None,
        countries: list[str] | None, exchanges: list[str] | None) -> None:
    try:
        scan_progress.reset()
        result = proceso_hijo.ejecutar(
            "app.tareas_hijo:foto",
            {"alcance": alcance, "limite": limite, "countries": countries, "exchanges": exchanges},
            on_estado=scan_progress.aplicar)
        with _lock:
            _state.update(status="done", result=result, error=None,
                          finished_at=datetime.now(UTC).isoformat())
    except Exception as exc:  # noqa: BLE001
        logger.exception("Fallo capturando la foto de fundamentales.")
        with _lock:
            _state.update(status="error", error=str(exc),
                          finished_at=datetime.now(UTC).isoformat())
        scan_progress.set_stage("error")


def start(alcance: str = "nasdaq", limite: int | None = None,
         countries: list[str] | None = None, exchanges: list[str] | None = None) -> bool:
    """Lanza la captura en segundo plano. False si ya hay una foto o un escaneo en marcha
    (comparten `scan_progress` y el cupo de peticiones a Yahoo: solaparlos es pedir el 401)."""
    from app import pipeline

    with _lock:
        if _state["status"] == "running" or pipeline.get_status()["status"] == "running":
            return False
        _state.update(status="running", started_at=datetime.now(UTC).isoformat(),
                      finished_at=None, result=None, error=None)
    threading.Thread(target=_run, args=(alcance, limite, countries, exchanges),
                     daemon=True).start()
    return True
