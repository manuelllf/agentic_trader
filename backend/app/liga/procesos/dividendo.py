"""Corrección del dividendo tardío: tras la descarga se rehace solo la última jornada cerrada si
los dividendos de hoy explican la diferencia con los anotados al cerrar. El viernes no cambia."""

from __future__ import annotations

import logging
from datetime import date
from decimal import Decimal, InvalidOperation

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.liga.models import Jornada
from app.liga.procesos import datos, omega
from app.liga.procesos import premio as premio_proceso
from app.liga.procesos.comun import (
    ErrorProceso,
    Fabrica,
    auditar,
    auditar_fallo,
    avisar_admin,
    candado,
    fabrica_sistema,
    jornada,
    jornada_bloqueada,
    para_json,
    sesion,
)
from app.liga.procesos.diario import SPY, calcular, olvidar_vivo

logger = logging.getLogger(__name__)

ACCION = "proceso.dividendo"
ACCION_AVISO = "proceso.dividendo.aviso"
_BLOQUEADOS = {"no_reproduce", "dividendos_cambiados", "premio_ya_calculado",
               "error_calculo", "sin_registro"}


def _ultima_cerrada(db: Session) -> Jornada | None:
    return db.scalars(select(Jornada).where(Jornada.estado == "cerrada")
                      .order_by(Jornada.dia_fin.desc(), Jornada.id.desc())).first()


def _objetivo(db: Session, jornada_id: int | None) -> tuple[Jornada | None, str | None]:
    """La última cerrada, o el motivo por el que no hay corrección que mirar."""
    if jornada_id is not None:
        j = jornada(db, jornada_id)
        ultima = _ultima_cerrada(db)
        if ultima is None or ultima.id != j.id:
            return None, "no_es_la_ultima"
        return j, None
    ultima = _ultima_cerrada(db)
    return (ultima, None) if ultima is not None else (None, "sin_cierre")


def _dividendos_registro(db: Session, j: Jornada) -> dict[tuple[str, date], Decimal] | None:
    detalle = db.execute(text(
        "select detalle from liga.auditoria where accion = 'proceso.cerrar' and objeto = :o "
        "order by id desc limit 1"), {"o": f"jornada:{j.id}"}).scalar()
    if not isinstance(detalle, dict) or not isinstance(detalle.get("dividendos"), list):
        return None
    salida: dict[tuple[str, date], Decimal] = {}
    try:
        for d in detalle["dividendos"]:
            salida[(str(d["ticker"]), date.fromisoformat(str(d["dia"])))] = \
                Decimal(str(d["dividendo"]))
    except (KeyError, TypeError, ValueError, InvalidOperation):
        return None
    return salida


def _evaluar(db: Session, j: Jornada) -> dict:
    """Compara lo guardado con la cuenta de hoy. Con los dividendos registrados por el cierre
    la cuenta tiene que volver a dar la oficial; si da, la corrección es la de hoy."""
    registrados = _dividendos_registro(db, j)
    if registrados is None:
        return {"estado": "sin_registro", "errores": [], "figuras": [],
                "correcciones": [], "dividendos": []}
    guardados = {r.inscripcion_id: Decimal(str(r.rentabilidad)) for r in db.execute(text(
        "select r.inscripcion_id, r.rentabilidad from liga.resultados r join "
        "liga.inscripciones i on i.id = r.inscripcion_id where i.jornada_id = :j"),
        {"j": j.id}).all()}
    calculo = calcular(db, j, j.dia_fin)
    errores = [f"{f['nombre']}: {f['error']}" for f in calculo["filas"] if f.get("error")]
    posiciones = datos.posiciones(db, [f["inscripcion_id"] for f in calculo["filas"]])
    tickers_omega = {o.ticker for o in omega.operaciones(db, j)}
    relevantes = {t for ps in posiciones.values() for t, _ in ps} | tickers_omega | {SPY}
    actuales = {(t, d): Decimal(str(v)) for t, d, v in db.execute(text(
        "select ticker, dia, dividendo from precio_cierre where dia > :b and dia <= :f "
        "and dividendo > 0 and ticker = any(:ts)"),
        {"b": j.dia_base, "f": j.dia_fin, "ts": sorted(relevantes)}).all()}
    forzar = {k: float(registrados.get(k, Decimal(0))) for k in actuales}
    figuras = [{"inscripcion_id": None, "nombre": "S&P 500", "guardado": j.sp_rentabilidad,
                "calculado": calculo["sp_rentabilidad"]}]
    figuras += [{"inscripcion_id": f["inscripcion_id"], "nombre": f["nombre"],
                 "guardado": guardados.get(f["inscripcion_id"]),
                 "calculado": f["rentabilidad"]} for f in calculo["filas"]]
    discrepantes = [f for f in figuras if f["calculado"] != f["guardado"]]
    if errores:
        estado = "error_calculo"
    elif not discrepantes:
        estado = "sin_cambios"
    elif any(actuales.get(k, Decimal(0)) != v for k, v in registrados.items()):
        estado = "dividendos_cambiados"
    elif actuales == registrados:
        estado = "revision_de_precio"
    else:
        con_registrados = calcular(db, j, j.dia_fin, forzar_dividendos=forzar)
        valores = {None: con_registrados["sp_rentabilidad"],
                   **{f["inscripcion_id"]: f["rentabilidad"]
                      for f in con_registrados["filas"]}}
        estado = ("corregible" if all(valores.get(f["inscripcion_id"]) == f["guardado"]
                                      for f in figuras) else "no_reproduce")
    return {"estado": estado, "errores": errores, "figuras": figuras,
            "correcciones": discrepantes if estado == "corregible" else [],
            "dividendos": sorted({t for t, _ in actuales})}


def _resumen(j: Jornada, ev: dict) -> dict:
    sp = next((f for f in ev["correcciones"] if f["inscripcion_id"] is None), None)
    return {"jornada_id": j.id, "estado": ev["estado"], "dividendos": ev["dividendos"],
            "sp": ({"antes": sp["guardado"], "despues": sp["calculado"]} if sp else None),
            "correcciones": [
                {"inscripcion_id": f["inscripcion_id"], "nombre": f["nombre"],
                 "antes": f["guardado"], "despues": f["calculado"]}
                for f in ev["correcciones"] if f["inscripcion_id"] is not None]}


_TEXTOS = {
    "sin_cierre": "Aún no hay ninguna jornada cerrada.",
    "sin_registro": "Se cerró antes de registrar los dividendos: no se corrige.",
    "no_es_la_ultima": "Esa jornada no es la última cerrada: las rondas antiguas no se corrigen.",
    "dividendos_cambiados": "Un dividendo contado al cerrar cambió de importe o ya no está.",
    "no_reproduce": "Con lo registrado la cuenta no reproduce la oficial: no se toca nada.",
    "premio_ya_calculado": "El premio ya se calculó con la cifra actual: no se corrige a mano.",
}


def _motivos(j: Jornada | None, ev: dict | None, sin_objetivo: str | None) -> list[str]:
    if sin_objetivo:
        return [_TEXTOS[sin_objetivo]]
    if ev is None:
        return []
    if ev["estado"] == "error_calculo":
        return ev["errores"] or ["No se puede calcular la jornada."]
    return [_TEXTOS[ev["estado"]]] if ev["estado"] in _TEXTOS else []


def _preparar(db: Session, j: Jornada) -> tuple[dict, dict]:
    """Evalúa y, si el premio ya existe, lo deja en bloqueado en vez de corregible."""
    ev = _evaluar(db, j)
    resumen = _resumen(j, ev)
    nuevas = {int(c["inscripcion_id"]): Decimal(str(c["despues"]))
              for c in resumen["correcciones"]}
    if ev["estado"] == "corregible" and premio_proceso.cambia_con(db, j.temporada_id, nuevas):
        ev["estado"] = "premio_ya_calculado"
        ev["correcciones"] = []
        resumen = _resumen(j, ev)
    return ev, resumen


def vista_previa(fabrica: Fabrica = fabrica_sistema, jornada_id: int | None = None) -> dict:
    with sesion(fabrica) as db:
        j, sin_objetivo = _objetivo(db, jornada_id)
        if j is None:
            return para_json({"jornada_id": jornada_id, "listo": False, "estado": sin_objetivo,
                              "motivos": _motivos(None, None, sin_objetivo), "sp": None,
                              "correcciones": [], "dividendos": []})
        ev, resumen = _preparar(db, j)
        return para_json({**resumen, "listo": ev["estado"] not in _BLOQUEADOS,
                          "motivos": _motivos(j, ev, None)})


def _avisar_una_vez(fabrica: Fabrica, jornada_id: int, titulo: str, cuerpo: str,
                     motivo: str, actor: str | None) -> bool:
    """Aviso al admin como mucho una vez por ronda; la marca queda en auditoría."""
    try:
        with sesion(fabrica) as db:
            if db.execute(text("select exists(select 1 from liga.auditoria "
                                "where accion = :a and objeto = :o)"),
                          {"a": ACCION_AVISO, "o": f"jornada:{jornada_id}"}).scalar():
                return False
            avisar_admin(db, titulo, cuerpo)
            auditar(db, ACCION_AVISO, f"jornada:{jornada_id}", {"motivo": motivo}, actor)
            db.commit()
            return True
    except Exception:
        logger.exception("No se pudo avisar del dividendo de la jornada %s", jornada_id)
        return False


def _aplicar(db: Session, resumen: dict) -> None:
    """Escribe las cifras corregidas en la transacción que ya audita el llamador."""
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("select set_config('app.corregir_resultados', '1', true)"))
    if resumen["sp"]:
        db.execute(text("update liga.jornadas set sp_rentabilidad = :r where id = :j"),
                   {"r": Decimal(str(resumen["sp"]["despues"])), "j": resumen["jornada_id"]})
    for c in resumen["correcciones"]:
        db.execute(text("update liga.resultados set rentabilidad = :r "
                        "where inscripcion_id = :i"),
                   {"r": Decimal(str(c["despues"])), "i": c["inscripcion_id"]})


def _topes(db: Session) -> None:  # topes cortos: nunca puede hacer esperar al cierre
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("select set_config('statement_timeout', '5000', true), "
                        "set_config('lock_timeout', '1000', true)"))


def ejecutar(fabrica: Fabrica = fabrica_sistema, actor: str | None = None,
             jornada_id: int | None = None) -> dict:
    """Aplica la corrección en una sola transacción, con una fila de auditoría. Repetir no
    cambia nada: la segunda vez la cuenta ya coincide con lo guardado. El candado del cierre
    solo se intenta, sin esperar, en el momento de escribir."""
    destino_id = jornada_id
    try:
        with candado("dividendo", fabrica):
            with sesion(fabrica) as db:
                _topes(db)
                destino, sin_objetivo = _objetivo(db, jornada_id)
                if destino is None:
                    return para_json({"jornada_id": jornada_id, "corregida": False,
                                      "motivo": sin_objetivo, "sp": None, "correcciones": []})
                destino_id = destino.id
                ev, resumen = _preparar(db, destino)
            if ev["estado"] == "corregible":
                with candado("cerrar", fabrica):
                    with sesion(fabrica) as db:
                        _topes(db)
                        ultima = _ultima_cerrada(db)
                        if ultima is None or ultima.id != destino_id:
                            return para_json({"jornada_id": destino_id, "motivo": "no_es_la_ultima",
                                              "corregida": False, "sp": None, "correcciones": []})
                        j = jornada_bloqueada(db, destino_id)
                        ev, resumen = _preparar(db, j)
                        if ev["estado"] == "corregible":
                            _aplicar(db, resumen)
                            auditar(db, ACCION, f"jornada:{destino_id}",
                                    {"sp": resumen["sp"],
                                     "correcciones": resumen["correcciones"]}, actor)
                            db.commit()
                            olvidar_vivo()
                            return para_json({**resumen, "corregida": True, "motivo": "corregida"})
            if ev["estado"] in _BLOQUEADOS:  # ya fuera del candado del cierre (si lo hubo)
                if ev["estado"] != "sin_registro":
                    _avisar_una_vez(fabrica, destino_id, "Vennett: dividendo sin corregir",
                                     f"Jornada {destino_id}: {ev['estado']}. "
                                     + " ".join(_motivos(None, ev, None))[:110],
                                     ev["estado"], actor)
                return para_json({**resumen, "corregida": False, "motivo": ev["estado"]})
            if ev["estado"] == "revision_de_precio":
                logger.warning("Dividendo: la jornada %s difiere por una revisión de precio "
                               "o split, sin cambio de dividendos; no se toca", destino_id)
                return para_json({**resumen, "corregida": False, "motivo": ev["estado"]})
            return para_json({**resumen, "corregida": False, "motivo": "sin_cambios"})
    except Exception as e:
        if not isinstance(e, ErrorProceso) and destino_id is not None:
            _avisar_una_vez(fabrica, destino_id,
                             "Vennett: no se pudo corregir el dividendo",
                             f"Jornada {destino_id}: {str(e)[:100]}",
                             "error_escritura", actor)
        auditar_fallo(fabrica, "dividendo",
                      f"jornada:{destino_id}" if destino_id else None, e, actor)
        raise


def tras_descarga(fabrica: Fabrica = fabrica_sistema, actor: str | None = None) -> dict | None:
    """El paso tras cada descarga diaria: nunca tira la descarga que lo llama."""
    try:
        return ejecutar(fabrica, actor=actor)
    except ErrorProceso:  # candado ocupado o cierre en curso: queda para la siguiente descarga
        logger.info("Corrección ocupada o cierre en curso: queda para la siguiente descarga")
        return None
    except Exception:
        logger.exception("No se pudo corregir el dividendo del último día")
        return None
