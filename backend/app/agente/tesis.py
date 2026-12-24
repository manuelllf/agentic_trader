"""Tesis medibles del agente: nacen de `previsiones` y las puntúa el código, sin IA.

La referencia es el último cierre guardado al crearla (nunca un número del modelo) y los
cierres guardados no van ajustados por dividendos (ver `datos.py`), así que el retorno es
solo de precio, igual que la comparación con SPY de `memoria.py`."""

from __future__ import annotations

import logging
import re
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.agente import libro
from app.agente.models import Decision, Evento, Tesis
from app.ledger.money import D

logger = logging.getLogger(__name__)

_TICKER = re.compile(r"^[A-Z0-9.\-]{1,12}$")
_CONFIANZA = {"low": "baja", "baja": "baja", "medium": "media", "media": "media",
              "high": "alta", "alta": "alta"}
DIAS_MAXIMOS = 365
RECIENTES_MAX = 10
_CERO = Decimal("0")
_UNO = Decimal("1")


def existe(s: Session) -> bool:
    """Sin la migración 013 aplicada el ciclo sigue: las tesis se omiten y queda evento."""
    return s.execute(text("select to_regclass('agente.tesis')")).scalar_one() is not None


def _numero(v: Any) -> Decimal | None:  # noqa: ANN401
    if isinstance(v, bool) or v is None:
        return None
    try:
        d = D(str(v).strip().replace(",", ".")) if isinstance(v, str) else D(str(v))
    except (InvalidOperation, ValueError, ArithmeticError):
        return None
    return d if d.is_finite() and d > _CERO else None


def _fecha_limite(v: Any, hoy: date) -> date | None:  # noqa: ANN401
    if isinstance(v, datetime):
        f = v.date()
    elif isinstance(v, date):
        f = v
    elif isinstance(v, str) and len(v.strip()) >= 10:
        try:
            f = date.fromisoformat(v.strip()[:10])
        except ValueError:
            return None
    else:
        return None
    return f if hoy < f <= hoy + timedelta(days=DIAS_MAXIMOS) else None


def _referencia(s: Session, ticker: str, hoy: date) -> tuple[Decimal, date] | None:
    fila = s.execute(text(
        "select fecha, cierre from agente.precios "
        "where ticker = :t and fecha <= :h order by fecha desc limit 1"),
        {"t": ticker, "h": hoy}).first()
    if fila is None:
        return None
    precio = D(str(fila.cierre))
    if precio <= _CERO:
        return None
    # En las unidades de hoy: el modelo pone objetivo e invalidación con los precios de hoy.
    precio = precio / libro.factor_splits(s, ticker, fila.fecha, hoy)
    return precio, fila.fecha


def _evento(s: Session, tipo: str, ticker: str | None, datos: dict[str, Any],
            ejecucion_id: int | None) -> None:
    s.add(Evento(origen="ciclo", tipo=tipo, ticker=ticker, datos=datos,
                 ejecucion_id=ejecucion_id))


def _invalida(s: Session, decision_id: int, ticker: str, texto: str, motivo: str,
              ejecucion_id: int | None) -> None:
    _evento(s, "tesis_invalida", ticker or None,
            {"decision_id": decision_id, "motivo": motivo, "texto": texto}, ejecucion_id)


def crear_desde_previsiones(s: Session, decision_id: int, previsiones: Any, hoy: date,
                            ejecucion_id: int | None = None) -> list[Tesis]:
    """Guarda las tesis medibles de una decisión; la que no vale deja evento y no tumba nada."""
    if not isinstance(previsiones, list) or not previsiones:
        return []
    if not existe(s):
        logger.warning("La tabla agente.tesis no existe: tesis de la decisión %s omitidas",
                       decision_id)
        _evento(s, "tesis_sin_tabla", None, {"decision_id": decision_id}, ejecucion_id)
        s.flush()
        return []
    s.flush()
    # Una tesis abierta identica en ticker, objetivo, invalidacion y fecha limite no se repite.
    previas = {(f.ticker, D(str(f.objetivo)), D(str(f.invalidacion)), f.fecha_limite)
               for f in s.execute(select(Tesis).where(Tesis.estado == "abierta")).scalars()}
    creadas: list[Tesis] = []
    for item in previsiones:
        if not isinstance(item, dict):
            continue
        ticker = str(item.get("ticker") or "").upper().replace(" ", "")
        texto = str(item.get("texto") or "")[:2000]

        if not _TICKER.match(ticker):
            _invalida(s, decision_id, ticker, texto, "ticker no válido", ejecucion_id)
            continue
        objetivo = _numero(item.get("objetivo"))
        invalidacion = _numero(item.get("invalidacion"))
        if objetivo is None or invalidacion is None:
            _invalida(s, decision_id, ticker, texto,
                      "falta objetivo o invalidación, o no son números positivos",
                      ejecucion_id)
            continue
        limite = _fecha_limite(item.get("fecha_limite"), hoy)
        if limite is None:
            _invalida(s, decision_id, ticker, texto, "fecha_limite fuera de plazo",
                      ejecucion_id)
            continue
        clave = (ticker, objetivo, invalidacion, limite)
        if clave in previas:
            _invalida(s, decision_id, ticker, texto,
                      "tesis abierta duplicada: mismo ticker, objetivo, invalidacion "
                      "y fecha_limite", ejecucion_id)
            continue
        ref = _referencia(s, ticker, hoy)
        if ref is None:
            _invalida(s, decision_id, ticker, texto,
                      "sin cierre guardado para fijar la referencia", ejecucion_id)
            continue
        precio_ref, fecha_ref = ref
        if not ((objetivo > precio_ref > invalidacion)
                or (objetivo < precio_ref < invalidacion)):
            _invalida(s, decision_id, ticker, texto,
                      "objetivo e invalidación al mismo lado de la referencia", ejecucion_id)
            continue
        confianza = _CONFIANZA.get(str(item.get("confianza") or "").strip().lower(), "media")
        fila = Tesis(decision_id=decision_id, ticker=ticker, texto=texto,
                     precio_referencia=precio_ref, fecha_referencia=fecha_ref,
                     objetivo=objetivo, invalidacion=invalidacion, fecha_limite=limite,
                     confianza=confianza, estado="abierta")
        s.add(fila)
        previas.add(clave)
        creadas.append(fila)
    s.flush()
    return creadas


def _cierre_en(s: Session, ticker: str, dia: date) -> tuple[date, Decimal] | None:
    fila = s.execute(text(
        "select fecha, cierre from agente.precios where ticker = :t and fecha <= :d "
        "order by fecha desc limit 1"), {"t": ticker, "d": dia}).first()
    return None if fila is None else (fila.fecha, D(str(fila.cierre)))


def puntuar(s: Session, hoy: date, ejecucion_id: int | None = None) -> int:
    """Resuelve las tesis abiertas con los cierres posteriores a su creación, hasta el límite.

    Cruzar la invalidación es `fallida` y llegar al objetivo `acertada` (los precios se
    ajustan con los splits posteriores a la creación); vencida sin tocar ninguno es
    `caducada` al último cierre. Sin cierres posteriores sigue abierta."""
    if not existe(s):
        return 0
    abiertas = s.execute(
        select(Tesis, Decision.fecha_ny).join(Decision, Tesis.decision_id == Decision.id)
        .where(Tesis.estado == "abierta").order_by(Tesis.id)).all()
    resueltas = 0
    for t, crea in abiertas:
        cierres = [(f, D(str(c))) for f, c in s.execute(text(
            "select fecha, cierre from agente.precios where ticker = :t "
            "and fecha > :c and fecha <= :l order by fecha"),
            {"t": t.ticker, "c": crea, "l": t.fecha_limite}).all()]
        if not cierres:
            continue
        splits = [(f, D(str(r))) for f, r in s.execute(text(
            "select fecha, ratio from agente.splits where ticker = :t and fecha > :c "
            "order by fecha"), {"t": t.ticker, "c": crea}).all()]
        factor = _UNO
        i = 0
        estado: str | None = None
        precio_res: Decimal | None = None
        fecha_res: date | None = None
        for fecha_c, cierre in cierres:
            while i < len(splits) and splits[i][0] <= fecha_c:
                factor *= splits[i][1]
                i += 1
            ajustado = cierre * factor
            if t.objetivo > t.precio_referencia:
                if ajustado <= t.invalidacion:
                    estado = "fallida"
                elif ajustado >= t.objetivo:
                    estado = "acertada"
            else:
                if ajustado >= t.invalidacion:
                    estado = "fallida"
                elif ajustado <= t.objetivo:
                    estado = "acertada"
            if estado is not None:
                precio_res, fecha_res = ajustado, fecha_c
                break
        if estado is None:
            if hoy <= t.fecha_limite:
                continue
            fecha_res, cierre = cierres[-1]
            factor = _UNO
            for fecha_s, ratio in splits:
                if fecha_s <= fecha_res:
                    factor *= ratio
            precio_res, estado = cierre * factor, "caducada"
        assert precio_res is not None and fecha_res is not None
        spy_ref = _cierre_en(s, "SPY", t.fecha_referencia)
        spy_res = _cierre_en(s, "SPY", fecha_res)
        t.estado = estado
        t.fecha_resolucion = fecha_res
        t.precio_resolucion = precio_res
        t.retorno_ticker = precio_res / t.precio_referencia - _UNO
        # El SPY intermedio también puede partirse: el retorno va en las unidades del inicio.
        if spy_ref is not None and spy_res is not None and spy_ref[1] > _CERO:
            factor_spy = libro.factor_splits(s, "SPY", spy_ref[0], spy_res[0])
            t.retorno_spy = spy_res[1] * factor_spy / spy_ref[1] - _UNO
        else:
            t.retorno_spy = None
        s.add(Evento(origen="sistema", tipo="tesis_resuelta", ticker=t.ticker,
                     datos={"tesis_id": t.id, "estado": estado,
                            "precio_resolucion": str(precio_res),
                            "retorno_ticker": str(t.retorno_ticker),
                            "retorno_spy": (None if t.retorno_spy is None
                                            else str(t.retorno_spy))},
                     ejecucion_id=ejecucion_id))
        s.flush()
        resueltas += 1
    return resueltas


def tickers_abiertos(s: Session) -> list[str]:
    if not existe(s):
        return []
    s.flush()
    return list(s.execute(text(
        "select distinct ticker from agente.tesis where estado = 'abierta' "
        "order by ticker")).scalars())


def resumen(s: Session) -> dict:
    """Registro (conteo por estado) y las resoluciones recientes, acotadas para el contexto."""
    registro = {"abiertas": 0, "acertadas": 0, "fallidas": 0, "caducadas": 0, "acierto": None}
    if not existe(s):
        return {"registro": registro, "abiertas_detalle": [], "resueltas_recientes": []}
    s.flush()
    claves = {"abierta": "abiertas", "acertada": "acertadas",
              "fallida": "fallidas", "caducada": "caducadas"}
    for estado, n in s.execute(text(
            "select estado, count(*) from agente.tesis group by estado")).all():
        if estado in claves:
            registro[claves[estado]] = int(n)
    resueltas = registro["acertadas"] + registro["fallidas"]
    if resueltas:
        registro["acierto"] = D(registro["acertadas"]) / D(resueltas)
    recientes = []
    for f in s.execute(text(
            "select ticker, texto, estado, fecha_resolucion, retorno_ticker, retorno_spy "
            "from agente.tesis where estado <> 'abierta' "
            "order by fecha_resolucion desc, id desc limit :n"),
            {"n": RECIENTES_MAX}).all():
        recientes.append({
            "ticker": f.ticker, "texto": str(f.texto or "")[:120], "estado": f.estado,
            "fecha_resolucion": f.fecha_resolucion.isoformat() if f.fecha_resolucion else None,
            "retorno_ticker": f.retorno_ticker, "retorno_spy": f.retorno_spy})
    abiertas_detalle = [{
        "ticker": f.ticker, "objetivo": f.objetivo, "invalidacion": f.invalidacion,
        "fecha_limite": f.fecha_limite.isoformat(), "confianza": f.confianza}
        for f in s.execute(text(
            "select ticker, objetivo, invalidacion, fecha_limite, confianza "
            "from agente.tesis where estado = 'abierta' order by id")).all()]
    return {"registro": registro, "abiertas_detalle": abiertas_detalle,
            "resueltas_recientes": recientes}
