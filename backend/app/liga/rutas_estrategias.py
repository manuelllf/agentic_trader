"""Rutas de estrategias (`/liga`): catálogo, crear/editar, recetas, apuntarse, exclusiones,
«ver qué entraría hoy», «¿por qué no sale X?», buscador de empresas y la ficha pública.

Cada ruta corre como el usuario (`db_usuario`): RLS decide qué ve y qué toca, así que el mismo
`SELECT`/`UPDATE` que deniega a un ajeno basta para las pruebas de IDOR. Lo que RLS le veta a
`authenticated` sin excepción (la foto, las notas de Jev, la caché de la pregunta) y lo que la BD
reserva al sistema (`liga.pruebas`) pasan por `estrategias.py`, que abre su propia sesión — nunca
`db_sistema` aquí (lo vigila `test_liga_puertas`)."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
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
from app.liga.auth import Identidad, require_jugador, require_usuario
from app.liga.db import db_anon, db_usuario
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


@router.get("/catalogo", dependencies=[Depends(db_anon)])
def catalogo(ampliado: bool = False) -> dict:
    """Con `ampliado` (la app), cada regla trae su frase y salen también las de la BD."""
    from app.i18n import current_locale, present_catalog
    if ampliado:
        return catalogo_ampliado.payload(estrategias.catalogo_payload(), current_locale.get(),
                                         estrategias.nombres_de_la_foto(
                                             catalogo_ampliado.tickers_de_listas()))
    return present_catalog(estrategias.catalogo_payload(), current_locale.get())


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
        select {_CAMPOS_ESTRATEGIA} from liga.estrategias
        where dueno_id = (select auth.uid()) and tipo = 'usuario'
        order by creada desc
    """)).all()
    return [_a_salida(f) for f in filas]


@router.get("/estrategias/ventana", response_model=list[VentanaOut])
def mi_ventana(db: Session = Depends(db_usuario)) -> list[VentanaOut]:
    """Las estrategias mías con su ventana: formándose, cambiables hasta que abre la semana
    o preparando el siguiente corte."""
    ids = db.execute(text("""
        select id from liga.estrategias
        where dueno_id = (select auth.uid()) and tipo = 'usuario'
          and estado in ('apuntada', 'jugando')
        order by creada
    """)).scalars().all()
    ventanas = cambios.ventanas_de(db, ids)
    con_ventana = [ventanas[str(i)] for i in ids if str(i) in ventanas]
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
    return Response(status_code=204)


# ---- Receta (versión inmutable) ------------------------------------------------------------------


@router.post("/estrategias/{id}/receta", response_model=RecetaOut, status_code=201)
def crear_receta(id: uuid.UUID, body: RecetaIn,
                 db: Session = Depends(db_usuario)) -> RecetaOut:
    cambios.exigir_fuera_de_la_ventana(db, id)
    nueva = estrategias.crear_receta_bd(
        db, id, body.idea, [r.model_dump() for r in body.reglas], body.excluidas, body.pregunta,
        body.pesos, body.n_empresas, body.reparto, body.max_por_sector,
    )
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
def apuntar(id: uuid.UUID, db: Session = Depends(db_usuario)) -> EstrategiaOut:
    return _cambiar_estado(db, id, "apuntada")


@router.post("/estrategias/{id}/desapuntar", response_model=EstrategiaOut)
def desapuntar(id: uuid.UUID, db: Session = Depends(db_usuario)) -> EstrategiaOut:
    return _cambiar_estado(db, id, "borrador")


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
def cada_dia_1(id: uuid.UUID, body: CadaDia1In, db: Session = Depends(db_usuario)) -> EstrategiaOut:
    cambios.exigir_fuera_de_la_ventana(db, id)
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
    """Cada una de estas rutas recorre unas 14.500 empresas: acotadas por usuario."""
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


# ---- Ficha (proyección según quién mira) ---------------------------------------------------------


@router.get("/fichas/{id}", response_model=FichaOut)
def ficha(id: uuid.UUID, ident: Identidad = Depends(require_usuario),
         db: Session = Depends(db_usuario)) -> FichaOut:
    f = db.execute(text("""
        select e.id::text as eid, e.nombre, e.forma, e.dibujo, e.color1, e.color2, e.iniciales,
               e.casa_clave, e.visibilidad, e.dueno_id::text as dueno, e.estado, e.receta_id,
               e.tipo, e.cada_dia_1, p.alias
        from liga.estrategias e left join liga.perfiles p on p.id = e.dueno_id
        where e.id = :i
    """), {"i": id}).one_or_none()
    if f is None:
        raise HTTPException(404, "No existe esa estrategia.")
    jornadas = db.execute(text("""
        select j.numero, r.rentabilidad, t.n_jornadas as jornada_total,
               j.sp_rentabilidad as sp500
        from liga.inscripciones i join liga.jornadas j on j.id = i.jornada_id
        join liga.temporadas t on t.id = j.temporada_id
        join liga.estrategias e on e.id = i.estrategia_id
        left join liga.resultados r on r.inscripcion_id = i.id
        where i.estrategia_id = :i
          and (e.historial_desde is null or j.dia_base >= e.historial_desde)
        order by j.numero
    """), {"i": id}).all()
    receta_out = None
    if f.receta_id is not None:
        rf = db.execute(text("""
            select id, idea, reglas, excluidas, catalogo_version, pregunta, peso_negocio,
                   peso_precio, peso_deuda, peso_pronto, peso_pregunta, n_empresas, reparto,
                   max_por_sector, creada
            from liga.recetas where id = :r
        """), {"r": f.receta_id}).one_or_none()
        receta_out = _receta_out(rf) if rf is not None else None
        if receta_out is not None:
            nombradas = sorted({t for r in receta_out.reglas
                                for t in (r.get("params") or {}).get("empresas", ())}
                               | set(receta_out.excluidas))
            oficiales = estrategias.nombres_de_la_foto(nombradas)
            receta_out.nombres = {t: corto(t, oficiales.get(t)) for t in nombradas}
    pro = bool(db.execute(text("select liga.es_pro()")).scalar())
    _vis = rs._visibilidad_desde_fila(f, ident.uid, pro)
    en_directo = _vis == "directo"
    con_retraso = _vis == "cerrado"   # sin Pro: al cerrar la jornada
    ins = db.execute(text("""
        select i.id, j.id as jornada_id, j.estado as jornada_estado, j.dia_base
        from liga.inscripciones i join liga.jornadas j on j.id = i.jornada_id
        where i.estrategia_id = :i and i.estado in ('formada', 'cerrada', 'sin_empresas')
          and j.estado = any(:estados)
        order by j.dia_base desc, j.id desc, i.id desc limit 1
    """), {"i": id, "estados": ["cerrada"] if con_retraso else ["formada", "cerrada"]}
    ).one_or_none()
    posiciones = []
    if ins is not None and f.casa_clave != "omega":
        posiciones = db.execute(text(
            "select ticker, peso from liga.posiciones where inscripcion_id = :i order by peso desc"
        ), {"i": ins.id}).all()
    retorno = (rendimiento.datos_ficha(db, f.eid, usuario_id=ident.uid, solo_cerradas=con_retraso)
               if (en_directo or con_retraso) and f.casa_clave != "omega" else {
        "estado": "privado",
        "metodologia": translate("liga_rend_privado"),
        "oficial_hasta": None, "provisional_hasta": None, "incompleta": False,
        "serie": [], "metricas": None, "evidencia": None,
    })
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
    oficiales = estrategias.nombres_de_la_foto([p.ticker for p in posiciones])
    cortos = {p.ticker: corto(p.ticker, oficiales.get(p.ticker)) for p in posiciones}
    if f.casa_clave == "omega":
        for p in posiciones:
            p.nombre = cortos[p.ticker]
    return FichaOut(
        id=f.eid, nombre=f.nombre,
        escudo=EscudoOut(forma=f.forma, dibujo=f.dibujo, color1=f.color1, color2=f.color2,
                         iniciales=f.iniciales),
        casa=f.casa_clave, autor=f.alias, estado=f.estado, visibilidad=f.visibilidad,
        es_dueno=(f.dueno == ident.uid),
        jornadas=[JornadaFichaOut(numero=j.numero, jornada_total=j.jornada_total,
                                  rentabilidad=j.rentabilidad,
                                  sp500=j.sp500)
                 for j in jornadas],
        receta=receta_out,
        posiciones=(posiciones if f.casa_clave == "omega" else [
            PosicionOut(ticker=p.ticker, nombre=cortos[p.ticker], peso=p.peso,
                        entrada_dia=getattr(p, "entrada_dia", None)) for p in posiciones]),
        rendimiento=retorno, mercado=mercado,
        casa_metodologia=(casas_metodologia.metodologia(f.casa_clave, completa=en_directo)
                          if f.tipo == "casa" else None),
        cada_dia_1=f.cada_dia_1 if receta_out is not None else None)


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
    f = db.execute(text("""
        select e.id::text as eid, e.nombre, e.forma, e.dibujo, e.color1, e.color2, e.iniciales,
               e.casa_clave, e.visibilidad, e.dueno_id::text as dueno, e.estado, e.receta_id,
               e.tipo, e.cada_dia_1, p.alias
        from liga.estrategias e left join liga.perfiles p on p.id = e.dueno_id
        where e.id = :i
    """), {"i": id}).one_or_none()
    if f is None:
        raise HTTPException(404, "No existe esa estrategia.")
    pro = bool(db.execute(text("select liga.es_pro()")).scalar())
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
        tickers_ficha = rendimiento.tickers_ficha(db, f.eid, solo_cerradas=con_retraso)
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
                         ident: Identidad = Depends(require_jugador)) -> dict:
    actualizacion_id = actualizacion.iniciar(ident.uid, body, body.estrategia_id)
    # La lectura mantiene RLS aunque el trabajo ya haya arrancado.
    from app.liga.db import sesion_como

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
