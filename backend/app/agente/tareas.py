"""Tareas del agente sin IA (F1): reclamo único, despertar, ejecución, vigía previo y consolidación.
Cada tarea se reclama en la base antes de correr, así dos procesos nunca hacen la misma."""

from __future__ import annotations

import logging
from collections.abc import Callable
from copy import deepcopy
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any, cast

from sqlalchemy import CursorResult, func, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.agente import avisos, base, datos, despertares, informes, libro, tesis, vigia
from app.agente.config import ajustes
from app.agente.datos import Barra, Extendido, Franja
from app.agente.models import Ejecucion, Estado, Evento, Fundamentales, Orden, Seguimiento
from app.agente.reloj import Tarea, en_hora_punta_deepseek, programa_del_dia
from app.ledger.money import D
from app.mercado.calendario import es_dia_de_bolsa

logger = logging.getLogger(__name__)

Descargar = Callable[[list[str], date], dict[str, list[Barra]]]
DescargarExtendido = Callable[[list[str], Franja, date], dict[str, Extendido]]

PREFIJO_REINTENTO = "reintento: "
MAX_ERROR = 2000
MINUTOS_HUERFANA = 90
ERROR_HUERFANA = "interrumpida: el proceso murió antes de terminar"
DIAS_HISTORIA = 400
DIAS_EJECUCION = 10
# SPY solo es referencia de comparación: se guardan sus cierres, nunca se vigila.
TICKER_REFERENCIA = "SPY"


def reclamar(s: Session, tarea: Tarea, fecha: date) -> Ejecucion | None:
    """Reclama la tarea del día; solo una fallida admite un único reintento."""
    id_ = s.execute(
        insert(Ejecucion).values(tarea=tarea.value, fecha_ny=fecha)
        .on_conflict_do_nothing(index_elements=["tarea", "fecha_ny"])
        .returning(Ejecucion.id)).scalar()
    if id_ is None:
        # El UPDATE condicionado evita que dos procesos reintenten a la vez.
        id_ = s.execute(text(
            "update agente.ejecuciones set estado = 'en_curso', empezada = now(), "
            "terminada = null, error = :prefijo || coalesce(error, '') "
            "where tarea = :t and fecha_ny = :f and estado = 'fallida' "
            "and (error is null or not starts_with(error, :prefijo)) returning id"),
            {"t": tarea.value, "f": fecha, "prefijo": PREFIJO_REINTENTO}).scalar()
    if id_ is None:
        return None
    return s.execute(select(Ejecucion).where(Ejecucion.id == id_)
                     .execution_options(populate_existing=True)).scalar_one()


def liberar_huerfanas(s: Session) -> int:
    """Pasa a `fallida` las tareas que llevan demasiado `en_curso`: su proceso murió sin
    terminarlas. Así el reintento único las puede reclamar."""
    r = cast(CursorResult, s.execute(text(
        "update agente.ejecuciones set estado = 'fallida', terminada = now(), error = :e "
        "where estado = 'en_curso' and empezada < now() - make_interval(mins => :m)"),
        {"e": ERROR_HUERFANA, "m": MINUTOS_HUERFANA}))
    return r.rowcount


def terminar(s: Session, ej: Ejecucion, error: str | None) -> None:
    if error is not None and (ej.error or "").startswith(PREFIJO_REINTENTO):
        # Un fallo en el reintento conserva la marca: no se reclama una tercera vez.
        error = PREFIJO_REINTENTO + error
    ej.estado = "hecha" if error is None else "fallida"
    ej.terminada = func.now()
    ej.error = None if error is None else error[:MAX_ERROR]
    s.flush()


def evento(s: Session, origen: str, tipo: str, *, ticker: str | None = None,
           datos: dict[str, Any] | None = None, ejecucion_id: int | None = None) -> None:
    s.add(Evento(origen=origen, tipo=tipo, ticker=ticker, datos=datos or {},
                 ejecucion_id=ejecucion_id))
    s.flush()


def tickers_vigilados(s: Session) -> list[str]:
    """Posiciones actuales más seguimiento activo, sin duplicados y ordenados."""
    posiciones = set(libro.estado_posiciones(s))
    seguidos = set(s.execute(
        select(Seguimiento.ticker).where(Seguimiento.hasta.is_(None))).scalars())
    # Con una tesis abierta su precio tiene que llegar también: si no, nunca se puntúa.
    return sorted(posiciones | seguidos | set(tesis.tickers_abiertos(s)))


def _guardar_barras(s: Session, barras: dict[str, list[Barra]], hoy: date) -> None:
    acciones: list[libro.Accion] = []
    for ticker, lista in sorted(barras.items()):
        validas = [b for b in lista if b.dia <= hoy]
        libro.guardar_precios(s, ticker, [
            (b.dia, b.apertura, b.maximo, b.minimo, b.cierre, b.volumen) for b in validas])
        acciones += [libro.Accion(ticker, b.dia, b.dividendo, b.split) for b in validas
                     if b.dividendo > 0 or b.split != 1]
    if acciones:
        libro.registrar_acciones(s, acciones)


def _cierres(s: Session, tickers: list[str], hoy: date) -> tuple[dict[str, Decimal],
                                                                 dict[str, Decimal]]:
    de_hoy = {t: D(c) for t, c in s.execute(text(
        "select ticker, cierre from agente.precios where fecha = :h and ticker = any(:t)"),
        {"h": hoy, "t": tickers}).all()}
    previos: dict[str, Decimal] = {}
    # El previo va en las unidades de hoy: si hoy hubo split, ayer cotizaba multiplicado.
    for t, f, c in s.execute(text(
            "select distinct on (ticker) ticker, fecha, cierre from agente.precios "
            "where fecha < :h and ticker = any(:t) order by ticker, fecha desc"),
            {"h": hoy, "t": tickers}).all():
        previos[t] = D(c) / libro.factor_splits(s, t, f, hoy)
    return de_hoy, previos


def _cargar_precios(s: Session, ej: Ejecucion, hoy: date, tickers: list[str],
                    descargar: Descargar) -> None:
    """Descarga desde el primer cierre guardado de cada empresa, para volver a ver los splits
    ya pasados; si la preparación ya lo hizo, el despertar repite sin daño (upsert)."""
    primeras: dict[str, date] = {t: f for t, f in s.execute(text(
        "select ticker, min(fecha) from agente.precios where ticker = any(:t) group by ticker"),
        {"t": tickers}).all()}
    por_defecto = hoy - timedelta(days=DIAS_HISTORIA)
    desde = min(primeras.get(t, por_defecto) for t in tickers)
    barras = descargar(tickers, desde)
    sin_datos = sorted(set(tickers) - set(barras))
    # Con la mayoría sin precios no hay revisión fiable: la tarea falla y se reintenta, en vez de
    # darse por hecha con la base vacía. Unos pocos (una empresa deslistada) solo se anotan.
    if len(sin_datos) * 2 > len(tickers):
        raise RuntimeError(f"Yahoo sin precios para {len(sin_datos)} de {len(tickers)} empresas")
    if sin_datos:
        evento(s, "sistema", "sin_datos", datos={"tickers": sin_datos}, ejecucion_id=ej.id)
    _guardar_barras(s, barras, hoy)


def _desde_referencia(s: Session, hoy: date) -> date:
    # Desde el primer cierre guardado, como en `_cargar_precios`: un split pasado se vuelve a ver.
    primera = s.execute(text(
        "select min(fecha) from agente.precios where ticker = :t"),
        {"t": TICKER_REFERENCIA}).scalar()
    if primera is not None:
        return primera
    candidatas = [hoy - timedelta(days=DIAS_HISTORIA)]
    primera_decision = s.execute(text(
        "select min(fecha_ny) from agente.decisiones")).scalar()
    if primera_decision is not None:
        candidatas.append(primera_decision)
    if tesis.existe(s):
        primera_tesis = s.execute(text(
            "select min(fecha_referencia) from agente.tesis")).scalar()
        if primera_tesis is not None:
            candidatas.append(primera_tesis)
    return min(candidatas)


def _cargar_referencia(s: Session, hoy: date, descargar: Descargar) -> None:
    """Trae los cierres de SPY para comparar; si Yahoo no los trae, el resto sigue."""
    try:
        barras = descargar([TICKER_REFERENCIA], _desde_referencia(s, hoy))
    except Exception:  # noqa: BLE001 - sin SPY no se tumba la carga de lo vigilado
        logger.warning("Sin cierres de SPY para la referencia", exc_info=True)
        return
    lista = barras.get(TICKER_REFERENCIA) if barras else None
    if not lista:
        logger.warning("Yahoo no devolvió cierres de SPY para la referencia")
        return
    _guardar_barras(s, {TICKER_REFERENCIA: lista}, hoy)


LeerFundamentales = Callable[[str], dict]


def hacer_preparacion(s: Session, ej: Ejecucion, hoy: date,
                      descargar: Descargar = datos.descargar,
                      leer: LeerFundamentales | None = None) -> None:
    """Una hora antes del despertar: precios y fundamentales de la watchlist, ya guardados, para
    que `screen` enseñe las empresas enteras sin descargar nada en mitad del ciclo."""
    if not es_dia_de_bolsa(hoy):
        return
    from app.agente import herramientas, universo_foto

    estado_universo: dict[str, Any] = {}
    try:
        estado_universo = universo_foto.refrescar_si_hay_foto_nueva(s)
    except Exception as exc:  # noqa: BLE001 - el universo nunca tumba la preparación
        logger.exception("No se pudo refrescar el universo")
        estado_universo = {"estado": "error", "error": f"{type(exc).__name__}: {exc}"[:200]}
    # Sin lectura hay que dejar rastro: si no, un universo viejo pasa inadvertido.
    if estado_universo.get("estado") in ("refrescado", "error", "sin_lectura"):
        evento(s, "sistema", "universo_foto", datos=estado_universo, ejecucion_id=ej.id)
    tickers = tickers_vigilados(s)
    _cargar_referencia(s, hoy, descargar)
    if not tickers:
        evento(s, "sistema", "preparacion", datos={"empresas": 0}, ejecucion_id=ej.id)
        return
    _cargar_precios(s, ej, hoy, tickers, descargar)
    leidos, fallidos = herramientas.leer_fundamentales_lote(
        tickers, leer or herramientas.fundamentales_yahoo)
    if len(fallidos) * 2 > len(tickers):
        raise RuntimeError(
            f"Yahoo sin fundamentales para {len(fallidos)} de {len(tickers)} empresas")
    for ticker, datos_empresa in leidos.items():
        datos_empresa = herramientas._sin_mezclas(datos_empresa)
        s.execute(insert(Fundamentales).values(ticker=ticker, fecha_ny=hoy, datos=datos_empresa)
                  .on_conflict_do_update(index_elements=["ticker"],
                                         set_={"fecha_ny": hoy, "datos": datos_empresa}))
    s.flush()
    evento(s, "sistema", "preparacion", ejecucion_id=ej.id,
           datos={"empresas": len(tickers), "fundamentales": len(leidos),
                  "sin_fundamentales": fallidos})


def _fechas_de_resultados(s: Session, tickers: list[str]) -> dict[str, date]:
    """La próxima fecha de resultados que trae Yahoo en los fundamentales; sin fecha, sin fila."""
    filas = s.execute(text(
        "select ticker, datos->>'next_earnings_date' from agente.fundamentales "
        "where ticker = any(:t)"), {"t": tickers}).all()
    fechas: dict[str, date] = {}
    for ticker, bruto in filas:
        try:
            fechas[ticker] = date.fromisoformat(str(bruto)[:10])
        except ValueError:
            continue
    return fechas


def _mirar_extendido(s: Session, ej: Ejecucion, franja: Franja, tickers: list[str],
                     referencias: dict[str, Decimal], resultados: dict[str, date], hoy: date,
                     pedir: DescargarExtendido | None) -> list[vigia.Movimiento]:
    """Mira la franja fuera de sesión y deja cada movimiento fuerte en el registro, sin decidir."""
    precios = (pedir or datos.descargar_extendido)(tickers, franja, hoy)
    movimientos = vigia.movimientos_extendidos(franja.value, referencias, precios, resultados, hoy)
    for m in movimientos:
        evento(s, "vigia", f"movimiento_{franja.value}", ticker=m.ticker, datos=m.datos(),
               ejecucion_id=ej.id)
    evento(s, "sistema", franja.value, ejecucion_id=ej.id,
           datos={"empresas": len(tickers), "con_precio": len(precios),
                  "movimientos": len(movimientos)})
    return movimientos


def _niveles_de_seg(s: Session, seg: Seguimiento, hoy: date) -> list[vigia.Nivel]:
    """Niveles en las unidades de hoy: el precio se fijó en las de su fecha de cada nivel."""
    defecto = libro.dia_de(seg.actualizado_en or seg.creado) or seg.desde
    out: list[vigia.Nivel] = []
    for nivel in vigia.niveles_desde_json(seg.ticker, seg.niveles):
        desde_nivel = nivel.fecha or defecto
        factor = libro.factor_splits(s, seg.ticker, desde_nivel, hoy)
        out.append(vigia.ajustar_nivel(nivel, factor))
    return out


def _despertar_en_festivo(s: Session, ej: Ejecucion, hoy: date,
                          tickers: list[str],
                          sec_recientes: Callable[[str], list[dict[str, Any]]] | None = None,
                          memoria: dict[str, Any] | None = None) -> None:
    """Viernes festivo: revisa con el último cierre guardado, sin tocar precios ni valor."""
    if not tickers:
        _ciclo_del_cierre(s, ej, hoy, hay_alertas=False, tickers=[],
                          sec_recientes=sec_recientes, memoria=memoria)
        return
    _, previos = _cierres(s, tickers, hoy)
    cartera = libro.cartera(s, hoy)
    alertas = vigia.revisar(cartera, {}, previos, [], [], hoy)
    _ciclo_del_cierre(s, ej, hoy,
                      hay_alertas=vigia.hay_que_despertar(alertas),
                      alertas=alertas, movimientos=[],
                      posiciones={p.ticker for p in cartera.posiciones},
                      tickers=tickers, sec_recientes=sec_recientes, memoria=memoria)


def hacer_despertar(s: Session, ej: Ejecucion, hoy: date,
                    descargar: Descargar = datos.descargar,
                    extendido: DescargarExtendido | None = None,
                    sec_recientes: Callable[[str], list[dict[str, Any]]] | None = None,
                    memoria: dict[str, Any] | None = None
                    ) -> None:
    festivo = not es_dia_de_bolsa(hoy)
    libro.abrir_libro(s, hoy)
    tickers = tickers_vigilados(s)
    if festivo:
        _despertar_en_festivo(s, ej, hoy, tickers, sec_recientes=sec_recientes,
                              memoria=memoria)
        return
    _cargar_referencia(s, hoy, descargar)
    if not tickers:
        libro.guardar_valor_diario(s, hoy)
        _ciclo_del_cierre(s, ej, hoy, hay_alertas=False, tickers=[],
                          sec_recientes=sec_recientes, memoria=memoria)
        return
    _cargar_precios(s, ej, hoy, tickers, descargar)
    tesis.puntuar(s, hoy, ej.id)

    cierres, previos = _cierres(s, tickers, hoy)
    faltan = sorted(t for t in libro.estado_posiciones(s) if t not in cierres)
    if faltan:
        # Sin el cierre de hoy de todas las posiciones no se guarda valor_diario,
        # pero el vigía y el ciclo del cierre siguen corriendo con los cierres disponibles.
        evento(s, "sistema", "sin_cierre", datos={"tickers": faltan}, ejecucion_id=ej.id)
    else:
        libro.guardar_valor_diario(s, hoy)

    niveles: list[vigia.Nivel] = []
    for seg in s.execute(select(Seguimiento).where(Seguimiento.hasta.is_(None))).scalars():
        niveles += _niveles_de_seg(s, seg, hoy)
    resultados = _fechas_de_resultados(s, tickers)
    eventos = [vigia.Evento(t, f, "resultados") for t, f in resultados.items()]
    cartera = libro.cartera(s, hoy)
    alertas = vigia.revisar(cartera, cierres, previos, niveles, eventos, hoy)
    for a in alertas:
        evento(s, "vigia", a.codigo, ticker=a.ticker, datos={"valor": str(a.valor)},
               ejecucion_id=ej.id)
    movimientos: list[vigia.Movimiento] = []
    try:
        with s.begin_nested():  # un fallo aquí no deja la transacción del cierre abortada
            movimientos = _mirar_extendido(s, ej, Franja.POSTMARKET, tickers, cierres,
                                           resultados, hoy, extendido)
    except Exception as exc:
        # El postmarket es un añadido: sin él el agente decide igual con el cierre.
        logger.exception("Postmarket no disponible")
        error = f"{type(exc).__name__}: {exc}"[:200]
        evento(s, "sistema", "sin_postmarket", datos={"error": error}, ejecucion_id=ej.id)
    _ciclo_del_cierre(s, ej, hoy,
                      hay_alertas=vigia.hay_que_despertar(alertas) or bool(movimientos),
                      alertas=alertas, movimientos=movimientos,
                      posiciones={p.ticker for p in cartera.posiciones},
                      tickers=tickers, sec_recientes=sec_recientes, memoria=memoria)


def _generar_parte_diario(s: Session, ej: Ejecucion, hoy: date, motivo: str,
                          detalle: str | None = None) -> None:
    """Informe de código de la revisión; un fallo aquí no tumba la tarea."""
    try:
        with s.begin_nested():
            informes.generar_parte_diario(s, hoy, motivo=motivo, detalle=detalle)
    except Exception:  # noqa: BLE001 - el informe nunca tumba la tarea
        logger.exception("No se pudo generar el informe de código del %s", hoy.isoformat())
        _ = ej


def _motivo_sin_revision(s: Session, ej: Ejecucion) -> str:
    s.flush()
    fila = s.execute(text(
        "select tipo, datos from agente.eventos where ejecucion_id = :e and tipo in "
        "('presupuesto_agotado', 'proveedor_en_pausa', 'proveedor_pausado', 'ciclo_fallido') "
        "order by id desc limit 1"), {"e": ej.id}).first()
    if fila is None:
        return "el modelo no dejó decisión"
    if fila.tipo == "presupuesto_agotado":
        return "presupuesto de IA agotado"
    if fila.tipo in ("proveedor_en_pausa", "proveedor_pausado"):
        return "proveedor en pausa"
    if fila.tipo == "ciclo_fallido":
        motivo = fila.datos.get("motivo") if isinstance(fila.datos, dict) else None
        return f"fallo del modelo: {str(motivo)[:200]}" if motivo else "fallo del modelo"
    return "el modelo no dejó decisión"


def _ciclo_del_cierre(s: Session, ej: Ejecucion, hoy: date, hay_alertas: bool, *,
                      alertas: list[vigia.Alerta] | None = None,
                      movimientos: list[vigia.Movimiento] | None = None,
                      posiciones: set[str] | None = None, tickers: list[str] | None = None,
                      sec_recientes: Callable[[str], list[dict[str, Any]]] | None = None,
                      memoria: dict[str, Any] | None = None
                      ) -> None:
    """Revisión diaria del cierre en código; al modelo solo si hay motivo, y se le dice cuál."""
    # El alcance SEC sale de `despertares.alcance_elegible` (cartera o ficha): una sola
    # lista manda para preguntar en EDGAR y para enseñar al modelo.
    sec_nuevos = despertares.presentaciones_nuevas(s, hoy, recientes=sec_recientes)
    razones = despertares.razones(s, hoy, ej.id, hay_alertas, alertas=alertas,
                                  movimientos=movimientos, posiciones=posiciones,
                                  sec_nuevos=sec_nuevos)
    evento(s, "vigia", "ciclo_pendiente", datos=razones, ejecucion_id=ej.id)
    if memoria is not None:
        # En memoria desde el nacimiento, sin releer la base tras un error.
        memoria["ciclo"] = deepcopy(razones)
    if not razones["despertar"]:
        evento(s, "vigia", "sin_novedad", ejecucion_id=ej.id, datos={
            "ultima_sesion": razones["ultima_sesion"],
            "dias_desde_ultima_sesion": razones["dias_desde_ultima_sesion"]})
        _generar_parte_diario(s, ej, hoy, "sin_novedad")
        return
    _lanzar_ciclo(s, ej, hoy, [int(x["id"]) for x in razones["scheduled"]])


def _generar_informe(s: Session, ej: Ejecucion, hoy: date, decision_id: int) -> None:
    """El informe de la sesión, una vez; si falla o no hay presupuesto, las órdenes quedan."""
    if not ajustes.ia_activa:
        return
    from app.agente import ciclo

    cache: dict[str, Any] = {}

    def redactar(system: str, user: str) -> str:
        # Cliente y presupuesto perezosos: la nota sin operaciones no llama al modelo.
        if "llm" not in cache:
            cache["llm"] = _modelos()[0]
        return ciclo.presupuesto(s, hoy, ej.id).llamar_prosa(
            cache["llm"], ajustes.modelo, system, user, etapa="informe")

    try:
        with s.begin_nested():
            informes.generar(s, hoy, decision_id, redactar, modelo=ajustes.modelo,
                             ejecucion_id=ej.id)
    except Exception:  # noqa: BLE001 - el informe nunca tumba la tarea ni deshace órdenes
        logger.exception("No se pudo generar el informe de la sesión %s", decision_id)


def _lanzar_ciclo(s: Session, ej: Ejecucion, hoy: date,
                  programados: list[int] | None = None) -> None:
    """El ciclo con IA solo corre si está activada; si no, queda constancia. Los despertares
    programados vencidos se cierran solo si el ciclo guardó una decisión."""
    if not ajustes.ia_activa:
        evento(s, "sistema", "ia_apagada", ejecucion_id=ej.id)
        return
    from app.agente import busqueda, ciclo, herramientas

    llm, revisor_llm = _modelos()
    ctx = herramientas.Contexto(hoy=hoy, ejecucion_id=ej.id,
                                buscar=busqueda.buscador(s, hoy, ej.id))
    d = ciclo.despertar(s, hoy, llm=llm, revisor_llm=revisor_llm, ctx=ctx,
                        sombra=ajustes.sombra)
    if d is not None:
        # La decisión cierra también los vencidos gastados fuera de `scheduled`.
        despertares.cerrar_vencidos(s, hoy, ej.id)
    else:
        _generar_parte_diario(s, ej, hoy, "no_realizada", _motivo_sin_revision(s, ej))
    # Sin órdenes el informe sale ahora; con órdenes, tras ejecutarlas.
    if d is not None and d.id is not None and not s.execute(text(
            "select 1 from agente.ordenes where decision_id = :d limit 1"),
            {"d": d.id}).first():
        _generar_informe(s, ej, hoy, d.id)


def hacer_exploracion(s: Session, ej: Ejecucion, hoy: date,
                      ahora: datetime | None = None) -> None:
    """Sesión semanal de exploración del universo; un Fallo del ciclo tumba la tarea entera."""
    _ = ahora
    if not ajustes.ia_activa:
        evento(s, "sistema", "ia_apagada", ejecucion_id=ej.id)
        return
    from app.agente import busqueda, ciclo, herramientas

    ctx = herramientas.Contexto(hoy=hoy, ejecucion_id=ej.id,
                                buscar=busqueda.buscador(s, hoy, ej.id))
    d = ciclo.exploracion(s, hoy, ctx)
    evento(s, "sistema", "exploracion", datos={"decision_id": d.id, "tipo": d.tipo},
           ejecucion_id=ej.id)


def _modelos() -> tuple[Any, Any]:
    from app.llm import get_llm

    llm = get_llm(model=ajustes.modelo, reasoning_effort=ajustes.razonamiento,
                  stage="agente_ciclo", timeout=ajustes.timeout_llm_s)
    revisor_llm = get_llm(model=ajustes.modelo_revisor,
                          reasoning_effort=ajustes.razonamiento_revisor,
                          stage="agente_revisor", timeout=ajustes.timeout_llm_s)
    return llm, revisor_llm


def hacer_ejecucion(s: Session, ej: Ejecucion, hoy: date, ahora: datetime,
                    descargar: Descargar = datos.descargar) -> None:
    if not es_dia_de_bolsa(hoy):
        return
    pendientes = set(s.execute(select(Orden.ticker).where(
        Orden.estado == "pendiente", Orden.fecha_objetivo == hoy)).scalars())
    tickers = sorted(pendientes | set(libro.estado_posiciones(s)))
    if not tickers:
        return
    barras = descargar(tickers, hoy - timedelta(days=DIAS_EJECUCION))
    # Los splits de la ventana se registran antes de ejecutar: la posición previa ya va en
    # las unidades de hoy, como la apertura.
    acciones_ej = [libro.Accion(t, b.dia, b.dividendo, b.split)
                   for t, lista in barras.items() for b in lista if b.dia <= hoy
                   if b.dividendo > 0 or b.split != 1]
    if acciones_ej:
        libro.registrar_acciones(s, acciones_ej)
    precios: dict[str, libro.PrecioApertura] = {}
    for ticker, lista in barras.items():
        de_hoy = next((b for b in lista if b.dia == hoy), None)
        previas = [b for b in lista if b.dia < hoy]
        # Sin apertura de hoy o sin cierre previo no hay precio fiable: la orden espera.
        if de_hoy is None or de_hoy.apertura is None or not previas:
            continue
        previo = max(previas, key=lambda b: b.dia)
        factor = Decimal("1")
        for b in lista:
            if previo.dia < b.dia <= hoy and b.split > 0:
                factor *= b.split
        precios[ticker] = libro.PrecioApertura(ticker, previo.cierre / factor, de_hoy.apertura)

    parada = bool(s.execute(select(Estado.parada).where(Estado.id == 1)).scalar())
    resultado = libro.ejecutar_pendientes(s, hoy, precios, ahora, parada)
    por_id: dict[int, str] = {i: t for i, t in s.execute(select(Orden.id, Orden.ticker).where(
        Orden.id.in_([i for i, _ in resultado]))).all()} if resultado else {}
    for orden_id, estado in resultado:
        evento(s, "ejecutor", f"orden_{estado}", ticker=por_id.get(orden_id),
               datos={"orden_id": orden_id}, ejecucion_id=ej.id)
    # Ya resueltas sus órdenes, toca el informe de cada sesión afectada.
    if resultado:
        for decision_id in sorted({int(x) for x in s.execute(select(Orden.decision_id).where(
                Orden.id.in_([i for i, _ in resultado]))).scalars()}):
            _generar_informe(s, ej, hoy, decision_id)


def hacer_vigia_previo(s: Session, ej: Ejecucion, hoy: date,
                       extendido: DescargarExtendido | None = None) -> None:
    """Antes de abrir: el premarket de la watchlist frente al último cierre, solo registrado."""
    if not es_dia_de_bolsa(hoy):
        return
    tickers = tickers_vigilados(s)
    if not tickers:
        evento(s, "sistema", Franja.PREMARKET.value, datos={"empresas": 0}, ejecucion_id=ej.id)
        return
    _, previos = _cierres(s, tickers, hoy)
    _mirar_extendido(s, ej, Franja.PREMARKET, tickers, previos,
                     _fechas_de_resultados(s, tickers), hoy, extendido)


def hacer_consolidacion(s: Session, ej: Ejecucion, hoy: date,
                        revisor_llm: Any = None) -> None:  # noqa: ANN401
    r = cast(CursorResult, s.execute(text("delete from agente.noticias where caduca < now()")))
    datos_ev: dict[str, Any] = {"noticias_borradas": r.rowcount}
    if ajustes.ia_activa or revisor_llm is not None:
        datos_ev.update(_juicios_de_la_noche(s, ej, hoy, revisor_llm))
    evento(s, "sistema", "consolidacion", datos=datos_ev, ejecucion_id=ej.id)


def _juicios_de_la_noche(s: Session, ej: Ejecucion, hoy: date,
                         revisor_llm: Any) -> dict[str, Any]:  # noqa: ANN401
    """Lecciones propuestas y cambios de filosofía, con el revisor."""
    from app.agente import ciclo, interruptor, memoria, puerta

    if revisor_llm is None:
        revisor_llm = _modelos()[1]
    medido = ciclo.Medido(ciclo.presupuesto(s, hoy, ej.id), revisor_llm, ajustes.modelo_revisor,
                          "juicios")
    try:
        return {"lecciones_aprobadas": memoria.revisar_lecciones(s, medido),
                "filosofias_adoptadas": puerta.revisar_propuestas(s, hoy, medido)}
    except (ciclo.SinPresupuesto, ciclo.Fallo, interruptor.EnPausa) as exc:
        # Lo que quede pendiente se juzga la noche siguiente.
        return {"juicios_aplazados": f"{type(exc).__name__}: {str(exc)[:200]}"}


def _marcar_fallida(ej_id: int, tarea: Tarea, error: str,
                    ciclo: dict[str, Any] | None = None) -> None:
    with base.sesion() as s:
        ej = s.get(Ejecucion, ej_id)
        if ej is not None:
            terminar(s, ej, error)
            if ciclo is not None:
                # Sobrevive al rollback en esta sesión propia; la lectura toma el último.
                s.add(Evento(origen="vigia", tipo="ciclo_pendiente", datos=ciclo,
                             ejecucion_id=ej_id))
            avisos.avisar(s, "agente_tarea_fallida",
                          {"tarea": tarea.value, "error": error[:200]}, ej_id)


def _entregar_avisos() -> None:
    """Después de confirmar la tarea y en su propia sesión: un Vennett caído no la tumba."""
    if not avisos.configurado():
        return
    try:
        with base.con_actor("agente"), base.sesion() as s:
            avisos.entregar_pendientes(s)
    except Exception:
        logger.exception("Entrega de avisos fallida; se reintenta en la siguiente tarea")


def correr(tarea: Tarea, fecha: date, ahora: datetime,
           descargar: Descargar = datos.descargar,
           extendido: DescargarExtendido | None = None,
           sec_recientes: Callable[[str], list[dict[str, Any]]] | None = None) -> bool:
    """Hace la tarea y, ya confirmada, entrega los avisos pendientes."""
    hecha = _hacer(tarea, fecha, ahora, descargar, extendido, sec_recientes)
    _entregar_avisos()
    return hecha


def _hacer(tarea: Tarea, fecha: date, ahora: datetime, descargar: Descargar,
           extendido: DescargarExtendido | None,
           sec_recientes: Callable[[str], list[dict[str, Any]]] | None = None) -> bool:
    """Reclama y hace la tarea; si falla, deshace lo hecho y la deja `fallida`."""
    if tarea not in {t for t, _ in programa_del_dia(fecha)}:
        logger.info("Tarea %s de %s fuera del programa del día: se omite",
                    tarea.value, fecha)
        return False
    if tarea in (Tarea.DESPERTAR, Tarea.EXPLORACION, Tarea.CONSOLIDACION) \
            and en_hora_punta_deepseek(ahora):
        logger.info("Tarea %s de %s en hora punta de DeepSeek: se pospone",
                    tarea.value, fecha)
        return False
    if tarea is Tarea.EXPLORACION and fecha.weekday() != 4:
        logger.info("Tarea exploracion de %s no es viernes: se omite", fecha)
        return False
    error = ""
    memoria: dict[str, Any] = {}
    with base.con_actor("agente"):
        with base.sesion() as s:
            ej = reclamar(s, tarea, fecha)
            if ej is None:
                logger.info("Tarea %s de %s ya reclamada: se omite", tarea.value, fecha)
                return False
            ej_id = ej.id
            # El reclamo se confirma antes de trabajar para que nadie más entre.
            s.commit()
            try:
                if tarea is Tarea.DESPERTAR:
                    hacer_despertar(s, ej, fecha, descargar, extendido,
                                    sec_recientes=sec_recientes, memoria=memoria)
                elif tarea is Tarea.EXPLORACION:
                    hacer_exploracion(s, ej, fecha, ahora)
                elif tarea is Tarea.EJECUCION:
                    hacer_ejecucion(s, ej, fecha, ahora, descargar)
                elif tarea is Tarea.PREPARACION:
                    hacer_preparacion(s, ej, fecha, descargar)
                elif tarea is Tarea.VIGIA_PREVIO:
                    hacer_vigia_previo(s, ej, fecha, extendido)
                else:
                    hacer_consolidacion(s, ej, fecha)
                terminar(s, ej, None)
                logger.info("Tarea %s de %s hecha", tarea.value, fecha)
                return True
            except Exception as exc:
                logger.exception("Tarea %s de %s fallida", tarea.value, fecha)
                # Sin releer la base: la transaccion puede estar abortada.
                rescatado: dict[str, Any] | None = memoria.get("ciclo")
                s.rollback()
                error = f"{type(exc).__name__}: {exc}"
        _marcar_fallida(ej_id, tarea, error, rescatado)
    return False
