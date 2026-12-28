"""Rutas de ligas privadas (`/liga/ligas`, Pro), créditos y reportes (plan §11: F5.4 y el resto
de F5.2/F5.5 del lado del usuario). Cada ruta corre como el usuario (`db_usuario`): RLS decide
qué liga, qué movimiento y qué reporte se ve, así que un ajeno nunca ve lo que no es suyo."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from types import SimpleNamespace
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.liga import acceso, comparativa, estrategias, gestion, ligas
from app.liga.auth import Identidad, require_usuario
from app.liga.comparativa import (
    RentabilidadAcumulada,
    movimientos_grupo,
    retornos_acumulados,
    series_acumuladas,
)
from app.liga.db import db_usuario
from app.liga.ia import moderacion
from app.liga.procesos import diario

router = APIRouter(tags=["liga-ligas"])

_CUPO_DEFECTO = 250
# Reportar es puntual (no es un bucle de la app, a diferencia de pruebas o el buscador): un tope
# generoso solo para frenar el abuso, plan §14 (mismo estilo que `_LIMITE_PRUEBAS` de estrategias).
_LIMITE_REPORTES = acceso.LimiteFrecuencia(tope=10, ventana_s=60 * 60)


# ---- Esquemas --------------------------------------------------------------------------------


class LigaCrear(BaseModel):
    nombre: str = Field(min_length=1, max_length=40)
    cupo: int = Field(default=_CUPO_DEFECTO, ge=2, le=250)
    # Con la que compite quien la crea; queda fija. Sin ella, la app elige como antes.
    estrategia_id: uuid.UUID | None = None


class UnirseIn(BaseModel):
    codigo: str = Field(min_length=1, max_length=16)
    estrategia_id: uuid.UUID | None = None


class LigaResumenOut(BaseModel):
    id: str
    nombre: str
    cupo: int
    oculta: bool
    creada: datetime
    es_dueno: bool
    codigo: str | None      # solo si es_dueno: unirse siempre pasa por `unirse_liga`
    n_miembros: int


class LigaListaOut(LigaResumenOut):
    """Resumen para la lista: tu resultado y puesto del mes, el S&P 500 y la estrategia primera."""
    mio: Decimal | None = None
    puesto: int | None = None
    sp500_mes: Decimal | None = None
    lider: str | None = None


class ResultadoJornadaOut(BaseModel):
    numero: int
    rentabilidad: Decimal
    diferencia: Decimal | None


class MiembroLigaOut(BaseModel):
    alias: str
    es_yo: bool
    unido: datetime
    jornadas: int | None
    dif_sp: Decimal | None
    provisional: bool = False
    acumulado: RentabilidadAcumulada | None = None
    movimiento: int | None = None
    estrategia: dict | None = None
    rentabilidad_mes: Decimal | None = None
    diferencia_mes: Decimal | None = None
    # Gráficas: solo las ve quien lleva la estrategia o si está publicada (la regla de la ficha).
    # serie_semana: rentabilidad en cada sesión de la jornada en juego, desde 0.
    # serie_temporada: rentabilidad acumulada al cierre de cada periodo, desde 0.
    serie_semana: list[Decimal] = []
    serie_temporada: list[Decimal] = []
    # Su resultado en cada jornada cerrada de la temporada (la en curso va en *_mes).
    por_jornada: list[ResultadoJornadaOut] = []
    # True si eligió su estrategia al entrar; False si la liga la elige por él (filas antiguas).
    estrategia_fija: bool = False


class JornadaLigaOut(BaseModel):
    numero: int
    estado: str
    sp_rentabilidad: Decimal | None
    dia_inicio: date
    dia_fin: date


class LigaDetalleOut(LigaResumenOut):
    miembros: list[MiembroLigaOut]
    # Jornadas formadas y cerradas de la temporada, para navegar entre ellas.
    jornadas: list[JornadaLigaOut] = []
    jornada_numero: int | None = None
    jornada_total: int | None = None
    datos_hasta: date | None = None
    sp500_mes: Decimal | None = None
    en_vivo: bool = False
    consultado: datetime | None = None


# ---- Ayudas ------------------------------------------------------------------------------------


def _resumen(fila, uid: str, n_miembros: int) -> LigaResumenOut:  # noqa: ANN001
    es_dueno = str(fila.dueno_id) == uid
    return LigaResumenOut(
        id=str(fila.id), nombre=fila.nombre, cupo=fila.cupo, oculta=fila.oculta,
        creada=fila.creada, es_dueno=es_dueno, codigo=fila.codigo if es_dueno else None,
        n_miembros=n_miembros)


# ---- Mis ligas y crear ---------------------------------------------------------------------------


@router.get("/ligas", response_model=list[LigaListaOut])
def mis_ligas(ident: Identidad = Depends(require_usuario),
             db: Session = Depends(db_usuario)) -> list[LigaListaOut]:
    # El permiso de admin abre todas las ligas: aquí cuenta estar en ella, no solo poder leerla.
    filas = db.execute(text("""
        select l.id, l.dueno_id, l.nombre, l.codigo, l.cupo, l.oculta, l.creada,
               (select count(*) from liga.miembros_liga m where m.liga_id = l.id) as n_miembros
        from liga.ligas_privadas l
        where l.dueno_id = (select auth.uid()) or liga.es_miembro(l.id)
        order by l.creada desc
    """)).all()
    resultados, sp = _resultados_del_mes(db, [f.id for f in filas], ident.uid)
    return [
        LigaListaOut(**_resumen(f, ident.uid, f.n_miembros).model_dump(),
                     mio=resultados.get(str(f.id), {}).get("mio"),
                     puesto=resultados.get(str(f.id), {}).get("puesto"), sp500_mes=sp,
                     lider=resultados.get(str(f.id), {}).get("lider"))
        for f in filas
    ]


@router.post("/ligas", response_model=LigaResumenOut, status_code=201)
def crear_liga(body: LigaCrear, ident: Identidad = Depends(require_usuario),
              db: Session = Depends(db_usuario)) -> LigaResumenOut:
    fila = ligas.crear_liga(db, body.nombre, body.cupo, body.estrategia_id)
    moderacion.evaluar_lista(body.nombre)
    return _resumen(fila, ident.uid, 1)


# ---- Unirse por código -----------------------------------------------------------------------


@router.post("/ligas/unirse", response_model=LigaResumenOut)
def unirse(body: UnirseIn, ident: Identidad = Depends(require_usuario),
          db: Session = Depends(db_usuario)) -> LigaResumenOut:
    espera = ligas.LIMITE_UNIRSE.espera(ident.uid)
    if espera:
        raise HTTPException(429, "Demasiados códigos seguidos. Espera un poco.",
                            headers={"Retry-After": str(espera)})
    liga_id = ligas.unirse_con_codigo(db, ident.uid, body.codigo, body.estrategia_id)
    fila = db.execute(text("""
        select l.id, l.dueno_id, l.nombre, l.codigo, l.cupo, l.oculta, l.creada,
               (select count(*) from liga.miembros_liga m where m.liga_id = l.id) as n_miembros
        from liga.ligas_privadas l where l.id = :i
    """), {"i": liga_id}).one()
    return _resumen(fila, ident.uid, fila.n_miembros)


# ---- Ver una liga: miembros y su clasificación ------------------------------------------------


def _temporada_actual(db: Session) -> int | None:
    """La misma prioridad que la portada pública: en juego, si no la próxima, si no la última."""
    return db.execute(text("""
        select id from liga.temporadas
        order by case estado when 'en_juego' then 0 when 'programada' then 1 else 2 end,
                 case when estado = 'cerrada' then -id else id end
        limit 1
    """)).scalar()


def _jornada_formada(db: Session, temporada: int | None):  # noqa: ANN202
    return db.execute(text("""
        select j.id, j.numero, j.dia_base, t.n_jornadas as jornada_total
        from liga.jornadas j join liga.temporadas t on t.id = j.temporada_id
        where j.temporada_id = :t and j.estado = 'formada'
        order by j.dia_base desc limit 1
    """), {"t": temporada}).one_or_none()


def _miembros(db: Session, liga_ids: list, temporada: int | None, jornada_id: int | None):  # noqa: ANN202
    """Miembros de las ligas dadas con la estrategia con la que compiten y su inscripción del mes.
    La fijada al entrar manda aunque aún no tenga resultados; sin ella, la mejor de la temporada."""
    return db.execute(text("""
        select m.liga_id::text as liga_id, p.alias, m.usuario_id::text as usuario_id, m.unido,
               m.estrategia_id is not null as estrategia_fija,
               s.estrategia_id, s.jornadas, s.dif_sp, s.nombre, s.forma, s.dibujo,
               s.color1, s.color2, s.iniciales, s.visibilidad, s.inscripcion_id
        from liga.miembros_liga m
        join liga.perfiles p on p.id = m.usuario_id
        left join lateral (
            select e.id::text as estrategia_id, c.jornadas, c.dif_sp,
                   e.nombre, e.forma, e.dibujo, e.color1, e.color2, e.iniciales, e.visibilidad,
                   (select i.id from liga.inscripciones i
                    where i.estrategia_id = e.id and i.jornada_id = :j
                      and i.estado = 'formada' limit 1) as inscripcion_id
            from liga.estrategias e
            left join liga.v_clasificacion c on c.estrategia_id = e.id and c.temporada_id = :t
            where e.dueno_id = m.usuario_id and e.tipo = 'usuario' and not e.oculta
              and (e.id = m.estrategia_id or (m.estrategia_id is null and (
                c.estrategia_id is not null or exists (
                  select 1 from liga.inscripciones i join liga.jornadas j on j.id = i.jornada_id
                  where i.estrategia_id = e.id and j.temporada_id = :t
                    and i.estado in ('formada', 'cerrada')
                ))))
            order by c.dif_sp desc nulls last, e.creada, e.id
            limit 1
        ) s on true
        where m.liga_id = any(:ids)
        order by m.liga_id, coalesce(s.dif_sp, -999) desc, p.alias
    """), {"ids": liga_ids, "t": temporada, "j": jornada_id}).all()


def _viva_por_estrategia(db: Session, temporada: int | None, jornada) -> dict:  # noqa: ANN001
    if jornada is None or temporada is None:
        return {}
    if not gestion._ajuste_booleano("liga.clasificacion_viva", True):
        return {}
    vivo = diario.vivo(jornada.id)
    if not vivo or vivo.get("sp") is None:
        return {}
    return comparativa.clasificacion_viva(db, temporada, vivo, jornada)


def _aplicar_clasificacion_viva(filas, vivas: dict) -> list[SimpleNamespace]:  # noqa: ANN001
    miembros = []
    for fila in filas:
        miembro = SimpleNamespace(**fila._mapping, provisional=False)
        viva = vivas.get(miembro.estrategia_id)
        if viva is not None:
            miembro.jornadas = viva.jornadas
            miembro.dif_sp = viva.dif_sp
            miembro.provisional = True
        miembros.append(miembro)
    return sorted(miembros, key=lambda m: (
        m.liga_id, -(m.dif_sp if m.dif_sp is not None else -999), m.alias))


def _resultados_del_mes(db: Session, liga_ids: list,
                        uid: str) -> tuple[dict[str, dict], Decimal | None]:
    """Por liga: tu resultado del mes (si tienes estrategia formada), el primero y el S&P 500."""
    if not liga_ids:
        return {}, None
    temporada = _temporada_actual(db)
    jornada = _jornada_formada(db, temporada)
    vivo = diario.vivo(jornada.id) if jornada else None
    if not vivo:
        return {}, None
    por_inscripcion = vivo["por_inscripcion"]
    resultados: dict[str, dict] = {}
    for m in _miembros(db, liga_ids, temporada, jornada.id):
        rentabilidad = por_inscripcion.get(m.inscripcion_id, {}).get("rentabilidad")
        if rentabilidad is None:
            continue
        fila = resultados.setdefault(m.liga_id, {})
        fila.setdefault("todas", []).append(rentabilidad)
        if "lider" not in fila or rentabilidad > fila["mes_lider"]:
            fila.update(mes_lider=rentabilidad, lider=m.nombre)
        if m.usuario_id == uid:
            fila["mio"] = rentabilidad
    # Tu puesto: uno más que las estrategias con más rentabilidad (en empate, comparten puesto).
    for fila in resultados.values():
        todas = fila.pop("todas")
        if "mio" in fila:
            fila["puesto"] = 1 + sum(1 for r in todas if r > fila["mio"])
    return resultados, vivo["sp"]


def _jornadas_temporada(db: Session, temporada: int | None) -> list[JornadaLigaOut]:
    if temporada is None:
        return []
    filas = db.execute(text("""
        select numero, estado, sp_rentabilidad, dia_inicio, dia_fin from liga.jornadas
        where temporada_id = :t and estado in ('formada', 'cerrada') order by numero
    """), {"t": temporada}).all()
    return [JornadaLigaOut(**f._mapping) for f in filas]


def _resultados_por_jornada(db: Session, temporada: int | None,
                            ids: list[str]) -> dict[str, list[ResultadoJornadaOut]]:
    """Resultado oficial de cada estrategia en las jornadas cerradas de la temporada."""
    if temporada is None or not ids:
        return {}
    filas = db.execute(text("""
        select i.estrategia_id::text as estrategia_id, j.numero, r.rentabilidad,
               r.rentabilidad - j.sp_rentabilidad as diferencia
        from liga.resultados r
        join liga.inscripciones i on i.id = r.inscripcion_id
        join liga.jornadas j on j.id = i.jornada_id
        join liga.estrategias e on e.id = i.estrategia_id
        where j.temporada_id = :t and j.estado = 'cerrada'
          and i.estrategia_id = any(cast(:ids as uuid[]))
          and (e.historial_desde is null or j.dia_base >= e.historial_desde)
        order by j.numero
    """), {"t": temporada, "ids": ids}).all()
    out: dict[str, list[ResultadoJornadaOut]] = {}
    for f in filas:
        out.setdefault(f.estrategia_id, []).append(ResultadoJornadaOut(
            numero=f.numero, rentabilidad=f.rentabilidad, diferencia=f.diferencia))
    return out


@router.get("/ligas/{id}", response_model=LigaDetalleOut)
def ver_liga(id: uuid.UUID, ident: Identidad = Depends(require_usuario),
            db: Session = Depends(db_usuario)) -> LigaDetalleOut:
    fila = db.execute(text("""
        select id, dueno_id, nombre, codigo, cupo, oculta, creada
        from liga.ligas_privadas where id = :i
          and (dueno_id = (select auth.uid()) or liga.es_miembro(id))
    """), {"i": id}).one_or_none()
    if fila is None:
        raise HTTPException(404, "No existe esa liga (o no estás en ella).")
    temporada = _temporada_actual(db)
    jornada = _jornada_formada(db, temporada)
    miembros = _miembros(db, [id], temporada, jornada.id if jornada else None)
    vivas = _viva_por_estrategia(db, temporada, jornada)
    miembros = _aplicar_clasificacion_viva(miembros, vivas)
    n_miembros = len(miembros)
    estrategia_por_miembro = {
        m.alias: m.estrategia_id for m in miembros if m.estrategia_id is not None
    }
    ids_estrategias = list(estrategia_por_miembro.values())
    acumulados = retornos_acumulados(db, ids_estrategias)
    series = series_acumuladas(db, ids_estrategias)
    for estrategia_id in ids_estrategias:
        viva = vivas.get(estrategia_id)
        if viva is not None:
            series.pop(estrategia_id, None)
            if viva.acumulado is None:
                acumulados.pop(estrategia_id, None)
            else:
                acumulados[estrategia_id] = viva.acumulado
                series[estrategia_id] = viva.serie
    miembros = sorted(
        miembros,
        key=lambda m: (
            m.estrategia_id not in acumulados,
            -(acumulados[m.estrategia_id]["rentabilidad"]
              if m.estrategia_id in acumulados else Decimal(0)),
            -(m.dif_sp if m.dif_sp is not None else Decimal(-999)),
            m.alias,
        ),
    )
    movimientos = (movimientos_grupo(db, temporada, estrategia_por_miembro)
                   if temporada is not None else {})
    vivo = diario.vivo(jornada.id) if jornada else None
    por_inscripcion = vivo["por_inscripcion"] if vivo else {}
    por_jornada = _resultados_por_jornada(db, temporada, ids_estrategias)
    return LigaDetalleOut(
        **_resumen(fila, ident.uid, n_miembros).model_dump(),
        jornadas=_jornadas_temporada(db, temporada),
        jornada_numero=jornada.numero if jornada else None,
        jornada_total=jornada.jornada_total if jornada else None,
        datos_hasta=vivo["dia"] if vivo else None,
        sp500_mes=vivo["sp"] if vivo else None,
        en_vivo=vivo.get("en_vivo", False) if vivo else False,
        consultado=vivo.get("actualizado") if vivo else None,
        miembros=[
            MiembroLigaOut(alias=m.alias, es_yo=(m.usuario_id == ident.uid), unido=m.unido,
                          jornadas=m.jornadas, dif_sp=m.dif_sp,
                          provisional=m.provisional,
                          acumulado=(RentabilidadAcumulada.model_validate(acumulados[m.estrategia_id])
                                     if m.estrategia_id in acumulados else None),
                          movimiento=movimientos.get(m.alias),
                          estrategia={"id": m.estrategia_id, "nombre": m.nombre,
                                      "visibilidad": m.visibilidad,
                                      "escudo": {"forma": m.forma, "dibujo": m.dibujo,
                                                 "color1": m.color1, "color2": m.color2,
                                                 "iniciales": m.iniciales}}
                          if m.estrategia_id else None,
                          rentabilidad_mes=por_inscripcion.get(m.inscripcion_id, {}).get(
                              "rentabilidad"),
                          diferencia_mes=por_inscripcion.get(m.inscripcion_id, {}).get("dif"),
                          serie_semana=(por_inscripcion.get(m.inscripcion_id, {}).get("serie", [])
                                        if _ve_la_serie(m, ident) else []),
                          serie_temporada=(series.get(m.estrategia_id, [])
                                           if m.estrategia_id and _ve_la_serie(m, ident) else []),
                          por_jornada=por_jornada.get(m.estrategia_id, []),
                          estrategia_fija=m.estrategia_fija)
            for m in miembros
        ])


def _ve_la_serie(m, ident: Identidad) -> bool:  # noqa: ANN001
    """La serie diaria de una estrategia es de quien la lleva; el resto, solo si está publicada."""
    return m.usuario_id == ident.uid or m.visibilidad == "publicada"


# ---- Salir y rotar el código -------------------------------------------------------------------


@router.delete("/ligas/{id}/yo", status_code=204)
def salir(id: uuid.UUID, db: Session = Depends(db_usuario)) -> None:
    fila = db.execute(text("""
        delete from liga.miembros_liga where liga_id = :i and usuario_id = (select auth.uid())
        returning liga_id
    """), {"i": id}).one_or_none()
    if fila is None:
        raise HTTPException(404, "No estabas en esa liga.")


@router.delete("/ligas/{id}/miembros/{alias}", status_code=204)
def expulsar(id: uuid.UUID, alias: str, ident: Identidad = Depends(require_usuario),
            db: Session = Depends(db_usuario)) -> None:
    """El dueño expulsa a otro miembro. RLS sola dejaría borrar la propia fila por la política de
    «salir» (aunque sea el dueño): uno mismo se veta a mano, por aquí no. No veta al expulsado:
    para que no vuelva, el dueño rota el código."""
    objetivo = db.execute(text("""
        select m.usuario_id from liga.miembros_liga m
        join liga.perfiles p on p.id = m.usuario_id
        where m.liga_id = :i and p.alias = :alias
    """), {"i": id, "alias": alias}).scalar_one_or_none()
    if objetivo is None or str(objetivo) == ident.uid:
        raise HTTPException(404, "No existe ese miembro en tu liga.")
    fila = db.execute(text(
        "delete from liga.miembros_liga where liga_id = :i and usuario_id = :u "
        "returning usuario_id"),
        {"i": id, "u": objetivo}).one_or_none()
    if fila is None:
        raise HTTPException(404, "No existe ese miembro en tu liga.")
    ligas.auditar_expulsion(id, str(fila.usuario_id), ident.uid)


@router.post("/ligas/{id}/codigo", response_model=LigaResumenOut)
def rotar_codigo(id: uuid.UUID, ident: Identidad = Depends(require_usuario),
                 db: Session = Depends(db_usuario)) -> LigaResumenOut:
    fila = ligas.regenerar_codigo(db, id)
    if fila is None:
        raise HTTPException(404, "No existe esa liga (o no eres su dueño).")
    n_miembros = db.execute(text(
        "select count(*) from liga.miembros_liga where liga_id = :i"), {"i": id}).scalar_one()
    return _resumen(fila, ident.uid, n_miembros)


# ---- Créditos: saldo y movimientos propios --------------------------------------------------


class MovimientoOut(BaseModel):
    id: int
    importe: Decimal
    motivo: str
    creado: datetime


class CreditosOut(BaseModel):
    saldo: Decimal
    total: int
    movimientos: list[MovimientoOut]


@router.get("/creditos", response_model=CreditosOut)
def creditos(desde: int = Query(0, ge=0), cuantos: int = Query(20, ge=1, le=100),
            db: Session = Depends(db_usuario)) -> CreditosOut:
    saldo = db.execute(text(
        "select saldo from liga.v_saldo where usuario_id = (select auth.uid())")).scalar()
    total = db.execute(text(
        "select count(*) from liga.creditos_movimientos where usuario_id = (select auth.uid())")
    ).scalar_one()
    filas = db.execute(text("""
        select id, importe, motivo, creado from liga.creditos_movimientos
        where usuario_id = (select auth.uid())
        order by creado desc offset :desde limit :cuantos
    """), {"desde": desde, "cuantos": cuantos}).all()
    return CreditosOut(
        saldo=saldo if saldo is not None else Decimal("0"), total=total,
        movimientos=[MovimientoOut(id=f.id, importe=f.importe, motivo=f.motivo, creado=f.creado)
                    for f in filas])


# ---- Reportes -------------------------------------------------------------------------------


class ReporteIn(BaseModel):
    tipo: Literal["alias", "estrategia", "liga", "pregunta"]
    objeto_id: str = Field(min_length=1, max_length=64)
    motivo: str = Field(min_length=1, max_length=400)


class ReporteOut(BaseModel):
    id: int
    tipo: str
    objeto_id: str
    motivo: str
    estado: str
    creado: datetime


@router.post("/reportes", response_model=ReporteOut, status_code=201)
def reportar(body: ReporteIn, ident: Identidad = Depends(require_usuario),
            db: Session = Depends(db_usuario)) -> ReporteOut:
    if not _LIMITE_REPORTES.permitido(ident.uid):
        raise HTTPException(429, "Demasiados reportes seguidos. Espera un poco.")
    try:
        with db.begin_nested():
            fila = db.execute(text("""
                insert into liga.reportes (tipo, objeto_id, motivo)
                values (:tipo, :objeto_id, :motivo)
                returning id, tipo, objeto_id, motivo, estado, creado
            """), {"tipo": body.tipo, "objeto_id": body.objeto_id, "motivo": body.motivo}).one()
    except DBAPIError as e:
        raise estrategias.mapear_error(e) from e
    return ReporteOut(**fila._mapping)
