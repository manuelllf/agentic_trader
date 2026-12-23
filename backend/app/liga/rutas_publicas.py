"""API pública de la liga (`/liga/publico`): portada, clasificación y jornadas. Todo va como anon
en Postgres, así que lo que no es público (borradores, ocultos, carteras) no sale ni por error.
Las carteras de la casa no se publican nunca (D4): aquí solo hay resultados."""

from __future__ import annotations

import threading
import time
from datetime import UTC, date, datetime
from decimal import Decimal
from types import SimpleNamespace
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.i18n import translate
from app.liga import estrategias, gestion, rutas_activos
from app.liga.actividad import ActividadOut, actividad
from app.liga.auth import Identidad, identidad_opcional
from app.liga.comparativa import (
    RentabilidadAcumulada,
    clasificacion_viva,
    movimientos_rentabilidad,
    periodos_cerrados,
    rentabilidad_sp_temporada,
    retornos_acumulados,
    series_acumuladas,
)
from app.liga.db import db_anon
from app.liga.procesos import diario, premio, temporadas
from app.liga.procesos import pantallas as procesos_pantallas
from app.liga.procesos.comun import TZ_BOLSA


def ordenar_por_rentabilidad(filas: list, acumulados: dict[str, dict]) -> list:
    """Mayor rentabilidad acumulada primero y sin acumulado al final; los empates siguen el
    orden de entrada (diferencia, alta)."""
    return sorted(filas, key=lambda f: (
        f.eid not in acumulados,
        -acumulados[f.eid]["rentabilidad"] if f.eid in acumulados else Decimal(0)))


def exigir_visible() -> None:
    """Interruptor de emergencia (plan §14, `liga.visible`): apagado, lo público responde 503 con
    un mensaje tranquilo. El admin no pasa por aquí (entra por `/liga/entrar`, sin esta puerta)."""
    if not gestion.liga_visible():
        raise HTTPException(503, "La liga está en mantenimiento. Vuelve en un rato.")


router = APIRouter(prefix="/publico", dependencies=[Depends(exigir_visible)])
router.include_router(rutas_activos.router)


class EscudoOut(BaseModel):
    forma: str
    dibujo: str
    color1: str
    color2: str
    iniciales: str | None


class EquipoOut(BaseModel):
    id: str | None
    nombre: str
    escudo: EscudoOut
    casa: Literal["alpha", "omega", "lambda"] | None
    autor: str | None          # alias; None en la casa o si el perfil está oculto


class TemporadaOut(BaseModel):
    id: int
    nombre: str
    cuenta: bool
    estado: str
    n_jornadas: int
    clave: str | None = None


class JornadaOut(BaseModel):
    id: int
    temporada_id: int
    numero: int
    dia_inicio: date
    dia_fin: date
    cierre_inscripcion: datetime
    estado: str
    sp_rentabilidad: Decimal | None


class FilaClasificacion(BaseModel):
    posicion: int
    equipo: EquipoOut
    jornadas: int
    dif_sp: Decimal
    acumulado: RentabilidadAcumulada | None = None
    movimiento: int | None = None
    provisional: bool = False
    serie: list[Decimal] = []    # rentabilidad acumulada al cierre de cada periodo, desde 0


class Clasificacion(BaseModel):
    temporada: TemporadaOut
    total: int
    filas: list[FilaClasificacion]
    # Las del `alias` pedido que quedan fuera de esta página, con su posición real: quien juega
    # se ve aunque esté más abajo de la fila 50. Todo esto ya es público.
    mias: list[FilaClasificacion] = []
    jornada_provisional: int | None = None
    sp_temporada: Decimal | None = None   # S&P de la temporada, con la jornada en juego si la hay


class FilaJornada(BaseModel):
    equipo: EquipoOut
    rentabilidad: Decimal | None   # solo con la jornada cerrada
    dif_sp: Decimal | None
    serie: list[Decimal] = []      # rentabilidad en cada sesión de la jornada en juego, desde 0


class JornadaDetalle(BaseModel):
    jornada: JornadaOut
    total: int                       # inscritas en la jornada; `filas` trae las mejores
    filas: list[FilaJornada]
    # Jornada en juego: las cifras son las del último cierre guardado (`hasta`), no las oficiales.
    provisional: bool = False
    hasta: date | None = None
    actualizado: datetime | None = None
    en_vivo: bool = False
    precios_pendientes: int = 0


# La portada y la jornada se piden sin sesión y en cada visita: acotadas para que crecer la liga
# no las haga cada vez más pesadas.
_TOPE_FILAS_JORNADA = 200
_CACHE_PORTADA_TTL = 60.0
_cache_portada: dict[bool, tuple[float, Portada]] = {}
_cache_portada_lock = threading.Lock()
_VIVO_PENDIENTE: Any = object()


def olvidar_portada() -> None:
    """Vacía la caché de portada (al cambiar la liga o en pruebas)."""
    with _cache_portada_lock:
        _cache_portada.clear()
_TOPE_VIVA = 5000     # la tabla viva ordena en memoria: se leen todas las visibles, no solo 200


class Portada(BaseModel):
    temporada: TemporadaOut | None
    proxima: JornadaOut | None       # la siguiente por empezar (inscripción abierta o cerrada)
    en_juego: JornadaOut | None
    ultima_cerrada: JornadaDetalle | None
    registro_abierto: bool           # interruptor de emergencia (plan §14, `liga.registro.abierto`)
    apuntadas: int = 0               # estrategias de usuario apuntadas a la próxima jornada
    inscritas_en_juego: int = 0      # estrategias que juegan la jornada en curso, casa incluida


class TemporadaPremioOut(BaseModel):
    id: int
    nombre: str
    clave: str | None = None
    n_jornadas: int = 0
    n_meses: int = 0


class PremioOut(BaseModel):
    """El premio anual a la vista de todos, sin nombres; `visible` falso: nada que enseñar."""

    visible: bool
    temporada: TemporadaPremioOut | None = None
    calculado: bool = False          # la temporada ya cerró y el reparto está hecho
    cuentas: int = 0                 # las que optan (con la temporada cerrada: las elegibles)
    escalon: int = 0                 # 0: sin activar; 1: reducido; 2: completo
    umbral_basico: int | None = None
    umbral_completo: int | None = None
    importes: dict[str, list[int]] = {}


_EQUIPO = """
    e.id::text as eid, e.nombre, e.forma, e.dibujo, e.color1, e.color2, e.iniciales,
    e.casa_clave, p.alias
"""
_JOIN_EQUIPO = """
    join liga.estrategias e on e.id = {col}
    left join liga.perfiles p on p.id = e.dueno_id
"""


def _equipo(f, con_id: bool) -> EquipoOut:  # noqa: ANN001
    # El UUID permite abrir y copiar estrategias: solo se muestra con sesión.
    return EquipoOut(
        id=f.eid if con_id else None, nombre=f.nombre, casa=f.casa_clave, autor=f.alias,
        escudo=EscudoOut(forma=f.forma, dibujo=f.dibujo, color1=f.color1, color2=f.color2,
                         iniciales=f.iniciales))


def _fila(posicion: int, f, con_id: bool, acumulado: dict | None = None,
          movimiento: int | None = None,
          provisional: bool = False,
          serie: list[Decimal] | None = None) -> FilaClasificacion:  # noqa: ANN001
    return FilaClasificacion(
        posicion=posicion, equipo=_equipo(f, con_id), jornadas=f.jornadas,
        dif_sp=f.dif_sp,
        acumulado=RentabilidadAcumulada.model_validate(acumulado) if acumulado else None,
        movimiento=movimiento, provisional=provisional, serie=serie or [])


def _temporada(db: Session, temporada_id: int | None) -> TemporadaOut | None:
    """La pedida; si no, la que está en juego; si no, la próxima; si no, la última cerrada."""
    filtro = "where id = :t" if temporada_id else ""
    f = db.execute(text(f"""
        select id, nombre, cuenta, estado, n_jornadas from liga.temporadas {filtro}
        order by case estado when 'en_juego' then 0 when 'programada' then 1 else 2 end,
                 case when estado = 'cerrada' then -id else id end
        limit 1"""), {"t": temporada_id}).one_or_none()
    if f is None:
        return None
    return TemporadaOut(**f._mapping, clave=temporadas.CLAVES_TEMPORADA.get(f.nombre))


def _jornada(db: Session, where: str, params: dict, orden: str) -> JornadaOut | None:
    f = db.execute(text(f"""
        select id, temporada_id, numero, dia_inicio, dia_fin, cierre_inscripcion, estado,
               sp_rentabilidad
        from liga.jornadas where {where} order by {orden} limit 1"""), params).one_or_none()
    return JornadaOut(**f._mapping) if f else None


def _con_sp_vivo(j: JornadaOut, vivo: dict | None) -> JornadaOut:
    """El S&P del mes en curso, hasta el último cierre guardado (la jornada formada aún no lo
    tiene guardado: se fija al cerrarla). El vivo lo calcula quien llama, una vez por petición."""
    if j.estado != "formada":
        return j
    return j.model_copy(update={"sp_rentabilidad": vivo["sp"]}) if vivo else j


def _filas_vivas(filas: list[FilaJornada], vivo: dict, ids: list) -> list[FilaJornada]:
    """Las filas de una jornada en juego con la rentabilidad provisional, de
    mejor a peor. Una inscripción sin cálculo (precio que falta) queda al final, sin cifras."""
    por = vivo["por_inscripcion"]
    salida = []
    for fila, iid in zip(filas, ids, strict=True):
        f = por.get(iid)
        if f is None or f.get("rentabilidad") is None:
            salida.append(fila)
            continue
        salida.append(fila.model_copy(update={
            "rentabilidad": f["rentabilidad"], "dif_sp": f["dif"],
            "serie": f.get("serie", [])}))
    salida.sort(key=lambda f: (f.rentabilidad is None, -(f.rentabilidad or 0)))
    return salida


def _detalle(db: Session, j: JornadaOut, con_id: bool,
             vivo: Any = _VIVO_PENDIENTE) -> JornadaDetalle:
    en_juego = j.estado == "formada"
    filas = db.execute(text(f"""
        select i.id as iid, {_EQUIPO}, r.rentabilidad
        from liga.inscripciones i
        join liga.jornadas j on j.id = i.jornada_id
        {_JOIN_EQUIPO.format(col="i.estrategia_id")}
        left join liga.resultados r on r.inscripcion_id = i.id
        where i.jornada_id = :j
          and (e.historial_desde is null or j.dia_base >= e.historial_desde)
        order by r.rentabilidad desc nulls last, e.creada
        limit :tope
    """), {"j": j.id, "tope": _TOPE_VIVA if en_juego else _TOPE_FILAS_JORNADA}).all()
    total = db.execute(text("""
        select count(*) from liga.inscripciones i
        join liga.jornadas j on j.id = i.jornada_id
        join liga.estrategias e on e.id = i.estrategia_id
        where i.jornada_id = :j
          and (e.historial_desde is null or j.dia_base >= e.historial_desde)
    """), {"j": j.id}).scalar_one()
    sp = j.sp_rentabilidad
    salida = [FilaJornada(equipo=_equipo(f, con_id), rentabilidad=f.rentabilidad,
                          dif_sp=(f.rentabilidad - sp) if f.rentabilidad is not None
                          and sp is not None else None)
              for f in filas]
    # Sin vivo pasado se calcula aqui; pasado (o jornada cerrada) no se recalcula.
    if vivo is _VIVO_PENDIENTE:
        vivo = diario.vivo(j.id) if en_juego else None
    elif not en_juego:
        vivo = None
    if vivo:
        salida = _filas_vivas(salida, vivo, [f.iid for f in filas])[:_TOPE_FILAS_JORNADA]
        j = j.model_copy(update={"sp_rentabilidad": vivo["sp"]})
    return JornadaDetalle(jornada=j, total=total, filas=salida, provisional=bool(vivo),
                          hasta=vivo["dia"] if vivo else None,
                          actualizado=vivo.get("actualizado") if vivo else None,
                          en_vivo=vivo.get("en_vivo", False) if vivo else False,
                          precios_pendientes=vivo.get("precios_pendientes", 0) if vivo else 0)


def _clasificacion_viva_activa() -> bool:
    return gestion._ajuste_booleano("liga.clasificacion_viva", True)


def _general_viva(db: Session, t: TemporadaOut, jornada, vivo: dict,
                  desde: int, cuantos: int, alias: str | None,
                  con_id: bool) -> Clasificacion:
    vivas = clasificacion_viva(db, t.id, vivo, jornada)
    oficiales = db.execute(text(f"""
        select {_EQUIPO}, e.creada, c.jornadas, c.dif_sp
        from liga.v_clasificacion c
        {_JOIN_EQUIPO.format(col="c.estrategia_id")}
        where c.temporada_id = :t
    """), {"t": t.id}).all()
    filas = {f.eid: SimpleNamespace(**f._mapping) for f in oficiales}
    nuevas = [eid for eid in vivas if eid not in filas]
    if nuevas:
        equipos = db.execute(text(f"""
            select {_EQUIPO}, e.creada
            from liga.estrategias e
            left join liga.perfiles p on p.id = e.dueno_id
            where e.id::text = any(cast(:ids as text[]))
        """), {"ids": nuevas}).all()
        filas.update({f.eid: SimpleNamespace(**f._mapping) for f in equipos})
    acumulados = retornos_acumulados(db, list(filas))
    series = series_acumuladas(db, list(filas))
    for eid, v in vivas.items():
        if eid not in filas:
            continue
        f = filas[eid]
        for campo in ("jornadas", "dif_sp"):
            setattr(f, campo, getattr(v, campo))
        acumulados.pop(eid, None)
        series.pop(eid, None)
        if v.acumulado is not None:
            acumulados[eid] = v.acumulado
            series[eid] = v.serie
    ordenadas = sorted(filas.values(), key=lambda f: (
        -f.dif_sp, f.creada, f.eid))
    ordenadas = ordenar_por_rentabilidad(ordenadas, acumulados)
    movimientos = movimientos_rentabilidad(db, t.id)

    def fila(i: int, f) -> FilaClasificacion:
        return _fila(i + 1, f, con_id, acumulados.get(f.eid),
                     movimientos.get(f.eid), provisional=f.eid in vivas,
                     serie=series.get(f.eid))

    return Clasificacion(
        temporada=t, total=len(ordenadas), jornada_provisional=jornada.numero,
        sp_temporada=rentabilidad_sp_temporada(db, t.id, vivo["sp"]),
        filas=[fila(i, f) for i, f in enumerate(ordenadas) if desde <= i < desde + cuantos],
        mias=[fila(i, f) for i, f in enumerate(ordenadas)
              if (i < desde or i >= desde + cuantos)
              and alias and f.alias == alias.strip().lower()][:10])


@router.get("/clasificacion", response_model=Clasificacion)
def clasificacion(temporada: int | None = None, desde: int = Query(0, ge=0),
                  cuantos: int = Query(50, ge=1, le=100),
                  alias: str | None = Query(None, min_length=1, max_length=20),
                  db: Session = Depends(db_anon),
                  ident: Identidad | None = Depends(identidad_opcional)) -> Clasificacion:
    """Rentabilidad acumulada de la temporada; empates por diferencia con el S&P y alta."""
    con_id = ident is not None
    t = _temporada(db, temporada)
    if t is None:
        raise HTTPException(404, "Esa temporada no existe.")
    if _clasificacion_viva_activa():
        en_juego = db.execute(text("""
            select id, numero, dia_base from liga.jornadas
            where temporada_id = :t and estado = 'formada'
            order by dia_base desc limit 1
        """), {"t": t.id}).one_or_none()
        if en_juego is not None:
            vivo = diario.vivo(en_juego.id)
            if vivo and vivo.get("sp") is not None:
                return _general_viva(db, t, en_juego, vivo, desde, cuantos, alias, con_id)
    base = f"""
        from liga.v_clasificacion c
        {_JOIN_EQUIPO.format(col="c.estrategia_id")}
        where c.temporada_id = :t
    """
    total = db.execute(text(f"select count(*) {base}"), {"t": t.id}).scalar_one()
    columnas = f"{_EQUIPO}, c.jornadas, c.dif_sp"
    todas = db.execute(text(f"select {columnas} {base} order by c.dif_sp desc, e.creada, e.id"),
                       {"t": t.id}).all()
    acumulados = retornos_acumulados(db, [f.eid for f in todas])
    series = series_acumuladas(db, [f.eid for f in todas])
    movimientos = movimientos_rentabilidad(db, t.id)
    ordenadas = ordenar_por_rentabilidad(todas, acumulados)

    def fila(i: int, f) -> FilaClasificacion:
        return _fila(i + 1, f, con_id, acumulados.get(f.eid), movimientos.get(f.eid),
                     serie=series.get(f.eid))

    return Clasificacion(
        temporada=t, total=total, sp_temporada=rentabilidad_sp_temporada(db, t.id, None),
        filas=[fila(i, f) for i, f in enumerate(ordenadas) if desde <= i < desde + cuantos],
        mias=[fila(i, f) for i, f in enumerate(ordenadas)
              if i >= desde + cuantos and alias and f.alias == alias.strip().lower()][:10])


@router.get("/jornada/{jornada_id}", response_model=JornadaDetalle)
def jornada(jornada_id: int, db: Session = Depends(db_anon),
            ident: Identidad | None = Depends(identidad_opcional)) -> JornadaDetalle:
    con_id = ident is not None
    j = _jornada(db, "id = :j", {"j": jornada_id}, "id")
    if j is None:
        raise HTTPException(404, "Esa jornada no existe.")
    return _detalle(db, j, con_id)


class SignosJornada(BaseModel):
    """Una jornada cerrada en la tarjeta: un signo por estrategia, en el orden de la tabla."""
    id: int
    numero: int
    signos: list[Literal["+", "-", "0"]]   # + gana al S&P, - pierde, 0 empata o sin dato
    ganan: int
    total: int
    sp: Decimal | None   # rentabilidad del S&P en la jornada; su signo colorea la marca


class JornadasRecientesOut(BaseModel):
    jornadas: list[SignosJornada]


@router.get("/jornadas-recientes", response_model=JornadasRecientesOut,
            dependencies=[Depends(db_anon)])
def jornadas_recientes(cuantas: int = Query(10, ge=1, le=20),
                       db: Session = Depends(db_anon)) -> JornadasRecientesOut:
    """Las últimas jornadas cerradas de la temporada activa, en una sola consulta."""
    t = _temporada(db, None)
    if t is None:
        return JornadasRecientesOut(jornadas=[])
    filas = db.execute(text("""
        select j.id, j.numero, j.sp_rentabilidad as sp,
               coalesce(array_agg(
                 case when r.rentabilidad is null or j.sp_rentabilidad is null then '0'
                      when r.rentabilidad > j.sp_rentabilidad then '+'
                      when r.rentabilidad < j.sp_rentabilidad then '-'
                      else '0' end
                 order by r.rentabilidad desc nulls last,
                          e.creada
               ) filter (where i.id is not null), '{}') as signos,
               count(i.id) as total,
               count(i.id) filter (where r.rentabilidad > j.sp_rentabilidad) as ganan
        from liga.jornadas j
        left join (
            select i.id, i.jornada_id, i.estrategia_id, e.creada
            from liga.inscripciones i
            join liga.estrategias e on e.id = i.estrategia_id
            join liga.jornadas j2 on j2.id = i.jornada_id
            where e.historial_desde is null or j2.dia_base >= e.historial_desde
        ) i on i.jornada_id = j.id
        left join liga.resultados r on r.inscripcion_id = i.id
        left join liga.estrategias e on e.id = i.estrategia_id
        where j.temporada_id = :t and j.estado = 'cerrada'
        group by j.id, j.numero, j.sp_rentabilidad
        order by j.numero desc
        limit :cuantas
    """), {"t": t.id, "cuantas": cuantas}).all()
    return JornadasRecientesOut(jornadas=[
        SignosJornada(id=f.id, numero=f.numero, signos=list(f.signos), ganan=f.ganan, total=f.total,
                      sp=f.sp)
        for f in reversed(filas)
    ])


class CasaHistorialOut(BaseModel):
    clave: str
    nombre: str
    rentabilidad: Decimal
    diferencia: Decimal


class JornadaHistorialOut(BaseModel):
    numero: int
    dia_base: date
    dia_fin: date
    sp500: Decimal
    estrategias: list[CasaHistorialOut] = []


class HistorialCasaOut(BaseModel):
    temporada: TemporadaOut
    jornadas: list[JornadaHistorialOut] = []


@router.get("/historial-casa", response_model=HistorialCasaOut,
            dependencies=[Depends(db_anon)])
def historial_casa(limite: int = Query(12, ge=1, le=52),
                   db: Session = Depends(db_anon)) -> HistorialCasaOut:
    """Historial por jornada cerrada de la casa frente al S&P: solo resultados, nunca carteras."""
    t = _temporada(db, None)
    if t is None:
        raise HTTPException(404, "Esa temporada no existe.")
    casa = db.execute(text("""
        select id::text as id, casa_clave, nombre from liga.estrategias
        where tipo = 'casa' and casa_clave is not null
    """)).all()
    orden = {"alpha": 0, "omega": 1, "lambda": 2}
    casa.sort(key=lambda f: orden.get(f.casa_clave, 99))
    por_id = {f.id: f for f in casa}
    por_jornada: dict[int, JornadaHistorialOut] = {}
    for eid, periodos in periodos_cerrados(db, list(por_id)).items():
        f = por_id[eid]
        for p in periodos:
            if p["temporada_id"] != t.id:
                continue
            j = por_jornada.get(p["jornada_id"])
            if j is None:
                j = JornadaHistorialOut(numero=p["numero"], dia_base=p["dia_base"],
                                        dia_fin=p["dia_fin"], sp500=p["sp500"])
                por_jornada[p["jornada_id"]] = j
            j.estrategias.append(CasaHistorialOut(
                clave=f.casa_clave, nombre=f.nombre,
                rentabilidad=p["rentabilidad"], diferencia=p["rentabilidad"] - p["sp500"]))
    jornadas = sorted(por_jornada.values(), key=lambda j: (j.dia_base, j.numero))[-limite:]
    return HistorialCasaOut(temporada=t, jornadas=jornadas)


@router.get("/premio", response_model=PremioOut, dependencies=[Depends(db_anon)])
def premio_anual() -> PremioOut:
    return PremioOut(**premio.estado_publico())


@router.get("/portada", response_model=Portada)
def portada(db: Session = Depends(db_anon),
            ident: Identidad | None = Depends(identidad_opcional)) -> Portada:
    """Solo datos reales: si aún no hay jornadas, la portada lo dice (plan §17)."""
    con_id = ident is not None
    with _cache_portada_lock:
        hit = _cache_portada.get(con_id)
        if hit is not None and time.monotonic() - hit[0] < _CACHE_PORTADA_TTL:
            return hit[1].model_copy(deep=True)
    cerrada = _jornada(db, "estado = 'cerrada'", {}, "dia_fin desc")
    jornada_viva = _jornada(db, "estado = 'formada'", {}, "dia_inicio desc")
    # El vivo se calcula una sola vez por peticion y lo comparten la jornada y el detalle.
    vivo = diario.vivo(jornada_viva.id) if jornada_viva else None
    en_juego = _con_sp_vivo(jornada_viva, vivo) if jornada_viva else None
    inscritas = db.execute(text("select count(*) from liga.inscripciones where jornada_id = :j"),
                           {"j": en_juego.id}).scalar_one() if en_juego else 0
    resultado = Portada(
        temporada=_temporada(db, None),
        proxima=_jornada(db, "estado = 'programada'", {}, "dia_inicio"),
        en_juego=en_juego,
        ultima_cerrada=_detalle(db, cerrada, con_id, vivo) if cerrada else None,
        registro_abierto=gestion.registro_abierto(),
        apuntadas=estrategias.contar_apuntadas(),
        inscritas_en_juego=inscritas,
    )
    with _cache_portada_lock:
        _cache_portada[con_id] = (time.monotonic(), resultado.model_copy(deep=True))
    return resultado


@router.get("/actividad", response_model=ActividadOut)
def actividad_de_la_liga(temporada: int | None = None,
                        limite: int = Query(10, ge=1, le=50),
                        db: Session = Depends(db_anon)) -> ActividadOut:
    """Lo último que ha cambiado en la liga: cambios de cartera publicados y saltos de puesto."""
    t = _temporada(db, temporada)
    return actividad(db, t.id if t else None, limite)


# ---- Pantallas públicas ---------------------------------------------------------

class PantallaMetaOut(BaseModel):
    clave: str
    slug_es: str
    slug_en: str
    familia: str
    titulo_es: str
    titulo_en: str
    regla_es: str
    regla_en: str
    orden_es: str
    orden_en: str
    disponible: bool
    motivo_es: str | None = None
    motivo_en: str | None = None
    relacionadas: list[str] = []


class FilaPantallaOut(BaseModel):
    ticker: str
    nombre: str | None = None
    sector: str | None = None
    nota: float
    nota_previa: float | None = None
    delta: float | None = None
    nueva: bool | None = None
    per: float | None = None
    per_percentil: float | None = None
    metricas: dict[str, Any] = {}


class ResumenPantallaOut(BaseModel):
    total_puntuadas: int
    total_pasan: int
    per_mediana: float | None = None
    per_mercado_mediana: float | None = None
    per_grupo_mediana: float | None = None
    per_vs_mercado_pct: float | None = None
    total_entradas: int = 0
    total_salidas: int = 0
    con_anterior: bool = False
    comparadas: int | None = None
    subieron: int | None = None
    bajaron: int | None = None
    cambio_mediano: float | None = None
    mayor_movimiento: dict[str, Any] | None = None
    posiciones_filas: int | None = None
    posiciones_empresas: int | None = None
    posiciones_inscripciones: int | None = None


class PantallaIndexItemOut(PantallaMetaOut):
    tiene_snapshot: bool = False
    scan_fecha: date | None = None
    # Resumen y primera fila para el directorio público; null si aún no hay snapshot.
    resumen: ResumenPantallaOut | None = None
    primera_fila: FilaPantallaOut | None = None
    segunda_fila: FilaPantallaOut | None = None


class PantallasIndexOut(BaseModel):
    ultimo_escaneo: date | None = None
    pantallas: list[PantallaIndexItemOut]


class PantallaSnapshotOut(BaseModel):
    scan_fecha: date
    scan_at: datetime
    resumen: ResumenPantallaOut
    filas: list[FilaPantallaOut]
    entradas: list[FilaPantallaOut]
    salidas: list[FilaPantallaOut]


class PantallaDetalleOut(BaseModel):
    pantalla: PantallaMetaOut
    snapshot: PantallaSnapshotOut | None


def _fecha_bolsa(momento: datetime) -> date:
    if momento.tzinfo is None:
        momento = momento.replace(tzinfo=UTC)
    return momento.astimezone(TZ_BOLSA).date()


@router.get("/pantallas", response_model=PantallasIndexOut)
def pantallas_indice(db: Session = Depends(db_anon)) -> PantallasIndexOut:
    """Registro de pantallas con su disponibilidad y la fecha del último escaneo vigente."""
    vigente = procesos_pantallas.escaneo_vigente(db)
    fecha = _fecha_bolsa(vigente["scan_at"]) if vigente is not None else None
    por_clave = (procesos_pantallas.calcular_pantallas(db)["por_clave"]
                 if vigente is not None else {})
    pantallas = []
    for meta in procesos_pantallas.registro_publico():
        snap = por_clave.get(meta["clave"])
        tiene = snap is not None
        resumen = None
        primera = None
        segunda = None
        if snap is not None:
            resumen = {k: v for k, v in snap["resumen"].items()
                       if k in ResumenPantallaOut.model_fields}
            if snap.get("filas_top"):
                primera = snap["filas_top"][0]
            if len(snap.get("filas_top") or []) > 1:
                segunda = snap["filas_top"][1]
        pantallas.append({**meta, "tiene_snapshot": tiene,
                          "scan_fecha": fecha if tiene else None,
                          "resumen": resumen, "primera_fila": primera,
                          "segunda_fila": segunda})
    return PantallasIndexOut(ultimo_escaneo=fecha, pantallas=pantallas)


@router.get("/pantallas/{slug}", response_model=PantallaDetalleOut)
def pantalla_detalle(slug: str, db: Session = Depends(db_anon)) -> PantallaDetalleOut:
    """Detalle de una pantalla: regla del registro y cálculo al vuelo (o null si no hay)."""
    meta = procesos_pantallas.meta_por_slug(slug)
    if meta is None:
        raise HTTPException(404, translate("api_error_pantalla_no_encontrada"))
    if not meta["disponible"]:
        return PantallaDetalleOut(pantalla=meta, snapshot=None)
    datos = procesos_pantallas.calcular_pantallas(db)
    snap = datos["por_clave"].get(meta["clave"])
    if snap is None:
        return PantallaDetalleOut(pantalla=meta, snapshot=None)
    resumen = {k: v for k, v in snap["resumen"].items()
               if k in ResumenPantallaOut.model_fields}
    snapshot = PantallaSnapshotOut(
        scan_fecha=_fecha_bolsa(datos["scan_at"]), scan_at=datos["scan_at"],
        resumen=ResumenPantallaOut(**resumen),
        filas=snap["filas_top"][:procesos_pantallas.FILAS_PUBLICAS],
        entradas=snap["entradas"][:procesos_pantallas.TOPE_MOVIMIENTOS],
        salidas=snap["salidas"][:procesos_pantallas.TOPE_MOVIMIENTOS],
    )
    return PantallaDetalleOut(pantalla=meta, snapshot=snapshot)
