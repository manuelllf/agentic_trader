"""Despertares del agente: el código revisa a diario tras el cierre; al modelo solo se le llama
si hubo novedad, si venció un despertar propio o si pasó el plazo mínimo entre sesiones.

Los topes viven aquí, en código: el modelo elige el día y el motivo, nunca los límites."""

from __future__ import annotations

import json
import logging
from collections.abc import Callable
from datetime import date, timedelta
from typing import Any

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.agente import vigia
from app.agente.config import AgenteSettings, ajustes
from app.agente.models import Despertar
from app.mercado.calendario import dias_de_bolsa, es_dia_de_bolsa

logger = logging.getLogger(__name__)

MAX_MOTIVO = 500
# Días naturales de sobra para contener el horizonte en días de bolsa (festivos incluidos).
_MARGEN_NATURAL = 2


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


def ultima_sesion(s: Session, hoy: date) -> date | None:
    """Fecha de la última sesión diaria hasta hoy. La exploración del viernes también guarda
    decisión, pero no es una revisión diaria y no mueve el plazo de siete días."""
    s.flush()
    return s.execute(text(
        "select max(d.fecha_ny) from agente.decisiones d where d.fecha_ny <= :h "
        "and not exists (select 1 from agente.ejecuciones x "
        "where x.id = d.ejecucion_id and x.tarea = 'exploracion')"),
        {"h": hoy}).scalar()


def _estado_cartera_previo(s: Session, hoy: date) -> set[tuple[str, str | None]]:
    """Alertas de cartera de la última revisión diaria anterior: el estado en que ya estaba.

    Solo cuenta la última sesión que dejó decisión: si falló sin decisión, sus alertas
    no quedan vistas y vuelven a contar como novedad al día siguiente."""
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


def _reintento_pendiente(s: Session, hoy: date) -> tuple[date, dict[str, Any]] | None:
    """Razones de la última sesión con motivos que no dejó decisión, tras la última con
    decisión. Esa sesión se repite al día siguiente dentro de la revisión diaria
    normal: nunca hay más de un reintento por día."""
    s.flush()
    fila = s.execute(text(
        "select e.fecha_ny as fecha, ev.datos as datos from agente.ejecuciones e "
        "join agente.eventos ev on ev.ejecucion_id = e.id and ev.tipo = 'ciclo_pendiente' "
        "where e.tarea = 'despertar' and e.fecha_ny < :h "
        "and cast(ev.datos->>'despertar' as boolean) "
        "and not exists (select 1 from agente.decisiones d where d.ejecucion_id = e.id) "
        "and e.fecha_ny > coalesce((select max(d.fecha_ny) from agente.decisiones d "
        "join agente.ejecuciones x on x.id = d.ejecucion_id "
        "where x.tarea = 'despertar' and d.fecha_ny < :h), cast('1900-01-01' as date)) "
        "order by e.fecha_ny desc, e.id desc limit 1"),
        {"h": hoy}).first()
    if fila is None or not isinstance(fila.datos, dict):
        return None
    return fila.fecha, fila.datos


# Ventana de presentaciones que pueden avisarse: una indexada tarde llega en días, no en meses.
_VENTANA_SEC_DIAS = 30


def _sec_existe(s: Session) -> bool:
    """Sin la migración 017 no hay registro: la deduplicación vuelve a ser por fecha."""
    return s.execute(text(
        "select to_regclass('agente.presentaciones_sec')")).scalar_one() is not None


def presentaciones_nuevas(s: Session, hoy: date, tickers: list[str],
                          recientes: Callable[[str], list[dict[str, Any]]] | None = None,
                          cfg: AgenteSettings = ajustes) -> list[dict[str, Any]]:
    """Presentaciones SEC nuevas de las seguidas, deduplicadas por accesión en la base.

    Una con fecha anterior a la última sesión también cuenta si EDGAR la indexó tarde y
    aún no se avisó. Avisada un día, no se repite ese día; si la sesión falló y no hubo
    decisión que la maneje, vuelve al día siguiente, y solo una vez por día."""
    from app.agente import sec

    if not sec.configurada():
        return []
    if recientes is None:
        recientes = sec.recientes
    ultima = ultima_sesion(s, hoy)
    con_registro = _sec_existe(s)
    registradas: dict[str, tuple[date, bool]] = {}
    if con_registro:
        # Lo avisado antes de la última decisión diaria ya quedó manejado por esa sesión.
        if ultima is not None:
            s.execute(text(
                "update agente.presentaciones_sec set manejada = true "
                "where not manejada and ultimo_dia <= :u"), {"u": ultima})
            s.flush()
        registradas = {f.accesion: (f.ultimo_dia, bool(f.manejada)) for f in s.execute(text(
            "select accesion, ultimo_dia, manejada from agente.presentaciones_sec")).all()}
    desde = ultima if ultima is not None else hoy - timedelta(days=cfg.sesion_minima_dias)
    limite = hoy - timedelta(days=_VENTANA_SEC_DIAS)
    out: list[dict[str, Any]] = []
    vistas: set[str] = set()
    for ticker in sorted(set(tickers)):
        try:
            filas = recientes(ticker)
        except Exception:  # noqa: BLE001 - sin EDGAR la revisión sigue con el resto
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
            if con_registro:
                if not limite < fecha <= hoy:
                    continue
                if accesion:
                    if accesion in vistas:
                        continue
                    registro = registradas.get(accesion)
                    if registro is not None and (registro[1] or registro[0] >= hoy):
                        continue
                elif ultima is not None and fecha <= ultima:
                    continue
            elif not desde < fecha <= hoy:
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
    return out


def razones(s: Session, hoy: date, ejecucion_id: int, hay_alertas: bool,
            alertas: list[Any] | None = None, movimientos: list[Any] | None = None,
            posiciones: set[str] | None = None, sec_nuevos: list[dict[str, Any]] | None = None,
            cfg: AgenteSettings = ajustes) -> dict[str, Any]:
    """Motivos para llamar hoy al modelo; los despertares propios vencidos se listan aquí
    y se cierran en `cerrar`, solo tras guardar la decisión."""
    programados = vencer(s, hoy, ejecucion_id)
    grupos = vigia.novedades(alertas or [], movimientos or [], posiciones or set(),
                             previas=_estado_cartera_previo(s, hoy))
    ultima = ultima_sesion(s, hoy)
    dias = (hoy - ultima).days if ultima is not None else None
    motivos: list[str] = []
    if grupos["nivel_cruzado"]:
        motivos.append("nivel_cruzado")
    if grupos["movimiento_fuerte"] or grupos["movimientos_extendidos"]:
        motivos.append("movimiento_fuerte")
    if grupos["resultados"]:
        motivos.append("resultados")
    if sec_nuevos:
        motivos.append("presentacion_sec")
    if grupos["cartera"]:
        motivos.append("cartera")
    if programados:
        motivos.append("despertar_programado")
    if ultima is None or dias >= cfg.sesion_minima_dias:
        motivos.append("periodo")
    detalles = {"nivel_cruzado": grupos["nivel_cruzado"],
                "movimiento_fuerte": grupos["movimiento_fuerte"],
                "resultados": grupos["resultados"],
                "movimientos_extendidos": grupos["movimientos_extendidos"],
                "cartera": grupos["cartera"],
                "presentaciones_sec": sec_nuevos or []}
    # La sesión de ayer con motivos que falló sin decisión se repite hoy, una sola vez.
    reintento = _reintento_pendiente(s, hoy)
    if reintento is not None:
        _, previos_datos = reintento
        for m in previos_datos.get("motivos") or []:
            if isinstance(m, str) and m not in motivos:
                motivos.append(m)
        for clave, lista in detalles.items():
            vistas = {json.dumps(x, sort_keys=True, default=str) for x in lista}
            for x in previos_datos.get(clave) or []:
                huella = json.dumps(x, sort_keys=True, default=str)
                if huella not in vistas:
                    lista.append(x)
                    vistas.add(huella)
    despertar = bool(motivos)
    return {"daily_review": True,
            "alerts": bool(hay_alertas or alertas or movimientos),
            "scheduled": programados, "despertar": despertar, "motivos": motivos,
            "sin_novedad": not despertar,
            "ultima_sesion": ultima.isoformat() if ultima is not None else None,
            "dias_desde_ultima_sesion": dias,
            "reintento_de": reintento[0].isoformat() if reintento is not None else None,
            "nivel_cruzado": detalles["nivel_cruzado"],
            "movimiento_fuerte": detalles["movimiento_fuerte"],
            "resultados": detalles["resultados"],
            "movimientos_extendidos": detalles["movimientos_extendidos"],
            "cartera": detalles["cartera"],
            "presentaciones_sec": detalles["presentaciones_sec"]}


def razones_de(s: Session, ejecucion_id: int | None) -> dict[str, Any] | None:
    """Las razones guardadas en el evento `ciclo_pendiente` de esa ejecución, para el prompt."""
    if ejecucion_id is None:
        return None
    s.flush()
    datos = s.execute(text(
        "select datos from agente.eventos where ejecucion_id = :e and tipo = 'ciclo_pendiente' "
        "order by id desc limit 1"), {"e": ejecucion_id}).scalar()
    return datos or None
