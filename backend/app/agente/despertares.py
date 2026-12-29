"""Despertares del agente: el código revisa a diario tras el cierre; al modelo solo se le llama
si hubo novedad, si venció un despertar propio o si pasó el plazo mínimo entre sesiones.

Los topes viven aquí, en código: el modelo elige el día y el motivo, nunca los límites."""

from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import date, timedelta
from typing import Any

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.agente import libro, vigia
from app.agente.config import AgenteSettings, ajustes
from app.agente.models import Despertar
from app.mercado.calendario import dias_de_bolsa, es_dia_de_bolsa

logger = logging.getLogger(__name__)

MAX_MOTIVO = 500
# Días naturales de sobra para contener el horizonte en días de bolsa (festivos incluidos).
_MARGEN_NATURAL = 2
# Lista blanca estricta de formularios que despiertan (sin Form 3/4/144 ni posesiones
# internas rutinarias, ni siquiera en cartera). El resto sigue consultable con sec_list.
FORMULARIOS_MATERIALES = frozenset({
    "10-K", "10-K/A", "10-Q", "10-Q/A", "8-K", "8-K/A", "6-K", "6-K/A",
    "SC 13D", "SC 13D/A", "SC 13G", "SC 13G/A",
    "SCHEDULE 13D", "SCHEDULE 13D/A", "SCHEDULE 13G", "SCHEDULE 13G/A",
    "S-3ASR", "S-4", "S-4/A", "425",
})


def horizonte(hoy: date, cfg: AgenteSettings = ajustes) -> date:
    """El último día de bolsa que se puede programar desde hoy."""
    n = cfg.despertares_horizonte_dias
    return dias_de_bolsa(hoy + timedelta(days=1), hoy + timedelta(days=n * _MARGEN_NATURAL))[n - 1]


def _lunes(d: date) -> date:
    return d - timedelta(days=d.weekday())


def nuevos_esta_semana(s: Session, hoy: date) -> int:
    """Programados en la semana de hoy, cancelados incluidos: cancelar no devuelve cupo."""
    lunes = _lunes(hoy)
    return s.execute(select(func.count()).select_from(Despertar).where(
        Despertar.programado_el.between(lunes, lunes + timedelta(days=6)))).scalar_one()


def _pendientes(s: Session, hoy: date | None = None) -> list[Despertar]:
    """Pendientes; con hoy, solo los futuros: los vencidos ya van en las razones del ciclo."""
    s.flush()
    consulta = select(Despertar).where(Despertar.estado == "pendiente")
    if hoy is not None:
        consulta = consulta.where(Despertar.fecha_ny > hoy)
    return list(s.execute(consulta.order_by(Despertar.fecha_ny)).scalars())


def pendientes(s: Session, hoy: date | None = None) -> list[dict[str, Any]]:
    return [{"id": d.id, "date": d.fecha_ny.isoformat(), "reason": d.motivo,
             "scheduled_on": d.programado_el.isoformat()} for d in _pendientes(s, hoy)]


def topes(s: Session, hoy: date, cfg: AgenteSettings = ajustes) -> dict[str, Any]:
    """Lo que el modelo necesita saber para no chocar con los límites."""
    return {"pending_max": cfg.despertares_pendientes_max,
            "new_per_week_max": cfg.despertares_semana_max,
            "new_this_week": nuevos_esta_semana(s, hoy),
            "latest_date": horizonte(hoy, cfg).isoformat()}


def programar(s: Session, hoy: date, fecha: date, motivo: str, ejecucion_id: int | None,
              cfg: AgenteSettings = ajustes) -> Despertar:
    """Valida contra los topes y guarda; los errores van en inglés porque los lee el modelo."""
    motivo = motivo.strip()
    if not motivo:
        raise ValueError("reason must not be empty")
    if len(motivo) > MAX_MOTIVO:
        raise ValueError(f"reason must be at most {MAX_MOTIVO} characters")
    if fecha <= hoy:
        raise ValueError("date must be a future trading day")
    if not es_dia_de_bolsa(fecha):
        raise ValueError(f"{fecha.isoformat()} is not a trading day")
    ultimo = horizonte(hoy, cfg)
    if fecha > ultimo:
        raise ValueError(f"date is beyond the horizon of {cfg.despertares_horizonte_dias} "
                         f"trading days (latest {ultimo.isoformat()})")
    actuales = _pendientes(s, hoy)
    mismo_dia = next((d for d in actuales if d.fecha_ny == fecha), None)
    if mismo_dia is not None:
        raise ValueError(f"wake-up {mismo_dia.id} is already scheduled for that day; cancel it "
                         "first if you want a different reason")
    if len(actuales) >= cfg.despertares_pendientes_max:
        raise ValueError(f"already {len(actuales)} pending wake-ups, the maximum; cancel one "
                         "first")
    if nuevos_esta_semana(s, hoy) >= cfg.despertares_semana_max:
        raise ValueError(f"weekly limit of {cfg.despertares_semana_max} new wake-ups reached "
                         "(cancelled ones count)")
    d = Despertar(fecha_ny=fecha, motivo=motivo, programado_el=hoy,
                  programado_en_ejecucion=ejecucion_id)
    s.add(d)
    s.flush()
    return d


def cancelar(s: Session, despertar_id: int, motivo: str) -> Despertar:
    motivo = motivo.strip()
    if not motivo:
        raise ValueError("reason must not be empty")
    s.flush()
    d = s.get(Despertar, despertar_id)
    if d is None or d.estado != "pendiente":
        raise ValueError(f"no pending wake-up with id {despertar_id}")
    d.estado = "cancelado"
    d.cancelado_motivo = motivo[:MAX_MOTIVO]
    s.flush()
    return d


def vencer(s: Session, hoy: date, ejecucion_id: int) -> list[dict[str, Any]]:
    """Los pendientes de hoy o anteriores (un día sin revisión no los pierde), sin cerrarlos:
    un despertar vencido solo se marca hecho cuando una decisión quedó guardada."""
    s.flush()
    vencidos = list(s.execute(select(Despertar).where(
        Despertar.estado == "pendiente", Despertar.fecha_ny <= hoy)
        .order_by(Despertar.fecha_ny, Despertar.id)).scalars())
    return [{"id": d.id, "date": d.fecha_ny.isoformat(), "reason": d.motivo,
             "scheduled_on": d.programado_el.isoformat()} for d in vencidos]


def cerrar(s: Session, ids: list[int], ejecucion_id: int) -> None:
    """Marca hechos los despertares dados, una vez guardada la decisión de su sesión."""
    if not ids:
        return
    s.flush()
    for d in s.execute(select(Despertar).where(
            Despertar.id.in_(ids), Despertar.estado == "pendiente")).scalars():
        d.estado = "hecho"
        d.cerrado_en_ejecucion = ejecucion_id
    s.flush()


def cerrar_vencidos(s: Session, hoy: date, ejecucion_id: int) -> None:
    """Al guardar una decisión quedan hechos todos los vencidos pendientes."""
    s.flush()
    for d in s.execute(select(Despertar).where(
            Despertar.estado == "pendiente", Despertar.fecha_ny <= hoy)).scalars():
        d.estado = "hecho"
        d.cerrado_en_ejecucion = ejecucion_id
    s.flush()


def ultima_sesion(s: Session, hoy: date) -> date | None:
    """Fecha de la última sesión diaria hasta hoy. La exploración del viernes también guarda
    decisión, pero no es una revisión diaria y no mueve el plazo de siete días."""
    s.flush()
    return s.execute(text(
        "select max(d.fecha_ny) from agente.decisiones d where d.fecha_ny <= :h "
        "and not exists (select 1 from agente.ejecuciones x "
        "where x.id = d.ejecucion_id and x.tarea = 'exploracion')"),
        {"h": hoy}).scalar()


def _previas_en_la_ultima_decision(s: Session, hoy: date) -> set[tuple[str, str | None]]:
    """Alertas de la última sesión con decisión: respaldo sin ciclos guardados."""
    s.flush()
    filas = s.execute(text(
        "select e.tipo, e.ticker from agente.eventos e "
        "join agente.ejecuciones x on x.id = e.ejecucion_id "
        "where e.origen = 'vigia' and x.tarea = 'despertar' and x.fecha_ny < :h "
        "and x.fecha_ny = (select max(d.fecha_ny) from agente.decisiones d "
        "join agente.ejecuciones x2 on x2.id = d.ejecucion_id "
        "where x2.tarea = 'despertar' and d.fecha_ny < :h) "
        "and e.tipo = any(:tipos)"),
        {"h": hoy, "tipos": list(vigia.CODIGOS_CARTERA)}).all()
    return {(f.tipo, f.ticker) for f in filas}


_Hist = tuple[date, int, dict[str, Any], bool]
_CLAVES_INTENTOS: dict[str, tuple[str, ...]] = {
    "nivel_cruzado": ("ticker", "valor"),
    "movimiento_fuerte": ("ticker", "valor"),
    "resultados": ("ticker", "valor"),
    "movimientos_extendidos": ("ticker", "valor"),
    "cartera": ("codigo", "ticker")}


def _historial(s: Session, hoy: date) -> list[_Hist]:
    """Ciclos antes de hoy (el último por ejecución) y si esa ejecución dejó decisión."""
    s.flush()
    filas = s.execute(text(
        "select e.fecha_ny as fecha, e.id as ejecucion_id, ev.datos as datos "
        "from agente.ejecuciones e "
        "join agente.eventos ev on ev.ejecucion_id = e.id and ev.tipo = 'ciclo_pendiente' "
        "where e.tarea = 'despertar' and e.fecha_ny < :h "
        "order by e.fecha_ny asc, e.id asc, ev.id asc"),
        {"h": hoy}).all()
    por_ejecucion: dict[int, tuple[date, dict[str, Any]]] = {}
    for fila in filas:
        if isinstance(fila.datos, dict):
            por_ejecucion[fila.ejecucion_id] = (fila.fecha, fila.datos)
    items = sorted(por_ejecucion.items(), key=lambda kv: (kv[1][0], kv[0]))
    if not items:
        return []
    con_decision = set(s.execute(text(
        "select ejecucion_id from agente.decisiones "
        "where ejecucion_id = any(:ids)"),
        {"ids": [eid for eid, _v in items]}).scalars())
    return [(fecha, eid, datos, eid in con_decision)
            for eid, (fecha, datos) in items]


def _clave_de(tipo: str, item: dict[str, Any]) -> tuple[Any, ...]:
    if tipo == "presentaciones_sec":
        return _clave_sec(item)
    if tipo == "scheduled":
        return (item.get("id"),)
    return tuple(item.get(c) for c in _CLAVES_INTENTOS[tipo])


def _presentes_de(datos: dict[str, Any], tipo: str) -> list[dict[str, Any]]:
    """Presencia cruda del día; en eventos viejos sin guardar, lo que quedó vigente."""
    guardados = datos.get("presentes")
    lista = guardados.get(tipo) if isinstance(guardados, dict) else None
    if not isinstance(lista, list):
        lista = datos.get(tipo) or []
    return [x for x in lista if isinstance(x, dict)]


def _mapa_historia(hist: list[_Hist], tipo: str) -> tuple[
        dict[tuple[Any, ...], list[date]], dict[tuple[Any, ...], list[date]],
        dict[tuple[Any, ...], dict[str, Any]]]:
    """Días crudos, días fallidos vigentes y último detalle por asunto de un tipo."""
    crudos: dict[tuple[Any, ...], set[date]] = {}
    fallos: dict[tuple[Any, ...], list[date]] = {}
    ultimos: dict[tuple[Any, ...], dict[str, Any]] = {}
    for fecha, _eid, datos, con_decision in hist:
        for item in _presentes_de(datos, tipo):
            crudos.setdefault(_clave_de(tipo, item), set()).add(fecha)
        if con_decision:
            continue
        vistas: set[tuple[Any, ...]] = set()
        for item in datos.get(tipo) or []:
            if not isinstance(item, dict):
                continue
            clave = _clave_de(tipo, item)
            ultimos[clave] = item
            if clave not in vistas:
                fallos.setdefault(clave, []).append(fecha)
                vistas.add(clave)
    return ({k: sorted(v) for k, v in crudos.items()}, fallos, ultimos)


def _inicio_ocurrencia(fechas: list[date], revisiones: list[date]) -> date | None:
    """Primer día de la presencia continua que termina en el último día crudo."""
    if not fechas:
        return None
    crudas = set(fechas)
    ultimo = fechas[-1]
    inicio = ultimo
    for fecha in reversed(revisiones):
        if fecha > ultimo:
            continue
        if fecha not in crudas:
            break
        inicio = fecha
    return inicio


def _inicio_para_hoy(clave: tuple[Any, ...], crudos: dict[tuple[Any, ...], list[date]],
                     revisiones: list[date]) -> date | None:
    """Inicio si hoy sigue la ocurrencia de ayer; None si hoy empieza una nueva."""
    if not revisiones or revisiones[-1] not in set(crudos.get(clave, [])):
        return None
    return _inicio_ocurrencia(crudos.get(clave, []), revisiones)


def _intentos_en(inicio: date | None, fallos: list[date], ancla: date,
                 ) -> tuple[int, date | None]:
    """Intentos fallidos de esta ocurrencia tras la última decisión; sin inicio, cero."""
    if inicio is None:
        return 0, None
    fechas = [f for f in fallos if f >= inicio and f > ancla]
    return len(fechas), (fechas[-1] if fechas else None)


def _clave_sec(item: dict[str, Any]) -> tuple[Any, ...]:
    accesion = item.get("accesion")
    if accesion:
        return ("accesion", str(accesion).strip())
    return ("sin_accesion", item.get("ticker"), item.get("fecha"), item.get("formulario"))


def _periodo_de(hoy: date, hist: list[_Hist], ancla: date, ultima: date | None,
                cfg: AgenteSettings) -> tuple[bool, date | None]:
    """Este ciclo de siete días: su intento, su reintento o el siguiente ciclo."""
    fallos = sorted({fecha for fecha, _eid, datos, con_decision in hist
                     if not con_decision and fecha > ancla
                     and "periodo" in (datos.get("motivos") or [])})
    segmentos: list[list[date]] = []
    for fecha in fallos:
        if segmentos and (fecha - segmentos[-1][-1]).days < cfg.sesion_minima_dias:
            segmentos[-1].append(fecha)
        else:
            segmentos.append([fecha])
    if segmentos and len(segmentos[-1]) == 1:
        return True, segmentos[-1][-1]
    if segmentos and (hoy - segmentos[-1][-1]).days < cfg.sesion_minima_dias:
        return False, None
    debido = ultima is None or (hoy - ultima).days >= cfg.sesion_minima_dias
    return debido, None


def _previas_cartera(s: Session, hoy: date, hist: list[_Hist]) -> set[tuple[str, str | None]]:
    """Estados de cartera en la revisión anterior; sin historial, los de la última decisión."""
    # Los eventos anteriores a este registro no traen "presentes": no sirven de estado previo.
    if hist and isinstance(hist[-1][2].get("presentes"), dict):
        return {(x.get("codigo"), x.get("ticker"))
                for x in _presentes_de(hist[-1][2], "cartera")}
    return _previas_en_la_ultima_decision(s, hoy)


# Ventana de presentaciones que pueden avisarse: una indexada tarde llega en días, no en meses.
_VENTANA_SEC_DIAS = 30
_PASO_SEC_SEGUNDOS = 60.0  # objetivo del paso SEC entero, repartido por petición
_PLAZO_MAX_EMPRESA_S = 5.0  # ninguna petición del paso pasa de aquí


def _sec_existe(s: Session) -> bool:
    """Sin la migración 017 no hay registro: la deduplicación vuelve a ser por fecha."""
    return s.execute(text(
        "select to_regclass('agente.presentaciones_sec')")).scalar_one() is not None


def alcance_elegible(s: Session) -> set[str]:
    """El único alcance que despierta por SEC: posiciones abiertas o empresa con ficha.

    Lo consultan EDGAR y lo muestra el prompt: nadie más entra. Sin tabla de fichas
    (SQLite de pruebas) manda solo la cartera."""
    elegibles = set(libro.estado_posiciones(s))
    try:
        with s.begin_nested():
            elegibles |= {str(t) for t in s.execute(
                text("select ticker from agente.fichas")).scalars()}
    except Exception:  # noqa: BLE001 — sin tabla de fichas no hay fichas que añadir
        logger.warning("Sin agente.fichas al calcular el alcance SEC; solo la cartera.")
    return elegibles


def presentaciones_nuevas(s: Session, hoy: date,
                          recientes: Callable[..., list[dict[str, Any]]] | None = None,
                          cfg: AgenteSettings = ajustes,
                          alcance: set[str] | None = None,
                          presupuesto_s: float = _PASO_SEC_SEGUNDOS,
                          plazo_max_s: float = _PLAZO_MAX_EMPRESA_S) -> list[dict[str, Any]]:
    """Presentaciones SEC nuevas del alcance (cartera más fichas), deduplicadas por accesión.

    Solo despiertan los formularios de `FORMULARIOS_MATERIALES` de empresas en el alcance
    (`alcance_elegible` si no se pasa otro): ni se consultan las demás en EDGAR ese día, y
    las suyas quedan al alcance de `sec_list` sin despertar. Una con fecha anterior a la
    última sesión también cuenta si EDGAR la indexó tarde y aún no se avisó. Para una
    empresa sin nada registrado manda una ventana deslizante: solo cuentan las
    presentaciones de los últimos `sesion_minima_dias` días, sin marca de «ya consultada»,
    así que un fallo o un índice tardío de EDGAR se recupera al día siguiente mientras
    siga dentro de la ventana, y la deduplicación por accesión evita repetir. Avisada un día, no se
    repite ese día; si la sesión falló sin decisión, vuelve al día siguiente una sola vez y
    después queda gastada, sin volver a avisar."""
    from app.agente import sec

    if not sec.configurada():
        return []
    if recientes is None:
        recientes = sec.recientes
    ultima = ultima_sesion(s, hoy)
    con_registro = _sec_existe(s)
    registradas: dict[str, tuple[str, date, bool]] = {}
    if con_registro:
        # Lo avisado antes de la última decisión diaria ya quedó manejado por esa sesión.
        if ultima is not None:
            s.execute(text(
                "update agente.presentaciones_sec set manejada = true "
                "where not manejada and ultimo_dia <= :u"), {"u": ultima})
            s.flush()
        registradas = {f.accesion: (str(f.ticker), f.ultimo_dia, bool(f.manejada))
                       for f in s.execute(text(
            "select accesion, ticker, ultimo_dia, manejada from agente.presentaciones_sec")).all()}
    desde = ultima if ultima is not None else hoy - timedelta(days=cfg.sesion_minima_dias)
    limite = hoy - timedelta(days=_VENTANA_SEC_DIAS)
    _crudos_sec, fallos_sec, _ultimos_sec = _mapa_historia(_historial(s, hoy),
                                                           "presentaciones_sec")
    out: list[dict[str, Any]] = []
    vistas: set[str] = set()
    tickers_registrados = {v[0] for v in registradas.values()}
    # Un solo alcance para consultar y para mostrar: el de `alcance_elegible`. Se pide a
    # TODAS cada cierre, sin rotación ni corte por presupuesto total: cartera primero solo
    # como orden. Cada petición lleva su propio plazo, min(plazo_max_s, presupuesto/n),
    # que corta la petición en curso (mapa de tickers incluido en la primera); con eso el
    # paso entero queda en ~presupuesto_s aunque EDGAR vaya lento, y la que falle se
    # reintenta en el próximo cierre (su ventana de 7 días la cubre).
    elegibles = alcance_elegible(s) if alcance is None else set(alcance)
    en_cartera = set(libro.estado_posiciones(s))
    espacio = sorted(elegibles & en_cartera) + sorted(elegibles - en_cartera)
    plazo = min(plazo_max_s, presupuesto_s / len(espacio)) if espacio else plazo_max_s
    fallos = 0
    for ticker in espacio:
        try:
            try:
                filas = recientes(ticker, plazo_s=plazo)
            except TypeError:
                filas = recientes(ticker)  # callable sin plazo por petición (tests)
        except Exception:  # noqa: BLE001 - sin EDGAR la revisión sigue con el resto
            fallos += 1
            logger.exception("Presentaciones SEC no disponibles para %s", ticker)
            continue
        for fila in filas or []:
            if not isinstance(fila, dict):
                continue
            try:
                fecha = date.fromisoformat(str(fila.get("fecha") or "")[:10])
            except ValueError:
                continue
            accesion = str(fila.get("accesion") or "").strip() or None
            if str(fila.get("formulario") or "").strip().upper() not in FORMULARIOS_MATERIALES:
                continue
            if con_registro:
                if not limite < fecha <= hoy:
                    continue
                if (ticker not in tickers_registrados
                        and fecha <= hoy - timedelta(days=cfg.sesion_minima_dias)):
                    continue  # sin registrar: ventana deslizante de sesion_minima_dias
                if accesion:
                    if accesion in vistas:
                        continue
                    registro = registradas.get(accesion)
                    if registro is not None and (registro[2] or registro[1] >= hoy):
                        continue
                elif ultima is not None and fecha <= ultima:
                    continue
            elif not desde < fecha <= hoy:
                continue
            candidata = {"ticker": str(fila.get("ticker") or ticker),
                         "formulario": str(fila.get("formulario") or ""),
                         "fecha": fecha.isoformat(), "accesion": fila.get("accesion")}
            n_intentos = len(fallos_sec.get(_clave_sec(candidata), []))
            if n_intentos >= 2:
                if accesion:
                    vistas.add(accesion)
                if con_registro and accesion:
                    # Sin fila si ambos intentos rodaron atrás: se crea ya manejada.
                    s.execute(text(
                        "insert into agente.presentaciones_sec "
                        "(accesion, ticker, fecha, ultimo_dia, manejada) "
                        "values (:a, :t, :f, :h, true) "
                        "on conflict (accesion) do update set "
                        "ticker = excluded.ticker, fecha = excluded.fecha, "
                        "ultimo_dia = excluded.ultimo_dia, manejada = true"),
                        {"a": accesion, "t": candidata["ticker"], "f": fecha, "h": hoy})
                    s.flush()
                continue
            if accesion:
                vistas.add(accesion)
            out.append({"ticker": str(fila.get("ticker") or ticker),
                        "formulario": str(fila.get("formulario") or ""),
                        "fecha": fecha.isoformat(), "accesion": fila.get("accesion"),
                        "url": fila.get("url")})
    if con_registro:
        for f in out:
            if not f["accesion"]:
                continue
            s.execute(text(
                "insert into agente.presentaciones_sec (accesion, ticker, fecha, ultimo_dia) "
                "values (:a, :t, :f, :h) on conflict (accesion) do update set "
                "ticker = excluded.ticker, fecha = excluded.fecha, "
                "ultimo_dia = excluded.ultimo_dia, manejada = false"),
                {"a": str(f["accesion"]).strip(), "t": f["ticker"],
                 "f": date.fromisoformat(f["fecha"]), "h": hoy})
        s.flush()
    if fallos:
        logger.warning(
            "Presentaciones SEC sin consultar hoy: %d de %d empresas "
            "(plazo por petición %.2f s); se reintentan en el próximo cierre",
            fallos, len(espacio), plazo)
    return out


def razones(s: Session, hoy: date, ejecucion_id: int, hay_alertas: bool,
            alertas: list[Any] | None = None, movimientos: list[Any] | None = None,
            posiciones: set[str] | None = None, sec_nuevos: list[dict[str, Any]] | None = None,
            cfg: AgenteSettings = ajustes) -> dict[str, Any]:
    """Motivos para llamar hoy al modelo; los despertares propios vencidos se listan aquí
    y se cierran al gastar su reintento o al guardar una decisión."""
    programados = vencer(s, hoy, ejecucion_id)
    ultima = ultima_sesion(s, hoy)
    dias = (hoy - ultima).days if ultima is not None else None
    ancla = ultima or date(1900, 1, 1)
    hist = _historial(s, hoy)
    revisiones = sorted({fecha for fecha, _eid, _datos, _con in hist})
    grupos = vigia.novedades(alertas or [], movimientos or [], posiciones or set(),
                             previas=_previas_cartera(s, hoy, hist))
    cruda_cartera: list[dict[str, Any]] = []
    vistas_cartera: set[tuple[Any, ...]] = set()
    for a in alertas or []:
        codigo, ticker = getattr(a, "codigo", None), getattr(a, "ticker", None)
        if codigo in vigia.CODIGOS_CARTERA and (codigo, ticker) not in vistas_cartera:
            vistas_cartera.add((codigo, ticker))
            cruda_cartera.append({"codigo": codigo, "ticker": ticker,
                                  "valor": str(getattr(a, "valor", ""))})
    frescos: dict[str, list[dict[str, Any]]] = {
        "nivel_cruzado": grupos["nivel_cruzado"],
        "movimiento_fuerte": grupos["movimiento_fuerte"],
        "resultados": grupos["resultados"],
        "movimientos_extendidos": grupos["movimientos_extendidos"],
        "cartera": grupos["cartera"],
        "presentaciones_sec": list(sec_nuevos or []),
        "scheduled": programados}
    # Cada ocurrencia admite su intento y uno de reintento; una ausencia la cierra.
    # Lo crudo de hoy se guarda en `presentes` para ver mañana si hubo ausencia. De las
    # presentaciones SEC solo va la clave (sin la URL, que ya viaja en el detalle del prompt).
    presentes: dict[str, list[dict[str, Any]]] = {**frescos, "cartera": cruda_cartera}
    presentes["presentaciones_sec"] = [
        {clave: item.get(clave) for clave in ("accesion", "ticker", "formulario", "fecha")}
        for item in frescos["presentaciones_sec"]]
    reintento_fechas: list[date] = []
    detalles: dict[str, list[dict[str, Any]]] = {}
    mapas: dict[str, tuple[dict[tuple[Any, ...], list[date]],
                           dict[tuple[Any, ...], list[date]]]] = {}
    for tipo in ("nivel_cruzado", "movimiento_fuerte", "resultados",
                 "movimientos_extendidos", "cartera"):
        crudos, fallos, ultimos = _mapa_historia(hist, tipo)
        mapas[tipo] = (crudos, fallos)
        vigentes: list[dict[str, Any]] = []
        vistos: set[tuple[Any, ...]] = set()
        for item in frescos[tipo]:
            clave = _clave_de(tipo, item)
            if clave in vistos:
                continue
            vistos.add(clave)
            n_intentos, ultimo = _intentos_en(
                _inicio_para_hoy(clave, crudos, revisiones), fallos.get(clave, []), ancla)
            if n_intentos >= 2:
                continue
            vigentes.append(item)
            if n_intentos == 1 and ultimo is not None:
                reintento_fechas.append(ultimo)
        for clave, fechas_fallo in fallos.items():
            if clave in vistos:
                continue
            inicio = _inicio_ocurrencia(crudos.get(clave, []), revisiones) or fechas_fallo[0]
            n_intentos, ultimo = _intentos_en(inicio, fechas_fallo, ancla)
            if n_intentos == 1 and ultimo is not None:
                vigentes.append(ultimos[clave])
                vistos.add(clave)
                reintento_fechas.append(ultimo)
        detalles[tipo] = vigentes
    crudos_c, fallos_c = mapas["cartera"]
    gastada_cartera: list[dict[str, Any]] = []
    for item in cruda_cartera:
        clave = _clave_de("cartera", item)
        n_intentos, _ultimo = _intentos_en(
            _inicio_para_hoy(clave, crudos_c, revisiones), fallos_c.get(clave, []), ancla)
        if n_intentos >= 2:
            gastada_cartera.append(item)
    _crudos, fallos_sec, ultimos_sec = _mapa_historia(hist, "presentaciones_sec")
    sec_vigentes: list[dict[str, Any]] = []
    vistos_sec: set[tuple[Any, ...]] = set()
    for item in frescos["presentaciones_sec"]:
        clave = _clave_sec(item)
        if clave in vistos_sec:
            continue
        vistos_sec.add(clave)
        fechas = fallos_sec.get(clave, [])
        if len(fechas) >= 2:
            continue
        sec_vigentes.append(item)
        if len(fechas) == 1:
            reintento_fechas.append(fechas[-1])
    elegibles_reintento: set[str] | None = None
    for clave, fechas in fallos_sec.items():
        if len(fechas) == 1 and fechas[-1] > ancla and clave not in vistos_sec:
            # El reintento enseña solo lo que hoy sigue en el alcance: una empresa que
            # vendió su posición y perdió su ficha no despierta hoy por ayer.
            if elegibles_reintento is None:
                elegibles_reintento = alcance_elegible(s)
            if str(ultimos_sec[clave].get("ticker") or "") not in elegibles_reintento:
                continue
            sec_vigentes.append(ultimos_sec[clave])
            reintento_fechas.append(fechas[-1])
    detalles["presentaciones_sec"] = sec_vigentes
    _crudos, fallos_sch, _ultimos = _mapa_historia(hist, "scheduled")
    scheduled: list[dict[str, Any]] = []
    gastados: list[int] = []
    for item in programados:
        fechas = fallos_sch.get(_clave_de("scheduled", item), [])
        if len(fechas) >= 2:
            gastados.append(int(item["id"]))
            continue
        scheduled.append(item)
        if len(fechas) == 1:
            reintento_fechas.append(fechas[-1])
    if gastados:
        # Gastado no vuelve: se cierra aunque hoy no haya decisión que lo cierre.
        cerrar(s, gastados, ejecucion_id)
    periodo, periodo_reintento = _periodo_de(hoy, hist, ancla, ultima, cfg)
    if periodo and periodo_reintento is not None:
        reintento_fechas.append(periodo_reintento)
    motivos: list[str] = []
    if detalles["nivel_cruzado"]:
        motivos.append("nivel_cruzado")
    if detalles["movimiento_fuerte"] or detalles["movimientos_extendidos"]:
        motivos.append("movimiento_fuerte")
    if detalles["resultados"]:
        motivos.append("resultados")
    if detalles["presentaciones_sec"]:
        motivos.append("presentacion_sec")
    if detalles["cartera"]:
        motivos.append("cartera")
    if scheduled:
        motivos.append("despertar_programado")
    if periodo:
        motivos.append("periodo")
    if hoy.weekday() == 4:
        motivos.append("revision_semanal")
    if periodo and gastada_cartera:
        # La cartera gastada no despierta por si sola, pero se ensena en el periodo.
        presentes_cartera = {(x.get("codigo"), x.get("ticker")) for x in detalles["cartera"]}
        detalles["cartera"] += [x for x in gastada_cartera
                                if (x.get("codigo"), x.get("ticker")) not in presentes_cartera]
    despertar = bool(motivos)
    return {"daily_review": True,
            "alerts": bool(hay_alertas or alertas or movimientos),
            "scheduled": scheduled, "despertar": despertar, "motivos": motivos,
            "sin_novedad": not despertar,
            "ultima_sesion": ultima.isoformat() if ultima is not None else None,
            "dias_desde_ultima_sesion": dias,
            "reintento_de": max(reintento_fechas).isoformat() if reintento_fechas else None,
            "nivel_cruzado": detalles["nivel_cruzado"],
            "movimiento_fuerte": detalles["movimiento_fuerte"],
            "resultados": detalles["resultados"],
            "movimientos_extendidos": detalles["movimientos_extendidos"],
            "cartera": detalles["cartera"],
            "presentaciones_sec": detalles["presentaciones_sec"],
            "presentes": presentes}


def razones_de(s: Session, ejecucion_id: int | None) -> dict[str, Any] | None:
    """Las razones guardadas en el evento `ciclo_pendiente` de esa ejecución, para el prompt."""
    if ejecucion_id is None:
        return None
    s.flush()
    datos = s.execute(text(
        "select datos from agente.eventos where ejecucion_id = :e and tipo = 'ciclo_pendiente' "
        "order by id desc limit 1"), {"e": ejecucion_id}).scalar()
    if not isinstance(datos, dict) or not datos:
        return None
    # `presentes` es el libro de ocurrencias, no texto para el modelo.
    return {k: v for k, v in datos.items() if k != "presentes"} or None
