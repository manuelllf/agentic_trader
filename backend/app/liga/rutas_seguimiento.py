"""Seguimiento privado de la cuenta (`/liga/yo/seguimiento`): carteras propias con compras,
listas de empresas y series de comparación contra el S&P 500 o una estrategia enlazada."""

from __future__ import annotations

import json
import uuid
from bisect import bisect_right
from datetime import date, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation, localcontext
from typing import Any, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel, ConfigDict
from sqlalchemy import text
from sqlalchemy.orm import Session

from app import precios
from app.i18n import translate
from app.liga import activos_catalogo, rendimiento
from app.liga.auth import Identidad, require_usuario
from app.liga.db import db_usuario
from app.liga.motor.rentabilidad import rentabilidad_sp
from app.liga.procesos import diario
from app.liga.procesos.comun import fabrica_sistema

router = APIRouter(prefix="/yo/seguimiento", tags=["liga-seguimiento"])

TZ_NUEVA_YORK = ZoneInfo("America/New_York")
MAX_CARTERAS = 3
MAX_LISTAS = 3
MAX_ITEMS = 50
MAX_COMPRAS = 1000
MAX_BYTES_POR_DEFECTO = 2_000_000
_CUATRO = Decimal("0.0001")


class CarteraResumenOut(BaseModel):
    id: str
    nombre: str
    estrategia_id: str | None
    empresas: int
    valor: str
    dif: str | None = None


class ListaResumenOut(BaseModel):
    id: str
    nombre: str
    empresas: int
    items: list[str]


class SeguimientoOut(BaseModel):
    carteras: list[CarteraResumenOut]
    listas: list[ListaResumenOut]
    hora_consulta: str


class IdOut(BaseModel):
    id: str


class OkOut(BaseModel):
    ok: bool


class CompraOut(BaseModel):
    id: str
    acciones: str
    precio: str
    fecha: date
    origen: str


class PosicionSeguimientoOut(BaseModel):
    ticker: str
    acciones: str
    precio_medio: str
    valor: str | None
    hoy_pct: str | None
    total_pct: str | None
    compras: list[CompraOut]


class SerieOut(BaseModel):
    c: list[str]
    s: list[str]
    e: list[str]


class CarteraDetalleOut(BaseModel):
    id: str
    nombre: str
    estrategia_id: str | None
    valor: str
    hora_consulta: str
    posiciones: list[PosicionSeguimientoOut]
    serie: SerieOut


class RechazoOut(BaseModel):
    fila: int
    motivo: str


class ImportarOut(BaseModel):
    cartera_id: str | None
    importadas: int
    rechazadas: list[RechazoOut]


class CarteraIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    nombre: str
    estrategia_id: uuid.UUID | None = None


class CarteraPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    nombre: str | None = None
    estrategia_id: uuid.UUID | None = None


class CompraIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ticker: str
    acciones: str | int | float | Decimal
    precio: str | int | float | Decimal
    fecha: str | date


class CompraPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ticker: str | None = None
    acciones: str | int | float | Decimal | None = None
    precio: str | int | float | Decimal | None = None
    fecha: str | date | None = None


class ListaIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    nombre: str


class ListaPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    nombre: str | None = None


class ItemIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ticker: str


class FilaImportIn(BaseModel):
    ticker: str
    acciones: str | int | float | Decimal
    precio: str | int | float | Decimal
    fecha: str | date
    fila: int | None = None


class ImportarIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    nombre: str = "Cartera importada"
    filas: list[FilaImportIn]


# --- Utilidades ---------------------------------------------------------------------------------


def _ahora_ny() -> datetime:
    return datetime.now(TZ_NUEVA_YORK)


def _hoy_ny() -> date:
    return _ahora_ny().date()


def _hora_actual() -> str:
    return _ahora_ny().strftime("%H:%M")


def _error_limite() -> HTTPException:
    return HTTPException(422, translate("api_error_seg_limite"))


def _no_existe() -> HTTPException:
    return HTTPException(404, "Not Found")


def _nombre_valido(nombre: str | None) -> str:
    limpio = (nombre or "").strip()
    if not limpio:
        raise HTTPException(422, translate("api_error_seg_nombre_vacio"))
    if len(limpio) > 60:
        raise HTTPException(422, translate("api_error_seg_nombre_largo"))
    return limpio


def _decimal_de(valor: Any) -> Decimal:
    if isinstance(valor, Decimal):
        return valor
    return Decimal(str(valor))


def _numero_positivo(valor: Any) -> Decimal:
    if isinstance(valor, bool) or valor is None:
        raise HTTPException(422, translate("api_error_seg_numero"))
    try:
        numero = valor if isinstance(valor, Decimal) else Decimal(str(valor).strip())
    except (InvalidOperation, ValueError):
        raise HTTPException(422, translate("api_error_seg_numero")) from None
    if not numero.is_finite() or numero <= 0:
        raise HTTPException(422, translate("api_error_seg_numero"))
    return numero


def _fecha_valida(valor: Any) -> date:
    if isinstance(valor, datetime) or valor is None:
        raise HTTPException(422, translate("api_error_seg_fecha"))
    if isinstance(valor, date):
        fecha = valor
    elif isinstance(valor, str):
        try:
            fecha = date.fromisoformat(valor.strip())
        except ValueError:
            raise HTTPException(422, translate("api_error_seg_fecha")) from None
    else:
        raise HTTPException(422, translate("api_error_seg_fecha"))
    if fecha > _hoy_ny():
        raise HTTPException(422, translate("api_error_seg_fecha"))
    return fecha


def _tickers_validos(db: Session) -> set[str]:
    # El catálogo vive en tablas con RLS solo para admin; se lee como sistema, igual que activos.
    del db
    sistema = fabrica_sistema()
    try:
        return {str(t).upper() for t in activos_catalogo.tickers(sistema)}
    finally:
        sistema.close()


def _ticker_valido(ticker: str | None, validos: set[str]) -> str:
    limpio = (ticker or "").strip().upper()
    if not limpio or limpio not in validos:
        raise HTTPException(422, translate("api_error_seg_ticker"))
    return limpio


def _fmt(d: Decimal) -> str:
    return format(d, "f")


def _fmt_pct(d: Decimal) -> str:
    q = d.quantize(_CUATRO, rounding=ROUND_HALF_UP)
    if q == 0:
        q = abs(q)
    return format(q, "f")


def _posiciones(valor: Any) -> list[dict]:
    if valor is None:
        return []
    if isinstance(valor, str):
        try:
            valor = json.loads(valor)
        except ValueError:
            return []
    if not isinstance(valor, list):
        return []
    return [p for p in valor if isinstance(p, dict) and p.get("ticker") is not None]


def _posiciones_canonicas(posiciones: list[dict]) -> list[dict]:
    salida = []
    for p in posiciones:
        acciones = _decimal_de(p.get("acciones", 0))
        salida.append({"ticker": str(p["ticker"]).upper(),
                       "acciones": format(acciones.normalize(), "f")})
    return sorted(salida, key=lambda p: p["ticker"])


def _json_posiciones(posiciones: list[dict]) -> str:
    return json.dumps(_posiciones_canonicas(posiciones), sort_keys=True, separators=(",", ":"))


def _estrategia_propia(db: Session, estrategia_id: uuid.UUID | None) -> str | None:
    if estrategia_id is None:
        return None
    fila = db.execute(text("""
        select id::text as id from liga.estrategias
        where id = cast(:e as uuid) and dueno_id = (select auth.uid())
    """), {"e": str(estrategia_id)}).one_or_none()
    if fila is None:
        raise HTTPException(422, translate("api_error_seg_estrategia"))
    return str(estrategia_id)


def _cartera_propia(db: Session, cartera_id: uuid.UUID) -> Any:
    fila = db.execute(text("""
        select id::text as id, nombre, estrategia_id::text as estrategia_id
        from liga.carteras_propias
        where id = cast(:id as uuid) and usuario_id = (select auth.uid())
    """), {"id": str(cartera_id)}).one_or_none()
    if fila is None:
        raise _no_existe()
    return fila


def _lista_propia(db: Session, lista_id: uuid.UUID) -> Any:
    fila = db.execute(text("""
        select id::text as id, nombre from liga.listas_seguimiento
        where id = cast(:id as uuid) and usuario_id = (select auth.uid())
    """), {"id": str(lista_id)}).one_or_none()
    if fila is None:
        raise _no_existe()
    return fila


def _leer_cierres(tickers: list[str], desde: date, hasta: date) -> dict[str, list]:
    # `public.precio_cierre` solo es legible por admin; se lee como sistema, como la ficha pública.
    sistema = fabrica_sistema()
    try:
        return precios.series(sistema, sorted(set(tickers)), desde, hasta)
    finally:
        sistema.close()


def _filas_vivas(db: Session, tickers: list[str]) -> tuple[dict[str, dict], str | None]:
    """Precio, cambio del día y hora de consulta por ticker con la caché fresca compartida.
    Si un ticker no llega fresco usa los cierres guardados; la pública es de inscripciones."""
    del db
    salida: dict[str, dict] = {}
    if not tickers:
        return salida, None
    try:
        fresco = diario.vivo_tickers(tickers)
    except Exception:
        fresco = {}
    for ticker, datos in fresco.items():
        if datos.get("precio") is None:
            continue
        salida[ticker] = {
            "precio": _decimal_de(datos["precio"]),
            "hoy_pct": _decimal_de(datos.get("hoy_pct", Decimal(0))),
        }
    faltan = [t for t in tickers if t not in salida]
    if faltan:
        hoy = _hoy_ny()
        cierres = _leer_cierres(faltan, hoy - timedelta(days=21), hoy)
        for ticker, serie in cierres.items():
            if not serie:
                continue
            ultimo = serie[-1]
            hoy_pct = Decimal(0)
            if len(serie) >= 2:
                anterior = serie[-2]
                hoy_pct = rentabilidad_sp(serie, anterior.dia, ultimo.dia)
            salida[ticker] = {
                "precio": _decimal_de(ultimo.cierre),
                "hoy_pct": hoy_pct,
            }
    return salida, _hora_actual()


def _insertar_version(db: Session, cartera_id: str, vigente_desde: date,
                      posiciones: list[dict]) -> None:
    db.execute(text("""
        insert into liga.carteras_versiones (cartera_id, vigente_desde, posiciones)
        values (cast(:c as uuid), :fecha, cast(:pos as jsonb))
    """), {"c": cartera_id, "fecha": vigente_desde, "pos": _json_posiciones(posiciones)})


def _objetivo_cambios(ahora: datetime) -> date:
    hoy = ahora.date()
    dias_hasta_lunes = (7 - hoy.weekday()) % 7
    if dias_hasta_lunes == 0:
        return hoy if ahora.time() < time(9, 0) else hoy + timedelta(days=7)
    return hoy + timedelta(days=dias_hasta_lunes)


def _actualizar_pendiente(db: Session, cartera_id: str) -> None:
    """La versión de comparación solo cambia el lunes a las 09:00 de Nueva York: los cambios de la
    semana se acumulan en una versión pendiente creada hoy, sin reescribir el pasado."""
    filas = db.execute(text("""
        select ticker, sum(acciones) as acciones from liga.compras
        where cartera_id = cast(:c as uuid) group by ticker order by ticker
    """), {"c": cartera_id}).all()
    posiciones = [{"ticker": f.ticker, "acciones": f.acciones} for f in filas]
    ahora = _ahora_ny()
    hoy = ahora.date()
    objetivo = _objetivo_cambios(ahora)
    pendiente = db.execute(text("""
        select id::text as id from liga.carteras_versiones
        where cartera_id = cast(:c as uuid) and vigente_desde = :objetivo
          and (creada_en at time zone 'America/New_York')::date = :hoy
        order by creada_en desc limit 1
    """), {"c": cartera_id, "objetivo": objetivo, "hoy": hoy}).one_or_none()
    if pendiente is not None:
        db.execute(text("""
            update liga.carteras_versiones set posiciones = cast(:pos as jsonb)
            where id = cast(:v as uuid)
        """), {"v": pendiente.id, "pos": _json_posiciones(posiciones)})
        return
    vigente = db.execute(text("""
        select posiciones from liga.carteras_versiones
        where cartera_id = cast(:c as uuid) and vigente_desde <= :hoy
        order by vigente_desde desc, creada_en desc limit 1
    """), {"c": cartera_id, "hoy": hoy}).one_or_none()
    if vigente is not None and \
            _posiciones_canonicas(_posiciones(vigente.posiciones)) == \
            _posiciones_canonicas(posiciones):
        return
    _insertar_version(db, cartera_id, objetivo, posiciones)


def _hesion_cartera(db: Session, compras: list[Any]) -> list[dict]:
    por_ticker: dict[str, list[Any]] = {}
    for compra in compras:
        por_ticker.setdefault(compra.ticker, []).append(compra)
    posiciones = []
    for ticker in sorted(por_ticker):
        grupo = por_ticker[ticker]
        total = sum((_decimal_de(c.acciones) for c in grupo), Decimal(0))
        coste = sum((_decimal_de(c.acciones) * _decimal_de(c.precio) for c in grupo), Decimal(0))
        with localcontext() as ctx:
            ctx.prec = 28
            medio = coste / total if total else Decimal(0)
        posiciones.append({"ticker": ticker, "acciones": total, "precio_medio": medio,
                           "compras": grupo})
    return posiciones


# --- Series de comparación ----------------------------------------------------------------------


def _cierres(db: Session, tickers: list[str], desde: date, hasta: date) -> dict[str, list]:
    del db
    return _leer_cierres(tickers, desde, hasta)


def _con_base(serie: list, base: date) -> list:
    if not serie:
        return []
    if any(c.dia == base for c in serie):
        return [c for c in serie if c.dia >= base]
    previos = [c for c in serie if c.dia < base]
    if not previos:
        return []
    ultimo = previos[-1]
    return [precios.Cierre(base, ultimo.cierre), *[c for c in serie if c.dia > base]]


def _nivel_en(puntos: list[tuple[date, float]], dia: date) -> float:
    fechas = [p[0] for p in puntos]
    i = bisect_right(fechas, dia) - 1
    if i < 0:
        return puntos[0][1]
    return puntos[i][1]


def _serie_cartera(db: Session, desde: date, posiciones: list[dict],
                   hasta: date) -> tuple[list[date], list[Decimal]]:
    if not posiciones:
        return [], []
    acciones: dict[str, Decimal] = {}
    for p in posiciones:
        ticker = str(p["ticker"]).upper()
        acciones[ticker] = acciones.get(ticker, Decimal(0)) + _decimal_de(p.get("acciones", 0))
    tickers = sorted(acciones)
    cierres = _cierres(db, [*tickers, "SPY"], desde, hasta)
    dias = [c.dia for c in cierres.get("SPY", []) if desde <= c.dia <= hasta]
    if not dias:
        return [], []
    base = dias[0]
    curvas: dict[str, tuple[Decimal, list[tuple[date, float]]]] = {}
    for ticker in tickers:
        con_base = _con_base(cierres.get(ticker, []), base)
        if not con_base:
            return [], []
        niveles = precios.indice(con_base, dividendos=1.0)
        puntos = sorted(niveles.items())
        curvas[ticker] = (_decimal_de(con_base[0].cierre), puntos)
    with localcontext() as ctx:
        ctx.prec = 28
        valor_base = sum((acciones[t] * curvas[t][0] for t in tickers), Decimal(0))
        if valor_base <= 0:
            return [], []
        salida: list[Decimal] = []
        for dia in dias:
            valor = sum((acciones[t] * curvas[t][0] *
                         _decimal_de(_nivel_en(curvas[t][1], dia)) for t in tickers), Decimal(0))
            salida.append((valor / valor_base - Decimal(1)) * Decimal(100))
    return dias, salida


def _serie_referencia(db: Session, estrategia_id: str | None, dias: list[date],
                      hasta: date) -> tuple[list[Decimal], list[Decimal]]:
    cierres_sp = _con_base(_cierres(db, ["SPY"], dias[0], hasta).get("SPY", []), dias[0])
    if not cierres_sp:
        return [], []
    niveles_sp = sorted(precios.indice(cierres_sp, dividendos=1.0).items())
    with localcontext() as ctx:
        ctx.prec = 28
        s = [(_decimal_de(_nivel_en(niveles_sp, dia)) - Decimal(1)) * Decimal(100)
             for dia in dias]
    if not estrategia_id:
        return s, []
    datos = rendimiento.datos_ficha(db, estrategia_id)
    chart = datos.get("serie") if isinstance(datos, dict) else None
    if not chart:
        return s, []
    puntos = sorted(
        ((date.fromisoformat(str(p["dia"])), _decimal_de(p["estrategia"])) for p in chart),
        key=lambda p: p[0],
    )
    fechas = [p[0] for p in puntos]

    def valor_en(dia: date) -> Decimal:
        i = bisect_right(fechas, dia) - 1
        return puntos[max(i, 0)][1]

    base = valor_en(dias[0])
    with localcontext() as ctx:
        ctx.prec = 28
        if base <= Decimal(-100):
            return s, []
        e = []
        for dia in dias:
            valor = valor_en(dia)
            e.append(((Decimal(1) + valor / Decimal(100)) /
                      (Decimal(1) + base / Decimal(100)) - Decimal(1)) * Decimal(100))
    return s, e


def _series_para(db: Session, desde: date, posiciones: list[dict],
                 estrategia_id: str | None, per: str) -> dict[str, list[str]]:
    hasta = _hoy_ny()
    if desde > hasta or not posiciones:
        return {"c": [], "s": [], "e": []}
    dias, c = _serie_cartera(db, desde, posiciones, hasta)
    if not dias:
        return {"c": [], "s": [], "e": []}
    s, e = _serie_referencia(db, estrategia_id, dias, hasta)
    if per == "semana":
        c = c[-5:]
        s = s[-5:]
        e = e[-5:] if e else []
    return {
        "c": [_fmt_pct(v) for v in c],
        "s": [_fmt_pct(v) for v in s],
        "e": [_fmt_pct(v) for v in e] if estrategia_id else [],
    }


def _ultima_version_vigente(db: Session, cartera_id: str) -> Any:
    return db.execute(text("""
        select vigente_desde, posiciones from liga.carteras_versiones
        where cartera_id = cast(:c as uuid) and vigente_desde <= :hoy
        order by vigente_desde desc, creada_en desc limit 1
    """), {"c": cartera_id, "hoy": _hoy_ny()}).one_or_none()


def _dif_cartera(db: Session, cartera_id: str, estrategia_id: str | None) -> str | None:
    version = _ultima_version_vigente(db, cartera_id)
    if version is None:
        return None
    serie = _series_para(db, version.vigente_desde, _posiciones(version.posiciones),
                         estrategia_id, "total")
    if not serie["c"]:
        return None
    referencia = serie["e"] if estrategia_id and serie["e"] else serie["s"]
    if not referencia:
        return None
    with localcontext() as ctx:
        ctx.prec = 28
        return _fmt_pct(Decimal(serie["c"][-1]) - Decimal(referencia[-1]))


# --- Resumen ------------------------------------------------------------------------------------


@router.get("", response_model=SeguimientoOut)
def resumen_seguimiento(ident: Identidad = Depends(require_usuario),
                        db: Session = Depends(db_usuario)) -> SeguimientoOut:
    del ident
    carteras = db.execute(text("""
        select id::text as id, nombre, estrategia_id::text as estrategia_id
        from liga.carteras_propias
        where usuario_id = (select auth.uid())
        order by creada_en, id
    """)).all()
    posiciones = db.execute(text("""
        select p.cartera_id::text as cartera_id, p.ticker, sum(p.acciones) as acciones
        from liga.compras p join liga.carteras_propias c on c.id = p.cartera_id
        where c.usuario_id = (select auth.uid())
        group by p.cartera_id, p.ticker
        order by p.cartera_id, p.ticker
    """)).all() if carteras else []
    por_cartera: dict[str, dict[str, Decimal]] = {}
    for fila in posiciones:
        por_cartera.setdefault(fila.cartera_id, {})[fila.ticker] = _decimal_de(fila.acciones)
    tickers = sorted({t for ps in por_cartera.values() for t in ps})
    vivo, hora = _filas_vivas(db, tickers) if tickers else ({}, None)
    listas = db.execute(text("""
        select id::text as id, nombre from liga.listas_seguimiento
        where usuario_id = (select auth.uid()) order by creada_en, id
    """)).all()
    items = db.execute(text("""
        select l.id::text as lista_id, i.ticker
        from liga.listas_items i join liga.listas_seguimiento l on l.id = i.lista_id
        where l.usuario_id = (select auth.uid())
        order by i.creada_en, i.ticker
    """)).all() if listas else []
    por_lista: dict[str, list[str]] = {}
    for fila in items:
        por_lista.setdefault(fila.lista_id, []).append(fila.ticker)
    carteras_out = []
    for cartera in carteras:
        ps = por_cartera.get(cartera.id, {})
        valor = sum((cantidad * vivo[t]["precio"] for t, cantidad in ps.items()
                     if t in vivo and vivo[t].get("precio") is not None), Decimal(0))
        carteras_out.append(CarteraResumenOut(
            id=cartera.id, nombre=cartera.nombre, estrategia_id=cartera.estrategia_id,
            empresas=len(ps), valor=_fmt(valor),
            dif=_dif_cartera(db, cartera.id, cartera.estrategia_id),
        ))
    listas_out = []
    for lista in listas:
        suyos = por_lista.get(lista.id, [])
        listas_out.append(ListaResumenOut(id=lista.id, nombre=lista.nombre,
                                          empresas=len(suyos), items=suyos))
    return SeguimientoOut(carteras=carteras_out, listas=listas_out,
                          hora_consulta=hora or _hora_actual())


# --- Carteras -----------------------------------------------------------------------------------


@router.post("/carteras", response_model=IdOut, status_code=201)
def crear_cartera(body: CarteraIn, ident: Identidad = Depends(require_usuario),
                  db: Session = Depends(db_usuario)) -> IdOut:
    nombre = _nombre_valido(body.nombre)
    estrategia_id = _estrategia_propia(db, body.estrategia_id)
    total = db.execute(text(
        "select count(*) from liga.carteras_propias where usuario_id = (select auth.uid())"
    )).scalar_one()
    if int(total) >= MAX_CARTERAS:
        raise _error_limite()
    fila = db.execute(text("""
        insert into liga.carteras_propias (usuario_id, nombre, estrategia_id)
        values (cast(:u as uuid), :nombre, cast(:e as uuid))
        returning id::text as id
    """), {"u": ident.uid, "nombre": nombre, "e": estrategia_id}).one()
    _insertar_version(db, fila.id, _hoy_ny() + timedelta(days=1), [])
    return IdOut(id=fila.id)


@router.patch("/carteras/{id}", response_model=OkOut)
def editar_cartera(id: uuid.UUID, body: CarteraPatch,
                   ident: Identidad = Depends(require_usuario),
                   db: Session = Depends(db_usuario)) -> OkOut:
    del ident
    _cartera_propia(db, id)
    cambios = body.model_dump(exclude_unset=True)
    sets: dict[str, Any] = {}
    if "nombre" in cambios:
        sets["nombre"] = _nombre_valido(cambios["nombre"])
    if "estrategia_id" in cambios:
        sets["estrategia_id"] = _estrategia_propia(db, cambios["estrategia_id"])
    if not sets:
        return OkOut(ok=True)
    sql_sets = []
    params: dict[str, Any] = {"id": str(id)}
    for campo, valor in sets.items():
        if campo == "estrategia_id":
            sql_sets.append(f"{campo} = cast(:{campo} as uuid)")
        else:
            sql_sets.append(f"{campo} = :{campo}")
        params[campo] = valor
    db.execute(text(f"""
        update liga.carteras_propias set {", ".join(sql_sets)}
        where id = cast(:id as uuid) and usuario_id = (select auth.uid())
    """), params)
    return OkOut(ok=True)


@router.delete("/carteras/{id}", response_model=OkOut)
def borrar_cartera(id: uuid.UUID, ident: Identidad = Depends(require_usuario),
                   db: Session = Depends(db_usuario)) -> OkOut:
    del ident
    fila = db.execute(text("""
        delete from liga.carteras_propias
        where id = cast(:id as uuid) and usuario_id = (select auth.uid())
        returning id
    """), {"id": str(id)}).one_or_none()
    if fila is None:
        raise _no_existe()
    return OkOut(ok=True)


@router.get("/carteras/{id}", response_model=CarteraDetalleOut)
def detalle_cartera(id: uuid.UUID, ident: Identidad = Depends(require_usuario),
                    db: Session = Depends(db_usuario)) -> CarteraDetalleOut:
    del ident
    cartera = _cartera_propia(db, id)
    compras = db.execute(text("""
        select id::text as id, ticker, acciones, precio, fecha, origen
        from liga.compras where cartera_id = cast(:c as uuid)
        order by creada_en, id
    """), {"c": str(id)}).all()
    agrupadas = _hesion_cartera(db, compras)
    tickers = [p["ticker"] for p in agrupadas]
    vivo, hora = _filas_vivas(db, tickers) if tickers else ({}, None)
    posiciones = []
    valor_total = Decimal(0)
    for grupo in agrupadas:
        ticker = grupo["ticker"]
        datos = vivo.get(ticker) or {}
        precio_actual = datos.get("precio")
        acciones = grupo["acciones"]
        medio = grupo["precio_medio"]
        valor = acciones * precio_actual if precio_actual is not None else None
        total_pct = None
        if precio_actual is not None and medio > 0:
            with localcontext() as ctx:
                ctx.prec = 28
                total_pct = _fmt_pct((precio_actual / medio - Decimal(1)) * Decimal(100))
        hoy_pct = datos.get("hoy_pct")
        if valor is not None:
            valor_total += valor
        posiciones.append(PosicionSeguimientoOut(
            ticker=ticker, acciones=_fmt(acciones), precio_medio=_fmt(medio),
            valor=_fmt(valor) if valor is not None else None,
            hoy_pct=_fmt_pct(_decimal_de(hoy_pct)) if hoy_pct is not None else None,
            total_pct=total_pct,
            compras=[CompraOut(id=c.id, acciones=_fmt(_decimal_de(c.acciones)),
                               precio=_fmt(_decimal_de(c.precio)), fecha=c.fecha,
                               origen=c.origen) for c in grupo["compras"]],
        ))
    version = _ultima_version_vigente(db, str(id))
    if version is None:
        serie = {"c": [], "s": [], "e": []}
    else:
        serie = _series_para(db, version.vigente_desde, _posiciones(version.posiciones),
                             cartera.estrategia_id, "total")
    return CarteraDetalleOut(
        id=cartera.id, nombre=cartera.nombre, estrategia_id=cartera.estrategia_id,
        valor=_fmt(valor_total), hora_consulta=hora or _hora_actual(),
        posiciones=posiciones, serie=SerieOut(**serie),
    )


@router.get("/carteras/{id}/serie", response_model=SerieOut)
def serie_cartera(id: uuid.UUID, per: Literal["total", "semana"] = Query("total"),
                  ident: Identidad = Depends(require_usuario),
                  db: Session = Depends(db_usuario)) -> SerieOut:
    del ident
    cartera = _cartera_propia(db, id)
    version = _ultima_version_vigente(db, str(id))
    if version is None:
        return SerieOut(c=[], s=[], e=[])
    serie = _series_para(db, version.vigente_desde, _posiciones(version.posiciones),
                         cartera.estrategia_id, per)
    return SerieOut(**serie)


# --- Compras ------------------------------------------------------------------------------------


@router.post("/carteras/{id}/compras", response_model=IdOut, status_code=201)
def crear_compra(id: uuid.UUID, body: CompraIn, ident: Identidad = Depends(require_usuario),
                 db: Session = Depends(db_usuario)) -> IdOut:
    del ident
    _cartera_propia(db, id)
    validos = _tickers_validos(db)
    ticker = _ticker_valido(body.ticker, validos)
    acciones = _numero_positivo(body.acciones)
    precio = _numero_positivo(body.precio)
    fecha = _fecha_valida(body.fecha)
    total = db.execute(text(
        "select count(*) from liga.compras where cartera_id = cast(:c as uuid)"
    ), {"c": str(id)}).scalar_one()
    if int(total) >= MAX_COMPRAS:
        raise _error_limite()
    fila = db.execute(text("""
        insert into liga.compras (cartera_id, ticker, acciones, precio, fecha, origen, hash_fila)
        values (cast(:c as uuid), :ticker, :acciones, :precio, :fecha, 'manual', null)
        returning id::text as id
    """), {"c": str(id), "ticker": ticker, "acciones": acciones, "precio": precio,
           "fecha": fecha}).one()
    _actualizar_pendiente(db, str(id))
    return IdOut(id=fila.id)


@router.patch("/carteras/{id}/compras/{compra_id}", response_model=OkOut)
def editar_compra(id: uuid.UUID, compra_id: uuid.UUID, body: CompraPatch,
                  ident: Identidad = Depends(require_usuario),
                  db: Session = Depends(db_usuario)) -> OkOut:
    del ident
    _cartera_propia(db, id)
    cambios = body.model_dump(exclude_unset=True)
    sets: dict[str, Any] = {}
    if "ticker" in cambios:
        sets["ticker"] = _ticker_valido(cambios["ticker"], _tickers_validos(db))
    if "acciones" in cambios:
        sets["acciones"] = _numero_positivo(cambios["acciones"])
    if "precio" in cambios:
        sets["precio"] = _numero_positivo(cambios["precio"])
    if "fecha" in cambios:
        sets["fecha"] = _fecha_valida(cambios["fecha"])
    params: dict[str, Any] = {"id": str(id), "compra_id": str(compra_id)}
    if sets:
        sql_sets = ", ".join(f"{campo} = :{campo}" for campo in sets)
        params.update(sets)
        fila = db.execute(text(f"""
            update liga.compras set {sql_sets}
            where id = cast(:compra_id as uuid) and cartera_id = cast(:id as uuid)
            returning id
        """), params).one_or_none()
    else:
        fila = db.execute(text("""
            select id from liga.compras
            where id = cast(:compra_id as uuid) and cartera_id = cast(:id as uuid)
        """), params).one_or_none()
    if fila is None:
        raise _no_existe()
    _actualizar_pendiente(db, str(id))
    return OkOut(ok=True)


@router.delete("/carteras/{id}/compras/{compra_id}", response_model=OkOut)
def borrar_compra(id: uuid.UUID, compra_id: uuid.UUID,
                  ident: Identidad = Depends(require_usuario),
                  db: Session = Depends(db_usuario)) -> OkOut:
    del ident
    _cartera_propia(db, id)
    fila = db.execute(text("""
        delete from liga.compras
        where id = cast(:compra_id as uuid) and cartera_id = cast(:id as uuid)
        returning id
    """), {"id": str(id), "compra_id": str(compra_id)}).one_or_none()
    if fila is None:
        raise _no_existe()
    _actualizar_pendiente(db, str(id))
    return OkOut(ok=True)


# --- Listas -------------------------------------------------------------------------------------


@router.post("/listas", response_model=IdOut, status_code=201)
def crear_lista(body: ListaIn, ident: Identidad = Depends(require_usuario),
                db: Session = Depends(db_usuario)) -> IdOut:
    nombre = _nombre_valido(body.nombre)
    total = db.execute(text(
        "select count(*) from liga.listas_seguimiento where usuario_id = (select auth.uid())"
    )).scalar_one()
    if int(total) >= MAX_LISTAS:
        raise _error_limite()
    fila = db.execute(text("""
        insert into liga.listas_seguimiento (usuario_id, nombre)
        values (cast(:u as uuid), :nombre) returning id::text as id
    """), {"u": ident.uid, "nombre": nombre}).one()
    return IdOut(id=fila.id)


@router.patch("/listas/{id}", response_model=OkOut)
def editar_lista(id: uuid.UUID, body: ListaPatch,
                 ident: Identidad = Depends(require_usuario),
                 db: Session = Depends(db_usuario)) -> OkOut:
    del ident
    _lista_propia(db, id)
    nombre = _nombre_valido(body.nombre)
    db.execute(text("""
        update liga.listas_seguimiento set nombre = :nombre
        where id = cast(:id as uuid) and usuario_id = (select auth.uid())
    """), {"id": str(id), "nombre": nombre})
    return OkOut(ok=True)


@router.delete("/listas/{id}", response_model=OkOut)
def borrar_lista(id: uuid.UUID, ident: Identidad = Depends(require_usuario),
                 db: Session = Depends(db_usuario)) -> OkOut:
    del ident
    fila = db.execute(text("""
        delete from liga.listas_seguimiento
        where id = cast(:id as uuid) and usuario_id = (select auth.uid())
        returning id
    """), {"id": str(id)}).one_or_none()
    if fila is None:
        raise _no_existe()
    return OkOut(ok=True)


@router.post("/listas/{id}/items", response_model=OkOut, status_code=201)
def anadir_item(id: uuid.UUID, body: ItemIn, ident: Identidad = Depends(require_usuario),
                db: Session = Depends(db_usuario)) -> OkOut:
    del ident
    _lista_propia(db, id)
    ticker = _ticker_valido(body.ticker, _tickers_validos(db))
    existe = db.execute(text("""
        select id from liga.listas_items
        where lista_id = cast(:id as uuid) and ticker = :ticker
    """), {"id": str(id), "ticker": ticker}).one_or_none()
    if existe is not None:
        raise HTTPException(422, translate("api_error_seg_duplicada"))
    total = db.execute(text(
        "select count(*) from liga.listas_items where lista_id = cast(:id as uuid)"
    ), {"id": str(id)}).scalar_one()
    if int(total) >= MAX_ITEMS:
        raise _error_limite()
    db.execute(text("""
        insert into liga.listas_items (lista_id, ticker) values (cast(:id as uuid), :ticker)
    """), {"id": str(id), "ticker": ticker})
    return OkOut(ok=True)


@router.delete("/listas/{id}/items/{ticker}", response_model=OkOut)
def borrar_item(id: uuid.UUID, ticker: str, ident: Identidad = Depends(require_usuario),
                db: Session = Depends(db_usuario)) -> OkOut:
    del ident
    _lista_propia(db, id)
    fila = db.execute(text("""
        delete from liga.listas_items
        where lista_id = cast(:id as uuid) and ticker = :ticker returning id
    """), {"id": str(id), "ticker": ticker.strip().upper()}).one_or_none()
    if fila is None:
        raise _no_existe()
    return OkOut(ok=True)


# --- Importación --------------------------------------------------------------------------------


@router.post("/importar/previsualizar")
async def previsualizar_importacion(fichero: UploadFile = File(...),
                                    ident: Identidad = Depends(require_usuario),
                                    db: Session = Depends(db_usuario)) -> dict:
    del ident
    from . import importacion

    max_bytes = int(getattr(importacion, "MAX_BYTES", MAX_BYTES_POR_DEFECTO))
    contenido = await fichero.read(max_bytes + 1)
    if len(contenido) > max_bytes:
        raise HTTPException(422, translate("api_error_seg_fichero_grande"))
    validos = _tickers_validos(db)
    return importacion.previsualizar(fichero.filename or "", contenido, validos)


@router.post("/importar", response_model=ImportarOut)
def confirmar_importacion(body: ImportarIn, ident: Identidad = Depends(require_usuario),
                          db: Session = Depends(db_usuario)) -> ImportarOut:
    from . import importacion

    nombre = _nombre_valido(body.nombre)
    validos = _tickers_validos(db)
    rechazadas: list[dict] = []
    validas: list[dict] = []
    vistos: set[str] = set()
    for indice, fila in enumerate(body.filas):
        numero_fila = fila.fila if fila.fila is not None else indice + 1
        ticker = (fila.ticker or "").strip().upper()
        if not ticker or ticker not in validos:
            rechazadas.append({"fila": numero_fila, "motivo": "ticker_desconocido"})
            continue
        acciones, motivo = _numero_import(fila.acciones)
        if motivo is not None:
            rechazadas.append({"fila": numero_fila, "motivo": motivo})
            continue
        precio, motivo = _numero_import(fila.precio)
        if motivo is not None:
            rechazadas.append({"fila": numero_fila, "motivo": motivo})
            continue
        fecha, motivo = _fecha_import(fila.fecha)
        if motivo is not None:
            rechazadas.append({"fila": numero_fila, "motivo": motivo})
            continue
        assert acciones is not None and precio is not None and fecha is not None
        huella = importacion.huella_fila(
            ticker, format(acciones, "f"), format(precio, "f"), fecha.isoformat())
        if huella in vistos:
            rechazadas.append({"fila": numero_fila, "motivo": "duplicada"})
            continue
        vistos.add(huella)
        validas.append({"fila": numero_fila, "ticker": ticker, "acciones": acciones,
                        "precio": precio, "fecha": fecha, "huella": huella})
    if not validas:
        return ImportarOut(cartera_id=None, importadas=0,
                           rechazadas=[RechazoOut(**r) for r in sorted(
                               rechazadas, key=lambda r: r["fila"])])
    existentes = db.execute(text("""
        select p.hash_fila from liga.compras p
        join liga.carteras_propias c on c.id = p.cartera_id
        where c.usuario_id = (select auth.uid()) and p.origen = 'importada'
          and p.hash_fila is not null
    """)).all()
    hashes = {f.hash_fila for f in existentes}
    aceptadas: list[dict] = []
    for valida in validas:
        if valida["huella"] in hashes:
            rechazadas.append({"fila": valida["fila"], "motivo": "duplicada"})
            continue
        if len(aceptadas) >= MAX_COMPRAS:
            rechazadas.append({"fila": valida["fila"], "motivo": "limite"})
            continue
        hashes.add(valida["huella"])
        aceptadas.append(valida)
    if not aceptadas:
        return ImportarOut(cartera_id=None, importadas=0,
                           rechazadas=[RechazoOut(**r) for r in sorted(
                               rechazadas, key=lambda r: r["fila"])])
    total_carteras = db.execute(text(
        "select count(*) from liga.carteras_propias where usuario_id = (select auth.uid())"
    )).scalar_one()
    if int(total_carteras) >= MAX_CARTERAS:
        raise _error_limite()
    cartera = db.execute(text("""
        insert into liga.carteras_propias (usuario_id, nombre, estrategia_id)
        values (cast(:u as uuid), :nombre, null) returning id::text as id
    """), {"u": ident.uid, "nombre": nombre}).one()
    _insertar_version(db, cartera.id, _hoy_ny() + timedelta(days=1), [])
    params = [{"c": cartera.id, "ticker": v["ticker"], "acciones": v["acciones"],
               "precio": v["precio"], "fecha": v["fecha"], "huella": v["huella"]}
              for v in aceptadas]
    db.execute(text("""
        insert into liga.compras
          (cartera_id, ticker, acciones, precio, fecha, origen, hash_fila)
        values (cast(:c as uuid), :ticker, :acciones, :precio, :fecha, 'importada', :huella)
    """), params)
    _actualizar_pendiente(db, cartera.id)
    db.commit()
    return ImportarOut(
        cartera_id=cartera.id, importadas=len(aceptadas),
        rechazadas=[RechazoOut(**r) for r in sorted(rechazadas, key=lambda r: r["fila"])],
    )


def _numero_import(valor: Any) -> tuple[Decimal | None, str | None]:
    if isinstance(valor, bool) or valor is None:
        return None, "numero_invalido"
    try:
        numero = valor if isinstance(valor, Decimal) else Decimal(str(valor).strip())
    except (InvalidOperation, ValueError):
        return None, "numero_invalido"
    if not numero.is_finite():
        return None, "numero_invalido"
    if numero <= 0:
        return None, "valor_no_positivo"
    return numero, None


def _fecha_import(valor: Any) -> tuple[date | None, str | None]:
    if isinstance(valor, datetime) or valor is None:
        return None, "fecha_invalida"
    if isinstance(valor, date):
        fecha = valor
    elif isinstance(valor, str):
        try:
            fecha = date.fromisoformat(valor.strip())
        except ValueError:
            return None, "fecha_invalida"
    else:
        return None, "fecha_invalida"
    if fecha > _hoy_ny():
        return None, "fecha_futura"
    return fecha, None
