"""Memoria del agente: lecciones aprobadas por el revisor y el resumen de sus últimas decisiones.
El diario (decisiones) y las fichas viven en sus tablas; aquí se decide qué entra en cada ciclo."""

from __future__ import annotations

import json
from datetime import date
from typing import Any

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.agente import libro, prompts, revisor
from app.agente.models import Leccion

MAX_LECCIONES = 20
MAX_PROPUESTAS = 3
RECIENTES = 5
RECORTE = 400
LARGO_LECCION = (20, 600)


def lecciones_aprobadas(s: Session) -> list[dict]:
    s.flush()
    filas = s.execute(select(Leccion).where(Leccion.estado == "aprobada")
                      .order_by(Leccion.id)).scalars()
    return [{"id": f.id, "lesson": f.texto} for f in filas]


def _cierre_en(s: Session, ticker: str, fecha: date) -> tuple[date, float] | None:
    fila = s.execute(text(
        "select fecha, cierre from agente.precios "
        "where ticker = :t and fecha <= :f order by fecha desc limit 1"),
        {"t": ticker, "f": fecha}).first()
    return None if fila is None else (fila.fecha, float(fila.cierre))


def _retorno(s: Session, ticker: str, antes: tuple[date, float] | None,
             despues: tuple[date, float] | None) -> float | None:
    """Retorno entre dos cierres en las unidades del primero: un split intermedio no cuenta."""
    if antes is None or despues is None or antes[1] <= 0:
        return None
    factor = float(libro.factor_splits(s, ticker, antes[0], despues[0]))
    return despues[1] * factor / antes[1] - 1.0


def _ops_con_resultado(s: Session, propuesta: dict | None, fecha_dec: date,
                       hoy: date | None) -> list[dict]:
    ops = (propuesta or {}).get("operaciones") or []
    if not ops:
        return []
    out: list[dict] = []
    spy_ent = _cierre_en(s, "SPY", fecha_dec) if hoy is not None else None
    spy_hoy = _cierre_en(s, "SPY", hoy) if hoy is not None else None
    spy_ret = _retorno(s, "SPY", spy_ent, spy_hoy) if hoy is not None else None
    for op in ops:
        t = str(op.get("ticker") or "").upper()
        item: dict[str, Any] = {"ticker": t, "side": op.get("lado")}
        if hoy is not None and t:
            p_ent = _cierre_en(s, t, fecha_dec)
            p_hoy = _cierre_en(s, t, hoy)
            ret = _retorno(s, t, p_ent, p_hoy)
            if p_ent and p_hoy and ret is not None:
                item["price_then"] = round(p_ent[1], 2)
                item["price_now"] = round(p_hoy[1], 2)
                item["return_since_pct"] = round(ret * 100.0, 2)
                if spy_ret is not None:
                    item["vs_spy_pct"] = round((ret - spy_ret) * 100.0, 2)
        out.append(item)
    return out


def decisiones_recientes(s: Session, n: int = RECIENTES, hoy: date | None = None) -> list[dict]:
    """Las últimas de la filosofía vigente o de las retiradas, con operaciones y resultado real
    posterior para que el agente aprenda de hechos y no solo de su texto."""
    s.flush()
    filas = s.execute(text(
        "select d.id, d.fecha_ny, d.tipo, d.propuesta, d.revisor_veredicto, d.razonamiento "
        "from agente.decisiones d left join agente.playbook_versiones p "
        "on p.id = d.playbook_version_id "
        "where p.id is null or p.estado in ('vigente', 'retirada') "
        "order by d.fecha_ny desc, d.id desc limit :n"), {"n": n}).all()
    out: list[dict] = []
    for f in filas:
        item: dict[str, Any] = {
            "id": f.id, "date": f.fecha_ny.isoformat(), "type": f.tipo,
            "review": f.revisor_veredicto, "reasoning": f.razonamiento[:RECORTE],
        }
        ops = _ops_con_resultado(s, f.propuesta, f.fecha_ny, hoy)
        if ops:
            item["operations"] = ops
        out.append(item)
    return out


def indice_fichas(s: Session, posee: set[str]) -> list[dict]:
    """Índice compacto de fichas existentes; para posiciones abiertas incluye salidas y ruptura
    para evitar lecturas repetitivas con card_read cada día."""
    s.flush()
    filas = s.execute(text(
        "select ticker, version, certeza, contenido, coalesce(actualizado_en, creado)::date as fec "
        "from agente.fichas order by ticker")).all()
    out: list[dict] = []
    for f in filas:
        item: dict[str, Any] = {
            "ticker": f.ticker, "version": f.version, "certainty": f.certeza,
            "updated": f.fec.isoformat() if f.fec else None, "in_portfolio": f.ticker in posee,
        }
        if f.ticker in posee and isinstance(f.contenido, dict):
            c = f.contenido
            sal = c.get("salidas") or c.get("exits")
            rup = c.get("ruptura") or c.get("break")
            if sal:
                item["salidas"] = str(sal)[:260]
            if rup:
                item["ruptura"] = str(rup)[:260]
        out.append(item)
    return out


def _operaciones_cerradas(s: Session) -> list[dict]:
    """Resumen de ventas ejecutadas frente al coste medio de compra de ese ticker."""
    filas = s.execute(text(
        "select o.ticker, o.lado, e.ejecutada_en::date as dia, e.ejecutada_en as momento, "
        "e.acciones, e.precio, e.comision "
        "from agente.ejecutadas e join agente.ordenes o on o.id = e.orden_id "
        "order by e.ejecutada_en, e.id")).all()
    # Los splits entre compra y venta ajustan las acciones tenidas, como en el libro.
    splits_por: dict[str, list[tuple[date, float]]] = {}
    for t_s, f_s, r_s in s.execute(text(
            "select ticker, fecha, ratio from agente.splits order by ticker, fecha")).all():
        splits_por.setdefault(t_s, []).append((f_s, float(r_s)))
    siguiente: dict[str, int] = {}
    coste_acc: dict[str, tuple[float, float]] = {}
    cerradas: list[dict] = []
    for f in filas:
        t = f.ticker
        dia_ny = libro.dia_de(f.momento) or f.dia
        lista_s = splits_por.get(t, [])
        i_s = siguiente.get(t, 0)
        while i_s < len(lista_s) and lista_s[i_s][0] <= dia_ny:
            acc_s, tot_s = coste_acc.get(t, (0.0, 0.0))
            if acc_s > 0:
                coste_acc[t] = (acc_s * lista_s[i_s][1], tot_s)
            i_s += 1
        siguiente[t] = i_s
        acc, px, com = float(f.acciones), float(f.precio), float(f.comision)
        if f.lado == "compra":
            prev_acc, prev_tot = coste_acc.get(t, (0.0, 0.0))
            coste_acc[t] = (prev_acc + acc, prev_tot + acc * px + com)
        else:
            prev_acc, prev_tot = coste_acc.get(t, (0.0, 0.0))
            avg = (prev_tot / prev_acc) if prev_acc > 0 else 0.0
            neto = acc * px - com
            coste_vendido = avg * acc
            ret = ((neto / coste_vendido) - 1.0) * 100.0 if coste_vendido > 0 else None
            cerradas.append({
                "ticker": t, "sold_on": f.dia.isoformat(), "shares": round(acc, 4),
                "avg_buy": round(avg, 2), "sell_price": round(px, 2),
                "net_return_pct": None if ret is None else round(ret, 2),
            })
            rest_acc = max(0.0, prev_acc - acc)
            coste_acc[t] = (rest_acc, avg * rest_acc)
    return cerradas[-10:]


def rendimiento_resumen(s: Session, hoy: date) -> dict:
    """Espejo objetivo de resultados, cobertura del universo y estado de la filosofía."""
    s.flush()
    c = libro.cartera(s, hoy)
    total = float(c.valor_total)
    caja_pct = round(float(c.caja) / total * 100.0, 1) if total > 0 else 100.0
    universo = int(s.execute(text("select count(*) from agente.universo")).scalar_one())
    seg = int(s.execute(text(
        "select count(*) from agente.seguimiento where hasta is null")).scalar_one())
    ult_expl = s.execute(text(
        "select max(creado)::date from agente.llamadas_modelo "
        "where herramientas_pedidas::text ilike '%search_universe%' "
        "or herramientas_pedidas::text ilike '%screen_universe%'")).scalar_one()
    dias_expl = None if ult_expl is None else (hoy - ult_expl).days
    exploraciones_30d = int(s.execute(text(
        "select count(*) from agente.ejecuciones where tarea = 'exploracion' "
        "and estado = 'hecha' and creado >= now() - interval '30 days'")).scalar_one())
    pb = s.execute(text(
        "select version, coalesce(adoptada_en, creado)::date as desde "
        "from agente.playbook_versiones where estado = 'vigente' limit 1")).first()
    en_prueba = s.execute(text(
        "select id, estado from agente.fichas_mejora "
        "where estado in ('propuesta', 'en_sombra') limit 1")).first()
    fichas = s.execute(text(
        "select ticker, creado, coalesce(actualizado_en, creado) as act "
        "from agente.fichas order by coalesce(actualizado_en, creado) desc limit 20")).all()
    fichas_seguimiento = []
    for f in fichas:
        then = _cierre_en(s, f.ticker, f.creado.date())
        fila_now = s.execute(text(
            "select fecha, cierre from agente.precios where ticker = :t "
            "order by fecha desc limit 1"), {"t": f.ticker}).first()
        now = None if fila_now is None else (fila_now.fecha, float(fila_now.cierre))
        ret = _retorno(s, f.ticker, then, now)
        ret = None if ret is None else round(ret * 100.0, 1)
        fichas_seguimiento.append({
            "ticker": f.ticker,
            "dias_desde_actualizacion": (hoy - f.act.date()).days,
            "retorno_desde_escritura_pct": ret,
        })
    return {
        "portfolio_return_from_5000_pct": round((total / 5000.0 - 1.0) * 100.0, 2),
        "closed_trades": _operaciones_cerradas(s),
        "coverage": {
            "universe_companies": universo,
            "watchlist_active": seg,
            "positions": f"{len(c.posiciones)}/5",
            "cash_pct": caja_pct,
            "days_since_universe_search": dias_expl,
            "exploraciones_30d": exploraciones_30d,
        },
        "fichas_seguimiento": fichas_seguimiento,
        "philosophy": {
            "version": None if pb is None else pb.version,
            "days_active": None if (pb is None or pb.desde is None) else (hoy - pb.desde).days,
            "dias_vigente": None if (pb is None or pb.desde is None) else (hoy - pb.desde).days,
            "active_proposal": None if en_prueba is None else {
                "id": en_prueba.id, "status": en_prueba.estado,
            },
        },
    }


def proponer_leccion(s: Session, texto: str, decision_ids: Any) -> int:  # noqa: ANN401
    texto = str(texto).strip()
    if not LARGO_LECCION[0] <= len(texto) <= LARGO_LECCION[1]:
        raise ValueError(f"lesson must be {LARGO_LECCION[0]} to {LARGO_LECCION[1]} characters")
    if (not isinstance(decision_ids, list) or not decision_ids
            or not all(isinstance(i, int) and not isinstance(i, bool) for i in decision_ids)):
        raise ValueError("decision_ids must be a non-empty list of decision ids")
    ids = sorted(set(decision_ids))
    s.flush()
    existen = s.execute(text("select count(*) from agente.decisiones where id = any(:i)"),
                        {"i": ids}).scalar_one()
    if existen != len(ids):
        raise ValueError("some decision_ids do not exist")
    pendientes = s.execute(select(func.count()).select_from(Leccion)
                           .where(Leccion.estado == "propuesta")).scalar_one()
    if pendientes >= MAX_PROPUESTAS:
        raise ValueError(f"already {MAX_PROPUESTAS} lessons waiting for review")
    fila = Leccion(texto=texto, decision_ids=ids)
    s.add(fila)
    s.flush()
    return fila.id


def retirar_leccion(s: Session, leccion_id: Any, motivo: str) -> None:  # noqa: ANN401
    s.flush()
    fila = s.get(Leccion, leccion_id) if isinstance(leccion_id, int) else None
    if fila is None or fila.estado != "aprobada":
        raise ValueError("no approved lesson with that id")
    fila.estado = "retirada"
    fila.revisor_motivo = f"Retirada por el agente: {str(motivo).strip()[:300]}"
    s.flush()


def _decisiones(s: Session, ids: list[int], hoy: date | None = None) -> list[dict]:
    filas = s.execute(text(
        "select id, fecha_ny, tipo, propuesta, razonamiento, revisor_veredicto "
        "from agente.decisiones where id = any(:i) order by id"), {"i": ids}).all()
    return [{"id": f.id, "date": f.fecha_ny.isoformat(), "type": f.tipo,
             "proposal": f.propuesta,
             "outcomes": _ops_con_resultado(s, f.propuesta, f.fecha_ny, hoy or date.today()),
             "reasoning": f.razonamiento, "review": f.revisor_veredicto} for f in filas]


def revisar_lecciones(s: Session, llm: Any) -> int:  # noqa: ANN401
    """El revisor juzga las propuestas pendientes; devuelve cuántas quedan aprobadas."""
    s.flush()
    aprobadas = len(lecciones_aprobadas(s))
    hechas = 0
    for fila in s.execute(select(Leccion).where(Leccion.estado == "propuesta")
                          .order_by(Leccion.id)).scalars().all():
        if aprobadas >= MAX_LECCIONES:
            # Sin hueco no se gasta en el revisor: el agente tiene que retirar una antes.
            fila.estado, fila.revisor_motivo = "retirada", f"Ya hay {MAX_LECCIONES} aprobadas."
            continue
        citadas = json.dumps(_decisiones(s, fila.decision_ids), ensure_ascii=False, default=str)
        usuario = f"## Proposed lesson\n{fila.texto}\n\n## Cited decisions\n{citadas}"
        veredicto, motivo = revisor.juzgar(prompts.SYSTEM_REVISOR_LECCION, usuario, llm)
        fila.estado = "aprobada" if veredicto == "aprobada" else "retirada"
        fila.revisor_motivo = motivo[:500]
        if fila.estado == "aprobada":
            aprobadas += 1
            hechas += 1
    s.flush()
    return hechas
