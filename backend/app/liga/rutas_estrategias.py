"""Rutas de estrategias (`/liga`): catálogo, crear/editar, recetas, apuntarse, exclusiones,
«ver qué entraría hoy», «¿por qué no sale X?», buscador de empresas y la ficha pública.

Cada ruta corre como el usuario (`db_usuario`): RLS decide qué ve y qué toca, así que el mismo
`SELECT`/`UPDATE` que deniega a un ajeno basta para las pruebas de IDOR. Lo que RLS le veta a
`authenticated` sin excepción (la foto, las notas de Jev, la caché de la pregunta) y lo que la BD
reserva al sistema (`liga.pruebas`) pasan por `estrategias.py`, que abre su propia sesión — nunca
`db_sistema` aquí (lo vigila `test_liga_puertas`)."""

from __future__ import annotations

import logging
import threading
import uuid
from contextvars import copy_context
from datetime import date, datetime
from decimal import Decimal
from types import SimpleNamespace
from typing import Annotated, Literal

from fastapi import APIRouter, Body, Depends, HTTPException, Path, Query, Response
from pydantic import BaseModel, Field, SerializeAsAny
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.i18n import current_locale, translate
from app.liga import (
    acceso,
    actualizacion,
    cambios,
    casas_metodologia,
    catalogo_ampliado,
    estrategias,
    limites,
    nombres,
    rendimiento,
)
from app.liga import rutas_seguimiento as rs
from app.liga.auth import Identidad, puerta_jugador, require_jugador, require_usuario
from app.liga.db import db_usuario, turno_bd
from app.liga.ia import comun, moderacion, precios
from app.liga.ia import pregunta as ia_pregunta
from app.liga.models import Receta as RecetaModelo
from app.liga.motor.catalogo import RecetaNoValida
from app.liga.motor.mensajes import presentar, presentar_lista
from app.liga.motor.seleccion import diagnosticar, explicar, notas_en_cien, seleccionar
from app.liga.nombres_empresas import corto
from app.liga.preview_seleccion import PreviewSeleccionIn
from app.liga.procesos import datos, diario, omega
from app.liga.rutas_publicas import EscudoOut

router = APIRouter(tags=["liga-estrategias"])

# Un ticker en la URL: ninguno real pasa de 16 caracteres; así no se busca ni se registra basura.
Ticker = Annotated[str, Path(min_length=1, max_length=16)]

# Las expuestas y abusables si se piden sin freno: recorren la foto entera cada vez.
_LIMITE_PRUEBAS = acceso.LimiteFrecuencia(tope=20, ventana_s=60)
_LIMITE_BUSCAR = acceso.LimiteFrecuencia(tope=30, ventana_s=60)
_LIMITE_CALCULOS = acceso.LimiteFrecuencia(tope=30, ventana_s=60)
# Cada cambio de la ventana recalcula la cartera sobre la foto entera.
_LIMITE_CAMBIOS = acceso.LimiteFrecuencia(tope=20, ventana_s=60)
# Validación pública de borradores de receta por IP.
TOPE_VALIDAR_POR_MINUTO = 60
_limite_validar = acceso.limite_por_ip(TOPE_VALIDAR_POR_MINUTO, ventana_s=60)

_CAMPOS_ESTRATEGIA = estrategias.CAMPOS_ESTRATEGIA


# ---- Esquemas ------------------------------------------------------------------------------------


class EscudoIn(BaseModel):
    forma: Literal["circulo", "escudo", "hexagono"]
    dibujo: Literal["liso", "mitades", "diagonal", "franja"]
    color1: str = Field(pattern=r"^#[0-9A-Fa-f]{6}$")
    color2: str = Field(pattern=r"^#[0-9A-Fa-f]{6}$")
    iniciales: str | None = Field(default=None, pattern=r"^[A-ZÑ0-9]{1,2}$")


class EstrategiaCrear(BaseModel):
    nombre: str = Field(min_length=1, max_length=28)
    escudo: EscudoIn


class EstrategiaPatch(BaseModel):
    """Solo lo que edita el dueño desde la ficha: el estado va por `apuntar`/`desapuntar`, la
    receta por su propia ruta y `oculta` es cosa de moderación (la BD lo bloquea igualmente)."""

    nombre: str | None = Field(default=None, min_length=1, max_length=28)
    forma: Literal["circulo", "escudo", "hexagono"] | None = None
    dibujo: Literal["liso", "mitades", "diagonal", "franja"] | None = None
    color1: str | None = Field(default=None, pattern=r"^#[0-9A-Fa-f]{6}$")
    color2: str | None = Field(default=None, pattern=r"^#[0-9A-Fa-f]{6}$")
    iniciales: str | None = Field(default=None, pattern=r"^[A-ZÑ0-9]{1,2}$")
    visibilidad: Literal["privada", "publicada"] | None = None
    declara_posiciones: Literal["si", "no"] | None = None
    destacable: bool | None = None
    cada_dia_1: Literal["revisar", "mantener"] | None = None


class EstrategiaOut(BaseModel):
    id: str
    nombre: str
    escudo: EscudoOut
    visibilidad: str
    declara_posiciones: str | None
    destacable: bool
    estado: str
    cada_dia_1: str
    oculta: bool
    receta_id: int | None
    opta_premio: bool
    creada: datetime
    actualizada: datetime


class ReglaIn(BaseModel):
    clave: str = Field(max_length=40)
    params: dict = Field(default_factory=dict)


class RecetaIn(BaseModel):
    idea: str | None = Field(default=None, max_length=400)
    reglas: list[ReglaIn] = Field(default_factory=list, max_length=30)
    excluidas: list[Annotated[str, Field(max_length=16)]] = Field(default_factory=list,
                                                                  max_length=100)
    pregunta: str | None = Field(default=None, max_length=160)
    pesos: dict[str, int] = Field(max_length=10)
    n_empresas: int
    reparto: str = Field(max_length=20)
    max_por_sector: int


class RecetaOut(BaseModel):
    id: int
    idea: str | None
    reglas: list[dict]
    excluidas: list[str]
    catalogo_version: int
    pregunta: str | None
    pesos: dict[str, int]
    n_empresas: int
    reparto: str
    max_por_sector: int
    creada: datetime
    # Solo en la ficha: cómo se llaman las empresas que nombran las reglas.
    nombres: dict[str, str] | None = None


class ValidacionRecetaOut(BaseModel):
    valida: bool
    errores: list[str]
    catalogo_version: int


class CadaDia1In(BaseModel):
    opcion: Literal["revisar", "mantener"]


class EmpresaVentanaOut(BaseModel):
    ticker: str
    nombre: str | None
    sector: str | None
    peso: Decimal
    corto: str | None = None


class QuitadaOut(BaseModel):
    ticker: str
    nombre: str | None
    corto: str | None = None


class VentanaOut(BaseModel):
    """Formándose, formada y cambiable hasta `cierra` (la apertura), o preparando ese corte.
    `proxima`: la cartera de la semana que viene cuando estrena escaneo."""

    estrategia_id: uuid.UUID
    fase: Literal["formando", "cambios", "siguiente"]
    jornada_id: int
    cierra: datetime
    cartera: list[EmpresaVentanaOut] = Field(default_factory=list)
    quitadas: list[QuitadaOut] = Field(default_factory=list)
    quitadas_formacion: list[str] = Field(default_factory=list)
    proxima: list[EmpresaVentanaOut] | None = None
    # Por qué deja de entrar cada empresa que sale en `proxima`, en el idioma de quien mira.
    motivos: dict[str, str] = Field(default_factory=dict)


class EmpresaElegidaOut(BaseModel):
    ticker: str
    nombre: str | None
    sector: str | None
    peso: Decimal
    porque: str


class PruebaOut(BaseModel):
    id: str
    foto_id: int
    scan_run_id: int
    plan_b: bool
    catalogo_version: int
    evaluadas: int
    pasan: int
    elegidas: list[EmpresaElegidaOut]
    saltadas_por_sector: int
    sin_peso: int
    sin_notas: int
    sin_respuesta: int
    caja_pct: Decimal
    # Solo con `con_pregunta` (F6-B): cuántas de las candidatas venían de caché, cuántas se
    # evaluaron de nuevo y los créditos que se han cobrado por esta prueba.
    pregunta_desde_cache: int | None = None
    pregunta_nuevas: int | None = None
    creditos_cobrados: Decimal | None = None


class PruebaIn(BaseModel):
    con_pregunta: bool = False
    idempotencia: str | None = Field(default=None, min_length=8, max_length=80)


class ActualizarIn(PreviewSeleccionIn):
    """La receta de la vista previa y de qué estrategia sale: su pregunta puede ser gratis."""

    estrategia_id: uuid.UUID | None = None


class CostePreguntaOut(BaseModel):
    evaluadas: int
    en_cache: int
    faltan: int
    creditos: Decimal


class ReglaPorQueOut(BaseModel):
    detalle: str
    cumple: bool
    motivo: str | None


class CortePorQueOut(BaseModel):
    ticker: str
    nombre: str
    puesto: int
    nota: float | None
    peso: Decimal


class PorQueOut(BaseModel):
    ticker: str
    motivo: str
    estado: Literal["entra", "corte", "sector", "regla", "sin_dato", "quitada", "sin_peso",
                    "foto"]
    dia: date
    nombre: str
    puesto: int | None
    n: int
    nota: float | None
    peso: Decimal | None
    reglas: list[ReglaPorQueOut]
    ultima: CortePorQueOut | None


class EmpresaBusquedaOut(BaseModel):
    ticker: str
    nombre: str | None
    sector: str | None
    corto: str | None = None


class JornadaFichaOut(BaseModel):
    numero: int
    jornada_total: int
    rentabilidad: Decimal | None
    sp500: Decimal | None = None
    dia_base: date | None = None
    dia_fin: date | None = None


class PosicionOut(BaseModel):
    ticker: str
    nombre: str | None = None
    peso: Decimal | None = None
    entrada_dia: date | None = None


class PosicionHuecoOut(PosicionOut):
    """Un hueco de Omega: precio y rentabilidad desde su entrada."""
    numero: int | None = None
    entrada_precio: float | None = None
    salida_dia: date | None = None
    salida_precio: float | None = None
    precio: float | None = None
    retorno: float | None = None


class NotasEmpresaOut(BaseModel):
    """Las 4 notas de una empresa sobre 100 (como la nota final y Crear),
    con su jornada y el día de la foto."""
    ticker: str
    jornada: int
    jornada_total: int
    dia: date
    notas: dict[str, int] | None


class FichaOut(BaseModel):
    id: str
    nombre: str
    escudo: EscudoOut
    casa: Literal["alpha", "omega", "lambda"] | None
    autor: str | None
    estado: str
    visibilidad: str
    es_dueno: bool
    jornadas: list[JornadaFichaOut]
    receta: RecetaOut | None
    posiciones: list[SerializeAsAny[PosicionOut]]
    rendimiento: dict | None = None
    mercado: dict | None = None
    casa_metodologia: dict | None = None   # solo equipos de la casa; sin pasos si no es en directo
    cada_dia_1: str | None = None   # solo si la receta es visible para quien mira


class DiaFichaOut(BaseModel):
    d: list[str] = []
    t: list[str] = []
    e: list[str] = []
    s: list[str] = []


# ---- Ayudas de conversión ------------------------------------------------------------------------


def _a_salida(f) -> EstrategiaOut:  # noqa: ANN001
    return EstrategiaOut(
        id=str(f.id), nombre=f.nombre,
        escudo=EscudoOut(forma=f.forma, dibujo=f.dibujo, color1=f.color1, color2=f.color2,
                         iniciales=f.iniciales),
        visibilidad=f.visibilidad, declara_posiciones=f.declara_posiciones,
        destacable=f.destacable, estado=f.estado, cada_dia_1=f.cada_dia_1, oculta=f.oculta,
        receta_id=f.receta_id, opta_premio=f.opta_premio, creada=f.creada,
        actualizada=f.actualizada)


def _receta_out(r) -> RecetaOut:  # noqa: ANN001
    return RecetaOut(**estrategias.receta_salida(r))


# ---- Catálogo (público) -----------------------------------------------------------------------


@router.get("/catalogo")
def catalogo(ampliado: bool = False, estilos_nuevos: bool = False) -> dict:
    """Con `ampliado` (la app), cada regla trae su frase y salen también las de la BD.
    `estilos_nuevos` lo piden los clientes que ya traen los textos de todos los estilos."""
    from app.i18n import current_locale, present_catalog
    base = estrategias.catalogo_payload(estilos_nuevos)
    if ampliado:
        return catalogo_ampliado.payload(base, current_locale.get(),
                                         estrategias.nombres_de_la_foto(
                                             catalogo_ampliado.tickers_de_listas()))
    return present_catalog(base, current_locale.get())


@router.post("/catalogo/validar", response_model=ValidacionRecetaOut,
             dependencies=[Depends(_limite_validar)])
def validar_receta_catalogo(body: RecetaIn) -> ValidacionRecetaOut:
    """Comprueba si una receta es válida según el catálogo actual, sin guardarla."""
    receta, errores = estrategias.comprobar_entrada(
        body.idea, [r.model_dump() for r in body.reglas], body.excluidas, body.pregunta,
        body.pesos, body.n_empresas, body.reparto, body.max_por_sector)
    return ValidacionRecetaOut(
        valida=not errores, errores=errores, catalogo_version=receta.catalogo_version)


@router.get("/catalogo/mercado")
def catalogo_mercado(ampliado: bool = False,
                     ident: Identidad = Depends(require_jugador)) -> dict:
    from app.liga.mercado_stats import mercado
    return mercado(ampliado)


# ---- Estrategias ------------------------------------------------------------------------------


@router.get("/estrategias", response_model=list[EstrategiaOut])
def mis_estrategias(db: Session = Depends(db_usuario)) -> list[EstrategiaOut]:
    filas = db.execute(text(f"""
        select {_CAMPOS_ESTRATEGIA},
               b.revision as b_revision, b.contenido as b_contenido,
               b.actualizado as b_actualizado
        from liga.estrategias
        left join liga.borradores b on b.usuario_id = (select auth.uid()) and b.clave = 'nueva'
        where dueno_id = (select auth.uid()) and tipo = 'usuario'
        order by creada desc
    """)).all()
    # El borrador va en la misma lectura: la pantalla de Mias lo recuerda en la sesion.
    if filas and isinstance(getattr(db, "info", None), dict):
        f0 = filas[0]
        db.info["_borrador_nueva"] = ({"revision": f0.b_revision,
                                       "contenido": f0.b_contenido,
                                       "actualizado": f0.b_actualizado}
                                      if f0.b_revision is not None else None)
    return [_a_salida(f) for f in filas]


def _ids_mi_ventana(db: Session):  # noqa: ANN001, ANN202
    """Las estrategias propias en juego o apuntadas, que son las que pueden tener ventana."""
    return db.execute(text("""
        select id from liga.estrategias
        where dueno_id = (select auth.uid()) and tipo = 'usuario'
          and estado in ('apuntada', 'jugando')
        order by creada
    """)).scalars().all()


def _ventanas_de(db: Session, ids):  # noqa: ANN001, ANN202
    """La parte de usuario de la ventana, sin soltar la conexión: la pantalla la llama junto a
    sus demás lecturas y cierra el detalle cuando ya no necesita la sesión."""
    return cambios.ventanas_de(db, ids)


def _ventana_usuario(db: Session):  # noqa: ANN001, ANN202
    """Los ids propios en juego y sus ventanas ya leídas con la sesión de usuario."""
    ids = _ids_mi_ventana(db)
    return ids, _ventanas_de(db, ids)


def _cerrar_ventana(db: Session, ids, ventanas) -> list[VentanaOut]:  # noqa: ANN001
    """El detalle de unas ventanas ya leídas: suelta la conexión de usuario si sigue abierta
    (tras el rollback es un no-op) y lee foto y posiciones como sistema."""
    con_ventana = [ventanas[str(i)] for i in ids if str(i) in ventanas]
    rs._liberar_conexion(db)
    detalles = cambios.detalles_de(
        [v for v in con_ventana if v.fase != cambios.FASE_FORMANDO])
    salida = []
    for estrategia_id in ids:
        v = ventanas.get(str(estrategia_id))
        if v is None:
            continue
        extra = detalles[str(estrategia_id)] if v.fase != cambios.FASE_FORMANDO else {}
        salida.append(VentanaOut(estrategia_id=estrategia_id, fase=v.fase, jornada_id=v.jornada_id,
                                 cierra=v.cierra, **extra))
    return salida


def _mi_ventana(db: Session, ids) -> list[VentanaOut]:  # noqa: ANN001
    """La ventana de unas estrategias ya conocidas: la pantalla de Mías ya las leyó arriba."""
    return _cerrar_ventana(db, ids, _ventanas_de(db, ids))


@router.get("/estrategias/ventana", response_model=list[VentanaOut])
def mi_ventana(db: Session = Depends(db_usuario)) -> list[VentanaOut]:
    """Las estrategias mías con su ventana: formándose, cambiables hasta que abre la semana
    o preparando el siguiente corte."""
    return _mi_ventana(db, _ids_mi_ventana(db))


@router.post("/estrategias", response_model=EstrategiaOut, status_code=201)
def crear_estrategia(body: EstrategiaCrear,
                     db: Session = Depends(db_usuario)) -> EstrategiaOut:
    fila = estrategias.crear_estrategia_bd(
        db, body.nombre, body.escudo.forma, body.escudo.dibujo,
        body.escudo.color1, body.escudo.color2, body.escudo.iniciales,
    )
    return _a_salida(fila)


@router.get("/estrategias/{id}", response_model=EstrategiaOut)
def ver_estrategia(id: uuid.UUID, db: Session = Depends(db_usuario)) -> EstrategiaOut:
    fila = db.execute(text(f"select {_CAMPOS_ESTRATEGIA} from liga.estrategias where id = :i"),
                      {"i": id}).one_or_none()
    if fila is None:
        raise HTTPException(404, "No existe esa estrategia.")
    return _a_salida(fila)


def _con_receta(db: Session, id: uuid.UUID):  # noqa: ANN001, ANN202
    """La estrategia del dueño con su receta vigente en una sola lectura, para el editor.
    RLS manda como en `ver_estrategia`, y el filtro de dueño deja fuera hasta lo publicado
    ajeno: sin fila no hay editor (404)."""
    fila = db.execute(text("""
        select e.id, e.nombre, e.forma, e.dibujo, e.color1, e.color2, e.iniciales,
               e.visibilidad, e.declara_posiciones, e.destacable, e.estado, e.cada_dia_1,
               e.oculta, e.receta_id, e.opta_premio, e.creada, e.actualizada,
               r.id as r_id, r.idea as r_idea, r.reglas as r_reglas,
               r.excluidas as r_excluidas, r.catalogo_version as r_catalogo_version,
               r.pregunta as r_pregunta, r.peso_negocio as r_peso_negocio,
               r.peso_precio as r_peso_precio, r.peso_deuda as r_peso_deuda,
               r.peso_pronto as r_peso_pronto, r.peso_pregunta as r_peso_pregunta,
               r.n_empresas as r_n_empresas, r.reparto as r_reparto,
               r.max_por_sector as r_max_por_sector, r.creada as r_creada
        from liga.estrategias e
        left join liga.recetas r on r.id = e.receta_id
        where e.id = :i and e.dueno_id = (select auth.uid())
    """), {"i": id}).mappings().one_or_none()
    if fila is None:
        raise HTTPException(404, "No existe esa estrategia.")
    f = SimpleNamespace(**{k: fila[k] for k in fila.keys() if not k.startswith("r_")})
    receta = None
    if fila["r_id"] is not None:
        rf = SimpleNamespace(**{k[2:]: fila[k] for k in fila.keys() if k.startswith("r_")})
        receta = _receta_out(rf)
    return _a_salida(f), receta


@router.patch("/estrategias/{id}", response_model=EstrategiaOut)
def actualizar_estrategia(id: uuid.UUID, body: EstrategiaPatch,
                          db: Session = Depends(db_usuario)) -> EstrategiaOut:
    cambios = body.model_dump(exclude_unset=True)
    if not cambios:
        raise HTTPException(422, "No hay ningún cambio que guardar.")
    if "nombre" in cambios:
        cambios["nombre"] = nombres.validar_nombre(cambios["nombre"])
    set_sql = ", ".join(f"{c} = :{c}" for c in cambios)
    try:
        with db.begin_nested():
            fila = db.execute(text(f"""
                update liga.estrategias set {set_sql} where id = :id
                returning {_CAMPOS_ESTRATEGIA}
            """), {**cambios, "id": id}).one_or_none()
    except DBAPIError as e:
        raise estrategias.mapear_error(e) from e
    if fila is None:
        raise HTTPException(404, "No existe esa estrategia.")
    if "nombre" in cambios:
        moderacion.evaluar_lista(cambios["nombre"])
    if cambios.keys() & {"nombre", "forma", "dibujo", "color1", "color2", "iniciales",
                         "visibilidad"}:
        # Nombre, escudo y visibilidad salen en clasificación, portada y ficha sin esperar.
        from app.liga.rutas_publicas import marcar_olvido, olvidar_todo

        marcar_olvido(db)
        olvidar_todo()
    return _a_salida(fila)


@router.delete("/estrategias/{id}", status_code=204, response_class=Response)
def borrar_estrategia(id: uuid.UUID, db: Session = Depends(db_usuario)) -> Response:
    fila = db.execute(text("select estado from liga.estrategias where id = :i"),
                      {"i": id}).one_or_none()
    if fila is None:
        raise HTTPException(404, "No existe esa estrategia.")
    if fila.estado != "borrador":
        raise HTTPException(409, "Solo puedes borrar un borrador.")
    try:
        with db.begin_nested():
            db.execute(text("delete from liga.estrategias where id = :i"), {"i": id})
    except DBAPIError as e:
        raise estrategias.mapear_error(e) from e
    from app.liga.rutas_publicas import marcar_olvido, olvidar_todo

    marcar_olvido(db)
    olvidar_todo()
    return Response(status_code=204)


# ---- Receta (versión inmutable) ------------------------------------------------------------------


@router.post("/estrategias/{id}/receta", response_model=RecetaOut, status_code=201)
def crear_receta(id: uuid.UUID, body: RecetaIn,
                 ident: Identidad = Depends(require_usuario),
                 db: Session = Depends(db_usuario)) -> RecetaOut:
    v = cambios.ventana_de(db, id)
    if v is not None and v.fase == cambios.FASE_FORMANDO:
        raise HTTPException(409, translate("liga_changes_forming"))
    if v is not None and v.fase == cambios.FASE_CAMBIOS:
        if not _LIMITE_CAMBIOS.permitido(ident.uid):
            raise HTTPException(429, translate("liga_changes_too_fast"))
        # Validar sin escribir y soltar la conexión de usuario antes de la IA y la transacción.
        pregunta_limpia = (body.pregunta or "").strip() or None
        valida = estrategias.validar_entrada(
            body.idea, [r.model_dump() for r in body.reglas], body.excluidas, pregunta_limpia,
            body.pesos, body.n_empresas, body.reparto, body.max_por_sector)
        if pregunta_limpia:
            moderacion.evaluar_lista(pregunta_limpia)
        existe = db.execute(text("select 1 from liga.estrategias where id = :id"),
                            {"id": id}).first()
        if existe is None:
            raise HTTPException(404, "No existe esa estrategia.")
        nueva_receta = {
            "idea": body.idea, "reglas": valida.reglas, "excluidas": list(valida.excluidas),
            "catalogo_version": valida.catalogo_version, "pregunta": pregunta_limpia,
            "pesos": valida.pesos, "n_empresas": valida.n_empresas,
            "reparto": valida.reparto, "max_por_sector": valida.max_por_sector,
        }
        rs._liberar_conexion(db)
        salida = cambios.reconstruir(
            ident.uid, id, None, nueva_receta=nueva_receta, guardar_si_cerrada=True)
        return RecetaOut(**salida)
    nueva = estrategias.crear_receta_bd(
        db, id, body.idea, [r.model_dump() for r in body.reglas], body.excluidas, body.pregunta,
        body.pesos, body.n_empresas, body.reparto, body.max_por_sector,
    )
    # La ficha enseña la receta vigente: su copia deja de valer al crear la siguiente versión.
    from app.liga.rutas_publicas import marcar_olvido, olvidar_todo

    marcar_olvido(db)
    olvidar_todo()
    return _receta_out(nueva)


# ---- Apuntarse / cada día 1 ----------------------------------------------------------------------


def _cambiar_estado(db: Session, id: uuid.UUID, estado: str) -> EstrategiaOut:  # noqa: A002
    try:
        with db.begin_nested():
            fila = db.execute(text(f"""
                update liga.estrategias set estado = :estado where id = :id
                returning {_CAMPOS_ESTRATEGIA}
            """), {"estado": estado, "id": id}).one_or_none()
    except DBAPIError as e:
        raise estrategias.mapear_error(e) from e
    if fila is None:
        raise HTTPException(404, "No existe esa estrategia.")
    return _a_salida(fila)


@router.post("/estrategias/{id}/apuntar", response_model=EstrategiaOut)
def apuntar(id: uuid.UUID, ident: Identidad = Depends(require_usuario),
            db: Session = Depends(db_usuario)) -> EstrategiaOut:
    if cambios.hay_formada_en_ventana(db):
        # Entrar en la jornada ya formada pide recalcular (y quizá IA): no insistir en ráfaga.
        if not _LIMITE_CAMBIOS.permitido(ident.uid):
            raise HTTPException(429, translate("liga_changes_too_fast"))
        rs._liberar_conexion(db)
        tarde = cambios.apuntar(ident.uid, id)
        if tarde is not None:
            return _a_salida(tarde)
    salida = _cambiar_estado(db, id, "apuntada")
    # Apuntada entra en la próxima jornada: clasificación, portada y ficha se olvidan.
    from app.liga.rutas_publicas import marcar_olvido, olvidar_todo

    marcar_olvido(db)
    olvidar_todo()
    return salida


@router.post("/estrategias/{id}/desapuntar", response_model=EstrategiaOut)
def desapuntar(id: uuid.UUID, db: Session = Depends(db_usuario)) -> EstrategiaOut:
    salida = _cambiar_estado(db, id, "borrador")
    # Desapuntada deja la próxima jornada: clasificación, portada y ficha se olvidan.
    from app.liga.rutas_publicas import marcar_olvido, olvidar_todo

    marcar_olvido(db)
    olvidar_todo()
    return salida


@router.post("/estrategias/{id}/premio", response_model=list[EstrategiaOut])
def optar_al_premio(id: uuid.UUID, db: Session = Depends(db_usuario)) -> list[EstrategiaOut]:
    """Esta es la estrategia de la cuenta que opta al premio. Cuenta desde la próxima jornada que
    se forme; las ya formadas conservan la que optaba."""
    try:
        with db.begin_nested():
            db.execute(text("select liga.designar_premio(:i)"), {"i": id})
    except DBAPIError as e:
        raise estrategias.mapear_error(e) from e
    return mis_estrategias(db)


@router.post("/estrategias/{id}/cada-dia-1", response_model=EstrategiaOut)
def cada_dia_1(id: uuid.UUID, body: CadaDia1In, ident: Identidad = Depends(require_usuario),
               db: Session = Depends(db_usuario)) -> EstrategiaOut:
    v = cambios.ventana_de(db, id)
    if v is not None and v.fase == cambios.FASE_FORMANDO:
        raise HTTPException(409, translate("liga_changes_forming"))
    if v is not None and v.fase == cambios.FASE_CAMBIOS:
        if not _LIMITE_CAMBIOS.permitido(ident.uid):
            raise HTTPException(429, translate("liga_changes_too_fast"))
        # En la ventana esta opción cambia qué cartera sale: se rehace en la misma operación.
        existe = db.execute(text("select 1 from liga.estrategias where id = :id"),
                            {"id": id}).first()
        if existe is None:
            raise HTTPException(404, "No existe esa estrategia.")
        rs._liberar_conexion(db)
        cambios.reconstruir(
            ident.uid, id, None, cada_dia_1=body.opcion, guardar_si_cerrada=True)
        fila = db.execute(text(f"select {_CAMPOS_ESTRATEGIA} from liga.estrategias "
                               "where id = :id"), {"id": id}).one_or_none()
        return _a_salida(fila)
    # Sin ventana: cambia la opción y ya se aplicará en la próxima formación.
    try:
        with db.begin_nested():
            fila = db.execute(text(f"""
                update liga.estrategias set cada_dia_1 = :opcion where id = :id
                returning {_CAMPOS_ESTRATEGIA}
            """), {"opcion": body.opcion, "id": id}).one_or_none()
    except DBAPIError as e:
        raise estrategias.mapear_error(e) from e
    if fila is None:
        raise HTTPException(404, "No existe esa estrategia.")
    return _a_salida(fila)


# ---- Exclusiones («Quitar») ----------------------------------------------------------------------


def _ticker(t: str) -> str:
    t = t.strip().upper()
    if not t or len(t) > 16:
        raise HTTPException(422, "Ese ticker no es válido.")
    return t


def _cambio_en_ventana(db: Session, ident: Identidad, id: uuid.UUID, ticker: str,
                       quitar: bool) -> RecetaOut | None:
    """Si la estrategia tiene ventana, el cambio va por ella: rehace la cartera formada hasta
    que abre la semana o prepara el siguiente corte. Si no, None."""
    v = cambios.ventana_de(db, id)
    if v is None:
        return None
    if v.fase == cambios.FASE_FORMANDO:
        raise HTTPException(409, translate("liga_changes_forming"))
    if not _LIMITE_CAMBIOS.permitido(ident.uid):
        raise HTTPException(429, translate("liga_changes_too_fast"))
    return RecetaOut(**cambios.aplicar(ident.uid, id, ticker, quitar))


@router.post("/estrategias/{id}/formacion/volver", response_model=RecetaOut)
def volver_a_la_formacion(id: uuid.UUID, ident: Identidad = Depends(require_usuario)) -> RecetaOut:
    """Deshace lo cambiado en la ventana: la cartera vuelve a como salió de la formación."""
    if not _LIMITE_CAMBIOS.permitido(ident.uid):
        raise HTTPException(429, translate("liga_changes_too_fast"))
    return RecetaOut(**cambios.volver_a_la_formacion(ident.uid, id))


@router.post("/estrategias/{id}/exclusiones/{ticker}", response_model=RecetaOut)
def excluir(id: uuid.UUID, ticker: Ticker, ident: Identidad = Depends(require_usuario),
            db: Session = Depends(db_usuario)) -> RecetaOut:
    t = _ticker(ticker)
    if (en_ventana := _cambio_en_ventana(db, ident, id, t, quitar=True)) is not None:
        return en_ventana
    try:
        with db.begin_nested():
            r = estrategias.nueva_version_excluidas(db, id, t, quitar=False)
    except DBAPIError as e:
        raise estrategias.mapear_error(e) from e
    return _receta_out(r)


@router.delete("/estrategias/{id}/exclusiones/{ticker}", response_model=RecetaOut)
def quitar_exclusion(id: uuid.UUID, ticker: Ticker, ident: Identidad = Depends(require_usuario),
                     db: Session = Depends(db_usuario)) -> RecetaOut:
    t = _ticker(ticker)
    if (en_ventana := _cambio_en_ventana(db, ident, id, t, quitar=False)) is not None:
        return en_ventana
    try:
        with db.begin_nested():
            r = estrategias.nueva_version_excluidas(db, id, t, quitar=True)
    except DBAPIError as e:
        raise estrategias.mapear_error(e) from e
    return _receta_out(r)


# ---- «Ver qué entraría hoy» y su histórico -------------------------------------------------------


def _receta_de(db: Session, estrategia_id: uuid.UUID, dueno: str | None = None) -> RecetaModelo:
    fila = db.execute(text("select receta_id, dueno_id::text as dueno from liga.estrategias "
                           "where id = :e"), {"e": estrategia_id}).one_or_none()
    # Un Pro ve recetas publicadas ajenas, pero las pruebas quedan a nombre de quien las lanza.
    if fila is None or (dueno is not None and fila.dueno != dueno):
        raise HTTPException(404, "No existe esa estrategia.")
    if fila.receta_id is None:
        raise HTTPException(409, "Todavía no has guardado ninguna receta.")
    receta = db.get(RecetaModelo, fila.receta_id)
    if receta is None:
        raise HTTPException(404, "No existe esa receta.")
    return receta


def _exigir_calculo_disponible(uid: str) -> None:
    """Cada una de estas rutas recorre la foto entera (miles de empresas): acotadas por usuario."""
    if not _LIMITE_CALCULOS.permitido(uid):
        raise HTTPException(429, "Demasiadas consultas seguidas. Espera un poco.")


def _seleccionar_con(ctx: estrategias.Contexto, receta: RecetaModelo):  # noqa: ANN202
    respuestas = estrategias.respuestas_sistema(receta.pregunta, ctx.foto_id)
    try:
        return seleccionar(list(ctx.empresas), datos.receta_motor(receta), ctx.notas, respuestas)
    except RecetaNoValida as e:
        raise HTTPException(422, presentar_lista(e.errores, current_locale.get())) from e


@router.post("/estrategias/{id}/pruebas", response_model=PruebaOut,
             dependencies=[Depends(acceso.ocupar_ia)])
def probar(id: uuid.UUID, body: PruebaIn | None = Body(default=None),
          ident: Identidad = Depends(require_usuario),
          db: Session = Depends(db_usuario)) -> PruebaOut:
    if not _LIMITE_PRUEBAS.permitido(ident.uid):
        raise HTTPException(429, "Demasiadas pruebas seguidas. Espera un poco.")
    limites.exigir_prueba_disponible(ident.uid)
    receta = _receta_de(db, id, dueno=ident.uid)
    ctx = estrategias.foto_y_notas_actuales()

    con_pregunta = bool(body and body.con_pregunta and receta.pregunta)
    resultado_pregunta = None
    creditos_reservados = None
    creditos_cobrados = None
    clave = None
    if con_pregunta:
        if not body.idempotencia:
            raise HTTPException(422, "Falta la clave de idempotencia.")
        candidatas = estrategias.candidatas_pregunta_de(ctx, receta)
        creditos_reservados = precios.precio_pregunta(len(candidatas))
        # Atada a receta y foto: la misma clave con otra pregunta u otra foto es un gasto nuevo,
        # no un reintento (si no, reutilizar la clave lanzaría las llamadas sin reservar ni cobrar).
        clave = comun.clave_cobro("pregunta", body.idempotencia, receta.id, ctx.foto_id)
        comun.reservar_creditos(ident.uid, creditos_reservados, f"reserva:{clave}")

    # TODO lo que puede fallar entre reservar y liquidar va en el mismo `try`: si `_seleccionar_
    # con` o `crear_prueba_sistema` lanzan DESPUÉS de responder la pregunta, antes solo se
    # devolvía la reserva si fallaba `responder_pendientes` -- el resto de la reserva se quedaba
    # descontada para siempre sin liquidación ni devolución (hallazgo crítico de dinero #1).
    try:
        if con_pregunta:
            resultado_pregunta = ia_pregunta.responder_pendientes(
                pregunta=receta.pregunta, foto_id=ctx.foto_id,
                empresas={e.ticker: e for e in ctx.empresas}, candidatas=candidatas,
                usuario_id=ident.uid)
        seleccion = _seleccionar_con(ctx, receta)
        prueba_id = estrategias.crear_prueba_sistema(ident.uid, receta.id, ctx.foto_id,
                                                     len(seleccion.filas), ctx.scan_run_id)
    except Exception:
        if con_pregunta:
            comun.devolver_reserva(ident.uid, creditos_reservados, clave)
        raise

    if con_pregunta:
        # Se cobra solo lo que de verdad se entregó (caché + nuevas resueltas), no el precio
        # entero si el proveedor falló para todas las candidatas que faltaban (hallazgo #4).
        entregadas = len(resultado_pregunta.respuestas)
        creditos_cobrados = precios.precio_pregunta(entregadas) if entregadas else Decimal(0)
        if creditos_cobrados > 0:
            comun.liquidar_creditos(ident.uid, creditos_reservados, creditos_cobrados, "prueba",
                                    clave, prueba_id=prueba_id)
        else:
            # `creditos_movimientos.importe` no admite 0 (check `<> 0`): sin nada entregado no
            # hay cobro que liquidar, solo se devuelve la reserva entera.
            comun.devolver_reserva(ident.uid, creditos_reservados, clave)

    salida = estrategias.resultado_prueba(prueba_id, ctx, seleccion, receta)
    if resultado_pregunta is not None:
        salida["pregunta_desde_cache"] = resultado_pregunta.desde_cache
        salida["pregunta_nuevas"] = resultado_pregunta.nuevas
        salida["creditos_cobrados"] = creditos_cobrados
    return PruebaOut(**salida)


@router.get("/estrategias/{id}/pruebas/coste", response_model=CostePreguntaOut)
def coste_prueba(id: uuid.UUID, ident: Identidad = Depends(require_usuario),
                 db: Session = Depends(db_usuario)) -> CostePreguntaOut:
    """Cuántas respuestas faltan en caché y el precio en créditos de «Probar con tu pregunta»."""
    _exigir_calculo_disponible(ident.uid)
    receta = _receta_de(db, id, dueno=ident.uid)
    if not receta.pregunta:
        return CostePreguntaOut(evaluadas=0, en_cache=0, faltan=0, creditos=Decimal(0))
    ctx = estrategias.foto_y_notas_actuales()
    candidatas = estrategias.candidatas_pregunta_de(ctx, receta)
    return CostePreguntaOut(**ia_pregunta.coste_pendiente(
        pregunta=receta.pregunta, foto_id=ctx.foto_id, candidatas=candidatas))


@router.get("/pruebas/{id}", response_model=PruebaOut)
def ver_prueba(id: uuid.UUID, ident: Identidad = Depends(require_usuario),
              db: Session = Depends(db_usuario)) -> PruebaOut:
    _exigir_calculo_disponible(ident.uid)
    fila = db.execute(text("select id, receta_id, foto_id from liga.pruebas where id = :i"),
                      {"i": id}).one_or_none()
    if fila is None:
        raise HTTPException(404, "No existe esa prueba.")
    receta = db.get(RecetaModelo, fila.receta_id)
    if receta is None:
        raise HTTPException(404, "No existe la receta de esa prueba.")
    ctx = estrategias.foto_y_notas_de(fila.foto_id)
    seleccion = _seleccionar_con(ctx, receta)
    return PruebaOut(**estrategias.resultado_prueba(fila.id, ctx, seleccion, receta))


# ---- «¿Por qué no sale X?» --------------------------------------------------------------------


@router.get("/estrategias/{id}/por-que/{ticker}", response_model=PorQueOut)
def por_que(id: uuid.UUID, ticker: Ticker, ident: Identidad = Depends(require_usuario),
            db: Session = Depends(db_usuario)) -> PorQueOut:
    _exigir_calculo_disponible(ident.uid)
    t = _ticker(ticker)
    receta = _receta_de(db, id, dueno=ident.uid)
    ctx = estrategias.contexto_de_referencia()
    seleccion = _seleccionar_con(ctx, receta)
    motor = datos.receta_motor(receta)
    d = diagnosticar(t, seleccion, motor)
    idioma = current_locale.get()
    return PorQueOut(
        ticker=t, motivo=presentar(explicar(t, seleccion, motor), idioma), estado=d.estado,
        dia=estrategias.dia_de_foto(ctx.foto_id), nombre=corto(t, d.nombre), puesto=d.puesto,
        n=d.n, nota=d.nota, peso=d.peso,
        reglas=[ReglaPorQueOut(
            detalle=" · ".join(presentar(x, idioma) for x in r.detalle), cumple=r.cumple,
            motivo=None if r.motivo is None else presentar(r.motivo, idioma)) for r in d.reglas],
        ultima=None if d.ultima is None else CortePorQueOut(
            ticker=d.ultima.ticker, nombre=corto(d.ultima.ticker, d.ultima.nombre),
            puesto=d.ultima.puesto, nota=d.ultima.nota, peso=d.ultima.peso))


# ---- Buscador del universo ----------------------------------------------------------------------


@router.get("/universo/buscar", response_model=list[EmpresaBusquedaOut])
def buscar(q: str = Query(min_length=1, max_length=60),
          ident: Identidad = Depends(require_usuario)) -> list[dict]:
    if not _LIMITE_BUSCAR.permitido(ident.uid):
        raise HTTPException(429, "Demasiadas búsquedas seguidas. Espera un poco.")
    return estrategias.buscar_universo(q)


def _es_pro(db: Session) -> bool:
    """Si quien mira es Pro, leído una sola vez por sesión: dia y ficha lo preguntan en la misma
    peticion de pantalla y la respuesta no cambia dentro de su transaccion."""
    info = db.info if isinstance(getattr(db, "info", None), dict) else None
    if info is not None and "es_pro" in info:
        return bool(info["es_pro"])
    pro = bool(db.execute(text("select liga.es_pro()")).scalar())
    if info is not None:
        info["es_pro"] = pro
    return pro


# ---- Ficha (proyección según quién mira) ---------------------------------------------------------


def _recalcular_ficha(ident: Identidad, estrategia_id: str, solo_cerradas: bool,
                      clave: tuple) -> None:
    """Recalcula la ficha vencida con la sesión del propio usuario, ya sin pedirla nadie. La clave
    viene construida en la petición: este hilo no hereda su idioma y sin ella guardaría la copia
    bajo la clave española y nunca liberaría la inglesa."""
    try:
        from app.liga.db import sesion_como

        with sesion_como(ident) as db:
            base = rendimiento.tickers_ficha(db, estrategia_id, solo_cerradas=solo_cerradas)
            if base is None:
                rendimiento.datos_ficha(db, estrategia_id, usuario_id=ident.uid,
                                        solo_cerradas=solo_cerradas,
                                        clave_cache_forzada=clave)
            else:
                versiones = rendimiento._versiones_quitadas(db, estrategia_id, ident.uid)
                db.rollback()
                rendimiento.datos_ficha(db, estrategia_id, usuario_id=ident.uid,
                                        solo_cerradas=solo_cerradas,
                                        base_precargada=base[2], versiones_quitadas=versiones,
                                        clave_cache_forzada=clave)
    except Exception:
        logging.getLogger(__name__).exception("No se pudo recalcular la ficha en segundo plano")
    finally:
        rendimiento.ficha_liberar_recalculo(clave)


@router.get("/fichas/{id}", response_model=FichaOut)
def ficha(id: uuid.UUID, ident: Identidad = Depends(require_usuario),
         db: Session = Depends(db_usuario)) -> FichaOut:
    return _ficha_interna(id, ident, db)[0]


def _ficha_completa(id: uuid.UUID, ident: Identidad, db: Session):  # noqa: ANN001, ANN202
    """La ficha con lo ya leído en ella (fila, base y Pro) para compartirla en una pantalla."""
    return _ficha_interna(id, ident, db)


def _forms_desde_filas(filas, f, uid: str):  # noqa: ANN001, ANN202
    """Las dos ultimas formaciones de la ficha, con sus recetas de inscripcion ya leidas: es la
    misma lista que `evidencia_formacion_ficha` busca como sistema, sin otra consulta."""
    if f.tipo != "usuario":
        return [], {}
    candidatas = [r for r in filas
                  if r["insc_estado"] in ("formada", "cerrada")
                  and r["estado_jornada"] in ("formada", "cerrada")
                  and (r["dueno"] == uid
                       or (r["visibilidad"] == "publicada" and not r["oculta"]))]
    candidatas.sort(key=lambda r: (r["dia_base"], r["jornada_id"], r["inscripcion_id"]),
                    reverse=True)
    forms = []
    recetas = {}
    for r in candidatas[:2]:
        forms.append({
            "inscripcion_id": r["inscripcion_id"], "jornada_id": r["jornada_id"],
            "receta_id": r["insc_receta_id"], "n_pasan": r["n_pasan"],
            "estado": r["insc_estado"], "numero": r["numero"],
            "jornada_total": r["jornada_total"], "dia_base": r["dia_base"],
            "dia_fin": r["dia_fin"], "estado_jornada": r["estado_jornada"],
            "foto_id": r["foto_id"], "scan_run_id": r["scan_run_id"],
            "receta_vigente_id": f.receta_id})
        if r.get("ri_id") is not None:
            recetas[r["ri_id"]] = SimpleNamespace(
                **{k[3:]: r[k] for k in r.keys() if k.startswith("ri_")})
    return forms, recetas


def _ficha_interna(id: uuid.UUID, ident: Identidad, db: Session):  # noqa: ANN001, ANN202
    # Una consulta para la estrategia y sus jornadas: antes iban dos seguidas con lo mismo.
    filas_ficha = db.execute(text("""
        select e.id::text as eid, e.nombre, e.forma, e.dibujo, e.color1, e.color2, e.iniciales,
               e.casa_clave, e.visibilidad, e.dueno_id::text as dueno, e.estado, e.receta_id,
               e.tipo, e.cada_dia_1, e.historial_desde, e.oculta, p.alias,
               j.id as jornada_id, j.numero, j.dia_base, j.dia_fin,
               j.estado as estado_jornada, j.foto_id,
               j.scan_run_id, j.sp_rentabilidad as sp500, t.n_jornadas as jornada_total,
               i.id as inscripcion_id, i.receta_id as insc_receta_id, i.n_pasan,
               i.estado as insc_estado, r.rentabilidad,
               rc.id as rc_id, rc.idea as rc_idea, rc.reglas as rc_reglas,
               rc.excluidas as rc_excluidas, rc.catalogo_version as rc_catalogo_version,
               rc.pregunta as rc_pregunta, rc.peso_negocio as rc_peso_negocio,
               rc.peso_precio as rc_peso_precio, rc.peso_deuda as rc_peso_deuda,
               rc.peso_pronto as rc_peso_pronto, rc.peso_pregunta as rc_peso_pregunta,
               rc.n_empresas as rc_n_empresas, rc.reparto as rc_reparto,
               rc.max_por_sector as rc_max_por_sector, rc.creada as rc_creada,
               ri.id as ri_id, ri.idea as ri_idea, ri.reglas as ri_reglas,
               ri.excluidas as ri_excluidas, ri.catalogo_version as ri_catalogo_version,
               ri.pregunta as ri_pregunta, ri.peso_negocio as ri_peso_negocio,
               ri.peso_precio as ri_peso_precio, ri.peso_deuda as ri_peso_deuda,
               ri.peso_pronto as ri_peso_pronto, ri.peso_pregunta as ri_peso_pregunta,
               ri.n_empresas as ri_n_empresas, ri.reparto as ri_reparto,
               ri.max_por_sector as ri_max_por_sector, ri.creada as ri_creada
        from liga.estrategias e
        left join liga.perfiles p on p.id = e.dueno_id
        left join liga.inscripciones i on i.estrategia_id = e.id
        left join liga.jornadas j on j.id = i.jornada_id
        left join liga.temporadas t on t.id = j.temporada_id
        left join liga.resultados r on r.inscripcion_id = i.id
        left join liga.recetas rc on rc.id = e.receta_id
        left join liga.recetas ri on ri.id = i.receta_id
        where e.id = :i
        order by j.dia_base, j.id
    """), {"i": id}).mappings().all()
    if not filas_ficha:
        raise HTTPException(404, "No existe esa estrategia.")
    _claves_f = ("eid", "nombre", "forma", "dibujo", "color1", "color2", "iniciales",
                 "casa_clave", "visibilidad", "dueno", "estado", "receta_id", "tipo",
                 "cada_dia_1", "alias")
    f = SimpleNamespace(**{k: filas_ficha[0][k] for k in _claves_f})
    # El corte de historial esconde jornadas de la lista y de la serie, pero la inscripción
    # reciente se buscaba sin ese filtro (así era antes de fundir las consultas): una estrategia
    # cuyo corte cae tras su última ronda sigue enseñando sus posiciones, como siempre.
    historial_desde = filas_ficha[0].get("historial_desde")
    jornadas = [SimpleNamespace(numero=r["numero"], jornada_total=r["jornada_total"],
                                rentabilidad=r["rentabilidad"], sp500=r["sp500"],
                                dia_base=r["dia_base"], dia_fin=r["dia_fin"])
                for r in filas_ficha if r["numero"] is not None
                and (historial_desde is None or r["dia_base"] >= historial_desde)]
    jornadas.sort(key=lambda j: j.numero)
    filas_jornada = [r for r in filas_ficha if r["inscripcion_id"] is not None]
    filas_hist = [r for r in filas_jornada
                  if historial_desde is None or r["dia_base"] >= historial_desde]
    receta_out = None
    nombradas: list[str] = []
    if f.receta_id is not None and filas_ficha[0].get("rc_id") is not None:
        # La receta vigente ya viene en la misma consulta, con su prefijo rc_.
        rf = SimpleNamespace(**{k[3:]: filas_ficha[0][k] for k in filas_ficha[0].keys()
                                 if k.startswith("rc_")})
        receta_out = _receta_out(rf)
        if receta_out is not None:
            # Los nombres se piden una sola vez, junto con los de las posiciones, más abajo.
            nombradas = sorted({t for r in receta_out.reglas
                                for t in (r.get("params") or {}).get("empresas", ())}
                               | set(receta_out.excluidas))
    pro = _es_pro(db)
    _vis = rs._visibilidad_desde_fila(f, ident.uid, pro)
    en_directo = _vis == "directo"
    con_retraso = _vis == "cerrado"   # sin Pro: al cerrar la jornada
    # La última inscripción y sus posiciones salen de las filas ya leídas y del lote de posiciones:
    # antes eran dos consultas más (y la base de la hoja repetía la de jornadas otra vez).
    estados_base = ["cerrada"] if con_retraso else ["formada", "cerrada"]

    def _fila_base(r) -> dict:  # noqa: ANN001
        return {"jornada_id": r["jornada_id"], "jornada_numero": r["numero"],
                "dia_base": r["dia_base"], "dia_fin": r["dia_fin"],
                "estado_jornada": r["estado_jornada"], "foto_id": r["foto_id"],
                "scan_run_id": r["scan_run_id"], "jornada_total": r["jornada_total"],
                "inscripcion_id": r["inscripcion_id"], "receta_id": r["insc_receta_id"],
                "n_pasan": r["n_pasan"], "insc_estado": r["insc_estado"]}

    base_rows = [_fila_base(r) for r in filas_hist if r["estado_jornada"] in estados_base]
    base_rows.sort(key=lambda r: (r["dia_base"], r["jornada_id"]))
    # Sin filtro de historial, como la consulta de la inscripción reciente de antes.
    candidatas = [_fila_base(r) for r in filas_jornada
                  if r["estado_jornada"] in estados_base
                  and r["insc_estado"] in ("formada", "cerrada", "sin_empresas")]
    ins = None
    elegida = None
    if candidatas:
        elegida = max(candidatas, key=lambda r: (r["dia_base"], r["jornada_id"],
                                                 r["inscripcion_id"]))
        ins = SimpleNamespace(id=elegida["inscripcion_id"], jornada_id=elegida["jornada_id"],
                              jornada_estado=elegida["estado_jornada"],
                              dia_base=elegida["dia_base"])
    base_ficha = None
    posiciones = []
    if f.casa_clave != "omega":
        base_ficha = rendimiento._base_desde(db, base_rows)
        if ins is not None:
            holdings_por_insc = {r["inscripcion_id"]: ronda[3]
                                 for r, ronda in zip(base_rows, base_ficha[1], strict=True)}
            if ins.id not in holdings_por_insc:
                # La reciente quedó tras el corte: sus posiciones se piden aparte, como antes.
                holdings_por_insc = {ins.id: rendimiento._base_desde(db, [elegida])[1][0][3]}
            posiciones = [SimpleNamespace(ticker=t, peso=w) for t, w in
                          sorted(holdings_por_insc[ins.id], key=lambda par: -par[1])]
    retorno = {
        "estado": "privado",
        "metodologia": translate("liga_rend_privado"),
        "oficial_hasta": None, "provisional_hasta": None, "incompleta": False,
        "serie": [], "metricas": None, "evidencia": None,
    }
    if (en_directo or con_retraso) and f.casa_clave != "omega":
        en_cache = rendimiento.ficha_en_cache(f.eid, con_retraso, ident.uid)
        if en_cache is not None:
            retorno = en_cache
        elif (obsoleta := rendimiento.ficha_obsoleta(
                clave_ficha := rendimiento.clave_ficha_actual(
                    f.eid, con_retraso, ident.uid))) is not None:
            # Vencida pero reciente: se sirve y un solo hilo recalcula con la sesión del usuario.
            retorno = obsoleta
            if rendimiento.ficha_reservar_recalculo(clave_ficha):
                # El hilo no hereda el idioma de la petición: se lanza dentro de su contexto.
                threading.Thread(target=copy_context().run,
                                 args=(_recalcular_ficha, ident, f.eid, con_retraso, clave_ficha),
                                 daemon=True, name="liga-recalculo-ficha").start()
        else:
            # SQL del usuario primero (versiones, ya con la base leída arriba); luego la conexión
            # vuelve al pool y el cálculo sigue con sesiones de sistema y la base precargada.
            versiones = (rendimiento._versiones_quitadas(db, f.eid, ident.uid)
                         if base_ficha and base_ficha[1] else None)
            forms_prec, recetas_prec = _forms_desde_filas(filas_ficha, f, ident.uid)
            rs._liberar_conexion(db)
            retorno = rendimiento.datos_ficha(
                db, f.eid, usuario_id=ident.uid, solo_cerradas=con_retraso,
                base_precargada=base_ficha, versiones_quitadas=versiones,
                forms_precargadas=forms_prec, recetas_precargadas=recetas_prec)
    if f.casa_clave == "omega" and (en_directo or con_retraso):
        cartera, retorno = omega.datos_ficha(f.eid, con_retraso)
        posiciones = [PosicionHuecoOut(**p) for p in cartera]
    mercado = None
    if ins is not None and ins.jornada_estado == "formada":
        vivo = diario.vivo(ins.jornada_id)
        if vivo:
            fila_viva = vivo["por_inscripcion"].get(ins.id, {})
            mercado = {"desde": ins.dia_base, "dia": vivo["dia"],
                       "consultado": vivo.get("actualizado"),
                       "en_vivo": vivo.get("en_vivo", False),
                       "rentabilidad": fila_viva.get("rentabilidad"), "sp500": vivo["sp"],
                       "diferencia": fila_viva.get("dif"),
                       "empresas": {p.ticker: vivo.get("por_ticker", {}).get(p.ticker)
                                    for p in posiciones}}
    if f.casa_clave == "omega":
        empresas = mercado["empresas"] if mercado else {}
        for p in posiciones:
            empresa = empresas.get(p.ticker) or {}
            p.precio = empresa.get("precio") if p.salida_dia is None else p.salida_precio
            p.retorno = omega.retorno_desde_entrada(p.entrada_precio, p.precio)
    # Una sola consulta de nombres para la receta y para las posiciones.
    oficiales = estrategias.nombres_de_la_foto(
        sorted(set(nombradas) | {p.ticker for p in posiciones}))
    if receta_out is not None:
        receta_out.nombres = {t: corto(t, oficiales.get(t)) for t in nombradas}
    cortos = {p.ticker: corto(p.ticker, oficiales.get(p.ticker)) for p in posiciones}
    if f.casa_clave == "omega":
        for p in posiciones:
            p.nombre = cortos[p.ticker]
    salida = FichaOut(
        id=f.eid, nombre=f.nombre,
        escudo=EscudoOut(forma=f.forma, dibujo=f.dibujo, color1=f.color1, color2=f.color2,
                         iniciales=f.iniciales),
        casa=f.casa_clave, autor=f.alias, estado=f.estado, visibilidad=f.visibilidad,
        es_dueno=(f.dueno == ident.uid),
        jornadas=[JornadaFichaOut(numero=j.numero, jornada_total=j.jornada_total,
                                  rentabilidad=j.rentabilidad,
                                  sp500=j.sp500, dia_base=j.dia_base, dia_fin=j.dia_fin)
                 for j in jornadas],
        receta=receta_out,
        posiciones=(posiciones if f.casa_clave == "omega" else [
            PosicionOut(ticker=p.ticker, nombre=cortos[p.ticker], peso=p.peso,
                        entrada_dia=getattr(p, "entrada_dia", None)) for p in posiciones]),
        rendimiento=retorno, mercado=mercado,
        casa_metodologia=(casas_metodologia.metodologia(f.casa_clave, completa=en_directo)
                          if f.tipo == "casa" else None),
        cada_dia_1=f.cada_dia_1 if receta_out is not None else None)
    return salida, f, base_ficha, pro


def _dos_puntos_ficha(db: Session, estrategia_id: str, tickers_ficha,
                      solo_cerradas: bool) -> DiaFichaOut:  # noqa: ANN001
    # Ultima sesion cerrada de la serie diaria: dos puntos, nunca el dia de hoy.
    if tickers_ficha is None:
        return DiaFichaOut()
    try:
        series = rs._cierres(db, tickers_ficha[0], tickers_ficha[1], rs._hoy_ny())
        datos = rendimiento.datos_ficha(
            db, estrategia_id, solo_cerradas=solo_cerradas,
            series_precargadas=series, base_precargada=tickers_ficha[2])
    except Exception:
        return DiaFichaOut()
    serie = datos.get("serie") or []
    if len(serie) < 2:
        return DiaFichaOut()
    primero, ultimo = serie[-2], serie[-1]
    return DiaFichaOut(
        d=[primero["dia"], ultimo["dia"]], t=["09:30", "16:00"],
        e=[rs._fmt_pct(rs._decimal_de(primero["estrategia"])),
           rs._fmt_pct(rs._decimal_de(ultimo["estrategia"]))],
        s=[rs._fmt_pct(rs._decimal_de(primero["sp500"])),
           rs._fmt_pct(rs._decimal_de(ultimo["sp500"]))])


def _dos_puntos_omega(estrategia_id: str, solo_cerradas: bool) -> DiaFichaOut:
    # Omega como su ficha: dia vivo si se ve en directo; si no, su ultima sesion cerrada.
    _cartera_o, salida = omega.datos_ficha(estrategia_id, solo_cerradas)
    serie = salida.get("serie") or []
    if len(serie) < 2:
        return DiaFichaOut()
    primero, ultimo = serie[-2], serie[-1]

    def _dia_txt(fila):  # noqa: ANN001, ANN202
        dia = fila["dia"]
        return dia if isinstance(dia, str) else dia.isoformat()

    return DiaFichaOut(
        d=[_dia_txt(primero), _dia_txt(ultimo)], t=["09:30", "16:00"],
        e=[rs._fmt_pct(rs._decimal_de(primero["estrategia"])),
           rs._fmt_pct(rs._decimal_de(ultimo["estrategia"]))],
        s=[rs._fmt_pct(rs._decimal_de(primero["sp500"])),
           rs._fmt_pct(rs._decimal_de(ultimo["sp500"]))])


@router.get("/fichas/{id}/dia", response_model=DiaFichaOut)
def ficha_dia(id: uuid.UUID, ident: Identidad = Depends(require_usuario),
              db: Session = Depends(db_usuario)) -> DiaFichaOut:
    """Intradia de hoy de la estrategia, con la misma visibilidad que la ficha."""
    return _ficha_dia_interna(id, ident, db)


def _ficha_dia_interna(id: uuid.UUID, ident: Identidad, db: Session,  # noqa: ANN001
                       fila_precargada=None, tickers_precargados=None) -> DiaFichaOut:
    """El dia de una estrategia; la pantalla de ficha comparte fila y base ya leidas en la suya."""
    if fila_precargada is None:
        f = db.execute(text("""
            select e.id::text as eid, e.nombre, e.forma, e.dibujo, e.color1, e.color2, e.iniciales,
                   e.casa_clave, e.visibilidad, e.dueno_id::text as dueno, e.estado, e.receta_id,
                   e.tipo, e.cada_dia_1, p.alias
            from liga.estrategias e left join liga.perfiles p on p.id = e.dueno_id
            where e.id = :i
        """), {"i": id}).one_or_none()
        if f is None:
            raise HTTPException(404, "No existe esa estrategia.")
    else:
        f = fila_precargada
    pro = _es_pro(db)
    vis = rs._visibilidad_desde_fila(f, ident.uid, pro)
    en_directo = vis == "directo"
    con_retraso = vis == "cerrado"
    if vis == "nada":
        return DiaFichaOut()
    precargadas = None
    tickers_ficha = None
    try:
        if en_directo:
            precargadas = rs._posiciones_vigentes(
                db, f.eid, rs._ultima_sesion(rs._ahora_ny())[0])
        tickers_ficha = (tickers_precargados
                         or rendimiento.tickers_ficha(db, f.eid, solo_cerradas=con_retraso))
    except (rs.DBAPIError, rs.TimeoutError):
        raise
    except Exception:
        precargadas = None
        tickers_ficha = None
    rs._liberar_conexion(db)
    if f.casa_clave == "omega":
        if en_directo:
            ahora_o = rs._ahora_ny()
            sesion_o, _previa_o = rs._ultima_sesion(ahora_o)
            curva_o = rs._curva_intradia_estrategia(
                db, f.eid, sesion_o, None, precargadas, ahora_o)
            if curva_o is None:
                curva_o = rs._curva_intradia_omega(db, f.eid, sesion_o, None, ahora_o)
            if curva_o is not None:
                tiempos_o, valores_o, valores_so = curva_o
                return DiaFichaOut(
                    d=[sesion_o.isoformat()] * len(tiempos_o), t=list(tiempos_o),
                    e=[rs._fmt_pct(v) for v in valores_o],
                    s=[rs._fmt_pct(v) if v is not None else "" for v in valores_so])
        return _dos_puntos_omega(f.eid, solo_cerradas=con_retraso)
    if con_retraso:
        return _dos_puntos_ficha(db, f.eid, tickers_ficha, solo_cerradas=True)
    ahora = rs._ahora_ny()
    sesion, _previa = rs._ultima_sesion(ahora)
    curva = rs._curva_intradia_estrategia(db, f.eid, sesion, None, precargadas, ahora)
    if curva is not None:
        tiempos, valores_e, valores_s = curva
        return DiaFichaOut(
            d=[sesion.isoformat()] * len(tiempos), t=list(tiempos),
            e=[rs._fmt_pct(v) for v in valores_e],
            s=[rs._fmt_pct(v) if v is not None else "" for v in valores_s])
    return _dos_puntos_ficha(db, f.eid, tickers_ficha, solo_cerradas=False)


@router.get("/fichas/{id}/empresas/{ticker}", response_model=NotasEmpresaOut)
def notas_empresa(id: uuid.UUID, ticker: Ticker, ident: Identidad = Depends(require_usuario),
                  db: Session = Depends(db_usuario)) -> NotasEmpresaOut:
    """Solo si la cartera que tiene la empresa es visible para quien pregunta: `liga.posiciones`
    ya filtra por RLS, así que aquí no se repiten las reglas de plan."""
    t = _ticker(ticker)
    fila = db.execute(text("""
        select j.numero, j.dia_base, j.scan_run_id, t.n_jornadas as jornada_total
        from liga.inscripciones i join liga.jornadas j on j.id = i.jornada_id
        join liga.temporadas t on t.id = j.temporada_id
        where i.estrategia_id = :e and i.estado in ('formada', 'cerrada')
          and j.estado in ('formada', 'cerrada')
          and exists (select 1 from liga.posiciones p
                      where p.inscripcion_id = i.id and p.ticker = :t)
        order by j.dia_base desc, j.id desc, i.id desc limit 1
    """), {"e": id, "t": t}).one_or_none()
    if fila is None:
        raise HTTPException(404, "Esa empresa no está en una cartera que puedas ver.")
    notas = (estrategias.notas_de_empresa(fila.scan_run_id, t)
             if fila.scan_run_id is not None else None)
    return NotasEmpresaOut(
        ticker=t, jornada=fila.numero, jornada_total=fila.jornada_total, dia=fila.dia_base,
        notas=None if notas is None else notas_en_cien(notas))


# ---- Copiar (Pro) ---------------------------------------------------------------------------


@router.post("/estrategias/{id}/copiar", response_model=EstrategiaOut, status_code=201)
def copiar(id: uuid.UUID, db: Session = Depends(db_usuario)) -> EstrategiaOut:
    try:
        with db.begin_nested():
            nueva_receta = estrategias.copiar_estrategia(db, id)
    except DBAPIError as e:
        raise estrategias.mapear_error(e) from e
    fila = db.execute(text(f"select {_CAMPOS_ESTRATEGIA} from liga.estrategias where id = :i"),
                      {"i": nueva_receta.estrategia_id}).one()
    moderacion.evaluar_lista(fila.nombre)
    return _a_salida(fila)


@router.post("/seleccion/actualizar", status_code=202)
def actualizar_seleccion(body: ActualizarIn,
                         _turno: None = Depends(turno_bd),
                         ident: Identidad = Depends(puerta_jugador)) -> dict:
    # Una conexión cada vez: el alta y la lectura van en sesiones seguidas,
    # sin retener ninguna mientras se abre la siguiente.
    from app.liga.db import sesion_como

    actualizacion_id = actualizacion.iniciar(ident.uid, body, body.estrategia_id)
    # La lectura mantiene RLS aunque el trabajo ya haya arrancado.
    with sesion_como(ident) as db:
        total = db.execute(text("select total from liga.actualizaciones where id = :i"),
                           {"i": actualizacion_id}).scalar_one()
    return {"id": actualizacion_id, "total": total}


@router.get("/seleccion/actualizacion")
def estado_actualizacion(ident: Identidad = Depends(require_jugador),
                         db: Session = Depends(db_usuario)) -> dict | None:
    fila = actualizacion.ultima(db, ident.uid)
    if fila is None:
        return None
    return {k: fila[k] for k in ("estado", "hechas", "total", "creada", "puede_repetir_el")}
