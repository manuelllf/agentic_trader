"""Resumen compacto para los widgets y la tarea en segundo plano (`/liga/yo/widget`): hasta tres de
sus estrategias en la jornada que está en juego, con la misma clasificación en vivo que ve la web,
y la ventana de cambios. Solo lo ve su dueño (`db_usuario`)."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.liga import cambios
from app.liga.auth import Identidad
from app.liga.db import db_usuario
from app.liga.procesos import diario
from app.liga.rutas_publicas import EscudoOut, _temporada
from app.liga.rutas_publicas import clasificacion as _clasificacion

router = APIRouter(tags=["liga-app"])

MAX_ESTRATEGIAS = 3


class WidgetEstrategia(BaseModel):
    id: str
    nombre: str
    escudo: EscudoOut
    vs_sp: Decimal | None
    puesto: int | None
    total: Decimal | None


class WidgetVentana(BaseModel):
    abierta: bool
    cierra_en: datetime | None


class WidgetOut(BaseModel):
    version: Literal[1] = 1
    dato_del: date | None
    ventana: WidgetVentana
    sp_semana: Decimal | None
    estrategias: list[WidgetEstrategia]


@router.get("/yo/widget", response_model=WidgetOut)
def widget(db: Session = Depends(db_usuario)) -> WidgetOut:
    en_juego = db.execute(text(
        "select id, numero, dia_base, temporada_id from liga.jornadas "
        "where estado = 'formada' order by dia_base desc limit 1")).one_or_none()
    if en_juego is None:
        return WidgetOut(dato_del=None, ventana=WidgetVentana(abierta=False, cierra_en=None),
                         sp_semana=None, estrategias=[])
    mias = db.execute(text("""
        select e.id::text as eid, e.nombre, e.forma, e.dibujo, e.color1, e.color2
        from liga.inscripciones i
        join liga.estrategias e on e.id = i.estrategia_id
        where i.jornada_id = :j and e.tipo = 'usuario' and e.dueno_id = (select auth.uid())
        order by e.creada limit :tope
    """), {"j": en_juego.id, "tope": MAX_ESTRATEGIAS}).all()

    vivo = diario.vivo(en_juego.id)
    sp = Decimal(str(vivo["sp"])) if vivo and vivo.get("sp") is not None else None
    puestos: dict = {}
    if sp is not None:
        # La misma copia cacheada que sirve la tabla pública: el widget no recalcula la viva.
        t = _temporada(db, en_juego.temporada_id)
        tabla = _clasificacion(temporada=t.id, desde=0, cuantos=10000, alias=None,
                               db=db, ident=Identidad(uid="", aal="aal2", claims={}))
        puestos = {f.equipo.id: f for f in tabla.filas if f.equipo.id}

    estrategias = []
    for e in mias:
        fila = puestos.get(e.eid)
        acumulado = fila.acumulado if fila else None
        estrategias.append(WidgetEstrategia(
            id=e.eid, nombre=e.nombre,
            escudo=EscudoOut(forma=e.forma, dibujo=e.dibujo, color1=e.color1, color2=e.color2,
                             iniciales=None),
            vs_sp=acumulado.diferencia_pp if acumulado else None,
            puesto=fila.posicion if fila else None,
            total=acumulado.rentabilidad if acumulado else None))

    cierres = []
    for e in mias:
        ventana = cambios.ventana_de(db, e.eid)
        if ventana is not None and ventana.fase == cambios.FASE_CAMBIOS:
            cierres.append(ventana.cierra)
    return WidgetOut(
        dato_del=vivo["dia"] if vivo else None,
        ventana=WidgetVentana(abierta=bool(cierres), cierra_en=min(cierres) if cierres else None),
        sp_semana=sp,
        estrategias=estrategias)
