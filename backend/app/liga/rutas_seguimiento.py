"""Seguimiento privado de la cuenta (`/liga/yo/seguimiento`): carteras propias con compras,
listas de empresas y series de comparación contra el S&P 500 o una estrategia enlazada."""

from __future__ import annotations

import json
import math
import threading
import time as tiempo
import uuid
from bisect import bisect_right
from datetime import date, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation, localcontext
from typing import Any, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel, ConfigDict
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import precios
from app.i18n import translate
from app.liga import rendimiento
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
_SEIS = Decimal("0.000001")
FECHA_MINIMA = date(1970, 1, 1)
_CANDADO_SPLITS = threading.Lock()
# ticker -> (caducidad, cubierto_desde, eventos): sin el inicio cubierto, una compra
# anterior a la primera consulta se quedaba sin splits ya cacheados.
_CACHE_SPLITS: dict[str, tuple[float, date, list[tuple[date, Decimal]]]] = {}
_SPLITS_EN_VUELO: set[str] = set()
_SPLITS_DESCARGA_FONDO = True
_SPLITS_TANDA = 20
_SPLITS_MAX_LOTE = 50
_semaforo_splits = threading.BoundedSemaphore(2)


class PrecioTickerOut(BaseModel):
    ticker: str
    nombre: str | None = None
    precio: str | None = None
    hoy_pct: str | None = None


class CarteraResumenOut(BaseModel):
    id: str
    nombre: str
    estrategia_id: str | None
    empresas: int
    valor: str
    dif: str | None = None
    posiciones: list[PrecioTickerOut] = []


class ListaResumenOut(BaseModel):
    id: str
    nombre: str
    empresas: int
    items: list[str]
    precios: list[PrecioTickerOut] = []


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
    tipo: str = "compra"
    acciones: str | None
    acciones_ajustadas: str | None = None
    precio: str | None
    importe: str | None = None
    realizado: str | None = None
    fecha: date
    origen: str


class PosicionSeguimientoOut(BaseModel):
    ticker: str
    nombre: str | None = None
    acciones: str
    precio_medio: str
    precio: str | None = None
    valor: str | None
    hoy_pct: str | None
    total_pct: str | None
    peso: str | None = None
    realizado: str | None = None
    dividendos: str | None = None
    coste_restante: str | None = None
    cerrada: bool = False
    compras: list[CompraOut]
    movimientos: list[CompraOut] = []


class SerieOut(BaseModel):
    c: list[str]
    s: list[str]
    e: list[str]
    excluidas: list[str] = []
    d: list[str] = []
    inicio: str | None = None


class EmpresaBusquedaSeguimientoOut(BaseModel):
    ticker: str
    nombre: str | None = None
    corto: str | None = None
    sector: str | None = None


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
    contenido: str | None = None


class ImportarOut(BaseModel):
    cartera_id: str | None
    importadas: int
    rechazadas: list[RechazoOut]
    omitidas: list[RechazoOut] = []


class CoincidenciaFilaOut(BaseModel):
    ticker: str
    nombre: str | None = None
    acciones: str | None = None
    peso_cartera: str | None = None
    peso_estrategia: str | None = None
    precio: str | None = None
    hoy_pct: str | None = None


class CoincidenciasOut(BaseModel):
    cartera_id: str
    estrategia_id: str | None
    estrategia_nombre: str | None = None
    compartidas: list[CoincidenciaFilaOut] = []
    solo_tuya: list[CoincidenciaFilaOut] = []
    solo_estrategia: list[CoincidenciaFilaOut] = []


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
    fecha: str | date | None = None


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


class MovimientoIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tipo: Literal["compra", "venta", "dividendo"]
    ticker: str
    acciones: str | int | float | Decimal | None = None
    precio: str | int | float | Decimal | None = None
    importe: str | int | float | Decimal | None = None
    fecha: str | date | None = None


class MovimientoPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    acciones: str | int | float | Decimal | None = None
    precio: str | int | float | Decimal | None = None
    importe: str | int | float | Decimal | None = None
    fecha: str | date | None = None


class FilaImportIn(BaseModel):
    ticker: str
    acciones: str | int | float | Decimal | None = None
    precio: str | int | float | Decimal | None = None
    importe: str | int | float | Decimal | None = None
    fecha: str | date
    fila: int | None = None
    tipo: str | None = None


class ImportarIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    nombre: str = "Cartera importada"
    cartera_id: uuid.UUID | None = None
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
    if not numero.is_finite() or numero <= 0 or abs(numero) >= Decimal(10) ** 12:
        raise HTTPException(422, translate("api_error_seg_numero"))
    with localcontext() as ctx:
        ctx.prec = 60
        try:
            ajustado = numero.quantize(_SEIS)
        except InvalidOperation:
            raise HTTPException(422, translate("api_error_seg_numero")) from None
    if ajustado != numero:
        raise HTTPException(422, translate("api_error_seg_numero"))
    return numero


def _decimal6(valor: Decimal) -> Decimal:
    with localcontext() as ctx:
        ctx.prec = 60
        return valor.quantize(_SEIS, rounding=ROUND_HALF_UP).normalize()


def _ultimo_dia_laborable(fecha: date) -> date:
    # Sin fecha manda el ultimo dia de bolsa: un sabado por defecto no se puede guardar.
    while fecha.weekday() >= 5:
        fecha -= timedelta(days=1)
    return fecha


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
    if fecha > _hoy_ny() or fecha < FECHA_MINIMA or fecha.weekday() >= 5:
        raise HTTPException(422, translate("api_error_seg_fecha"))
    return fecha


def _candado_usuario(db: Session, clave: str) -> None:
    # Serializa el conteo y la inserción por cuenta: sin esto, las peticiones a la vez se cuelan.
    db.execute(text("select pg_advisory_xact_lock(hashtextextended(:k, 0))"), {"k": clave})


_FOTO_COMPLETA = """
    select id from public.foto where estado = 'completa'
    order by fin desc nulls last, id desc limit 1
"""
_SNAPSHOT = """
    select s.ticker, s.name, s.sector, s.market_cap_usd
    from public.fundamentals_snapshot s
    join (select ticker, max(id) as ultimo from public.fundamentals_snapshot
          where foto_id = :f group by ticker) u on u.ultimo = s.id
    where s.foto_id = :f and s.currency = 'USD'
"""
_NOMBRE_SPY = "SPDR S&P 500 ETF Trust"


def _foto_completa_id(db: Session) -> int | None:
    valor = db.execute(text(_FOTO_COMPLETA)).scalar()
    return int(valor) if valor is not None else None


def _variantes_ticker(limpio: str) -> list[str]:
    # El snapshot escribe BRK-B: caben punto, barra y guion como separador de clase.
    return list(dict.fromkeys((
        limpio, limpio.replace(".", "-"), limpio.replace("/", "-"),
        limpio.replace("-", "/"), limpio.replace("-", "."),
        limpio.replace(".", "/"), limpio.replace("/", "."))))


def _es_ticker_valido(db: Session, ticker: str) -> bool:
    # F8: vale cualquier empresa USD del snapshot completo, mas SPY; se pregunta solo por este.
    limpio = str(ticker).strip().upper()
    if not limpio:
        return False
    if limpio == "SPY":
        return True
    sistema = fabrica_sistema()
    try:
        foto_id = _foto_completa_id(sistema)
        if foto_id is None:
            return False
        return sistema.execute(text(
            _SNAPSHOT + " and upper(s.ticker) = :t limit 1"),
            {"f": foto_id, "t": limpio}).one_or_none() is not None
    except Exception:
        return False
    finally:
        sistema.close()


def _tickers_validos(db: Session, tickers: list[str] | None = None) -> set[str]:
    # Sin lista devuelve el conjunto entero (solo para quien de verdad lo necesita);
    # con lista, la pregunta va en SQL acotada a esos tickers (F8).
    del db
    sistema = fabrica_sistema()
    try:
        foto_id = _foto_completa_id(sistema)
        if foto_id is None:
            return {"SPY"}
        if tickers is None:
            filas = sistema.execute(text(_SNAPSHOT), {"f": foto_id}).all()
            return {"SPY"} | {str(f.ticker).upper() for f in filas}
        pedidos = sorted({str(t).strip().upper() for t in tickers if str(t).strip()})
        salida = {"SPY"} & set(pedidos)
        if pedidos:
            # Se pregunta por las variantes (BRK.B tambien vive en el snapshot como BRK-B).
            expandidas = sorted({v for t in pedidos for v in _variantes_ticker(t)})
            filas = sistema.execute(text(
                _SNAPSHOT + " and upper(s.ticker) = any(:ts)"),
                {"f": foto_id, "ts": expandidas}).all()
            salida |= {str(f.ticker).upper() for f in filas}
        return salida
    except Exception:
        return {"SPY"} & {str(t).strip().upper() for t in (tickers or [])}
    finally:
        sistema.close()


class _NombresImportacion(dict):
    """Nombre normalizado a ticker: exacto primero y prefijo despues, como la busqueda en SQL."""

    def __init__(self, exactos: dict[str, str],
                 ordenados: list[tuple[str, str]]) -> None:
        super().__init__(exactos)
        self._ordenados = ordenados

    def get(self, clave: str, por_defecto=None):  # noqa: ANN201, ANN001
        if dict.__contains__(self, clave):
            return dict.__getitem__(self, clave)
        prefijo = clave + " "
        for nombre_clave, ticker in self._ordenados:
            if nombre_clave.startswith(prefijo):
                return ticker
        return por_defecto


def _cargar_snapshot_importacion() -> tuple[set[str], _NombresImportacion]:
    # Una sola exploracion del snapshot por vista previa, no una por nombre o ticker.
    from .importacion import _clave_nombre

    exactos_spy = {"spy": "SPY", "spdr s p 500 etf trust": "SPY", "s p 500": "SPY"}
    sistema = fabrica_sistema()
    try:
        foto_id = _foto_completa_id(sistema)
        if foto_id is None:
            return {"SPY"}, _NombresImportacion(dict(exactos_spy), [])
        filas = sistema.execute(text(_SNAPSHOT), {"f": foto_id}).all()
    except Exception:
        return {"SPY"}, _NombresImportacion(dict(exactos_spy), [])
    finally:
        sistema.close()
    validos = {"SPY"}
    por_cap: list[tuple[str, str, object]] = []
    for fila in filas:
        ticker = str(fila.ticker).upper()
        validos.add(ticker)
        clave = _clave_nombre(fila.name or "")
        if clave:
            por_cap.append((clave, ticker, fila.market_cap_usd))
    por_cap.sort(key=lambda x: (x[2] is None, -(x[2] or 0)))
    exactos = dict(exactos_spy)
    for clave, ticker, _cap in por_cap:
        exactos.setdefault(clave, ticker)
    return validos, _NombresImportacion(
        exactos, [(clave, ticker) for clave, ticker, _cap in por_cap])


def _nombres_empresas(tickers: list[str]) -> dict[str, str]:
    if not tickers:
        return {}
    buscados = {str(t).strip().upper() for t in tickers if str(t).strip()}
    salida: dict[str, str] = {}
    if "SPY" in buscados:
        salida["SPY"] = _NOMBRE_SPY
    sistema = fabrica_sistema()
    try:
        foto_id = _foto_completa_id(sistema)
        if foto_id is None:
            return salida
        filas = sistema.execute(text(
            _SNAPSHOT + " and upper(s.ticker) = any(:ts)"),
            {"f": foto_id, "ts": sorted(buscados)}).all()
        for fila in filas:
            ticker = str(fila.ticker).upper()
            nombre = _nombre_corto(ticker, fila.name)
            if nombre:
                salida[ticker] = nombre
        return salida
    except Exception:
        return salida
    finally:
        sistema.close()


def _nombre_corto(ticker: str, nombre: object) -> str:
    from .nombres_empresas import corto

    texto = str(nombre).strip() if nombre else ""
    return corto(ticker, texto or ticker)


def _buscar_en_snapshot(termino: str) -> list[dict]:
    """Busca en SQL dentro del snapshot completo USD; SPY se mezcla si encaja."""
    limpio = termino.strip().lower()
    salida: list[dict] = []
    sistema = fabrica_sistema()
    try:
        foto_id = _foto_completa_id(sistema)
        if foto_id is not None:
            # BRK.B y BRK/B tambien son BRK-B en el snapshot: se busca por todas las variantes.
            variantes = _variantes_ticker(limpio.upper())
            filas = sistema.execute(text(
                _SNAPSHOT + """
                  and (upper(s.ticker) = any(:exactos) or upper(s.ticker) like any(:prefijos)
                       or upper(s.ticker) like any(:contiene) or lower(s.name) like :nombre)
                  order by case when upper(s.ticker) = any(:exactos) then 0
                                when upper(s.ticker) like any(:prefijos) then 1
                                when upper(s.ticker) like any(:contiene) then 2 else 3 end,
                           s.market_cap_usd desc nulls last, s.ticker
                  limit 8
                """),
                {"f": foto_id, "exactos": variantes,
                 "prefijos": [v + "%" for v in variantes],
                 "contiene": ["%" + v + "%" for v in variantes if len(v) >= 3],
                 "nombre": "%" + limpio + "%"}).all()
            for fila in filas:
                corto_nombre = _nombre_corto(str(fila.ticker).upper(), fila.name)
                salida.append({"ticker": str(fila.ticker).upper(), "nombre": corto_nombre,
                               "corto": corto_nombre, "sector": fila.sector})
    except Exception:
        salida = []
    finally:
        sistema.close()
    if "SPY" not in {e["ticker"] for e in salida}:
        if limpio == "spy":
            salida.insert(0, {"ticker": "SPY", "nombre": _NOMBRE_SPY,
                              "corto": _NOMBRE_SPY, "sector": None})
        elif "spy" in limpio or limpio in _NOMBRE_SPY.lower():
            if len(salida) < 8:
                salida.append({"ticker": "SPY", "nombre": _NOMBRE_SPY,
                               "corto": _NOMBRE_SPY, "sector": None})
    return salida[:8]


def _ticker_valido(ticker: str | None, validos: set[str]) -> str:
    # Devuelve la forma del snapshot (BRK-B), no la tecleada (BRK.B o BRK/B).
    for variante in _variantes_ticker((ticker or "").strip().upper()):
        if variante in validos:
            return variante
    raise HTTPException(422, translate("api_error_seg_ticker"))


def _ticker_valido_db(db: Session, ticker: str | None) -> str:
    limpio = (ticker or "").strip().upper()
    if not limpio:
        raise HTTPException(422, translate("api_error_seg_ticker"))
    # Se guarda la forma del snapshot (BRK-B), no la tecleada (BRK.B o BRK/B).
    for variante in _variantes_ticker(limpio):
        if _es_ticker_valido(db, variante):
            return variante
    raise HTTPException(422, translate("api_error_seg_ticker"))


def _fmt(d: Decimal) -> str:
    # Al enviar se redondea: sin esto salen decimales de float con 20 cifras.
    with localcontext() as ctx:
        ctx.prec = 60
        return format(d.quantize(_SEIS, rounding=ROUND_HALF_UP).normalize(), "f")


def _fmt_importe(d: Decimal) -> str:
    with localcontext() as ctx:
        ctx.prec = 60
        return format(d.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP).normalize(), "f")


def _fmt_precio(d: Decimal) -> str:
    with localcontext() as ctx:
        ctx.prec = 60
        return format(d.quantize(_CUATRO, rounding=ROUND_HALF_UP).normalize(), "f")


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
        crudos = p.get("lotes") if isinstance(p.get("lotes"), list) else []
        lotes = sorted(
            (str(lote.get("fecha", "")),
             format(_decimal_de(lote.get("acciones", 0)).normalize(), "f"))
            for lote in crudos if isinstance(lote, dict))
        salida.append({"ticker": str(p["ticker"]).upper(),
                       "acciones": format(acciones.normalize(), "f"),
                       "lotes": [{"acciones": a, "fecha": f} for f, a in lotes]})
    return sorted(salida, key=lambda p: p["ticker"])


def _json_posiciones(posiciones: list[dict]) -> str:
    return json.dumps(_posiciones_canonicas(posiciones), sort_keys=True, separators=(",", ":"))


def _estrategia_propia(db: Session, estrategia_id: uuid.UUID | None) -> str | None:
    if estrategia_id is None:
        return None
    fila = db.execute(text("""
        select id::text as id, estado from liga.estrategias
        where id = cast(:e as uuid) and dueno_id = (select auth.uid())
    """), {"e": str(estrategia_id)}).one_or_none()
    if fila is None or getattr(fila, "estado", None) == "borrador":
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
    hoy = _hoy_ny()
    for ticker, datos in fresco.items():
        if datos.get("precio") is None:
            continue
        # Sin barra de hoy no hay variación de hoy: la de la sesión anterior no lo es (B28).
        dia_dato = datos.get("dia")
        hoy_pct = None if dia_dato is not None and dia_dato != hoy \
            else _decimal_de(datos.get("hoy_pct", Decimal(0)))
        salida[ticker] = {
            "precio": _decimal_de(datos["precio"]),
            "hoy_pct": hoy_pct,
        }
    faltan = [t for t in tickers if t not in salida]
    if faltan:
        cierres = _leer_cierres(faltan, hoy - timedelta(days=21), hoy)
        for ticker, serie in cierres.items():
            if not serie:
                continue
            ultimo = serie[-1]
            if ultimo.dia != hoy:
                hoy_pct = None
            elif len(serie) >= 2:
                anterior = serie[-2]
                hoy_pct = rentabilidad_sp(serie, anterior.dia, ultimo.dia)
            else:
                hoy_pct = Decimal(0)
            salida[ticker] = {
                "precio": _decimal_de(ultimo.cierre),
                "hoy_pct": hoy_pct,
            }
    return salida, (_hora_actual() if salida else None)


def _splits_desde_acotado(desde: date) -> date:
    # Sin suelo, una compra de 1970 pide millones de filas de cierres en segundo plano.
    hoy = _hoy_ny()
    try:
        minimo = hoy.replace(year=hoy.year - 20)
    except ValueError:
        minimo = hoy.replace(year=hoy.year - 20, day=28)
    return max(desde, minimo)


def _leer_cierres_por_tandas(tickers: list[str], desde: date,
                             hasta: date) -> dict[str, list]:
    salida: dict[str, list] = {}
    for inicio in range(0, len(tickers), 50):
        salida.update(_leer_cierres(tickers[inicio:inicio + 50], desde, hasta))
    return salida


def _descargar_splits_lote(tickers: list[str], desde: date,
                           liberar_semaforo: bool = False) -> None:
    # Descarga por tandas y ticker a ticker: un cierre malo no puede abortar el lote.
    desde = _splits_desde_acotado(desde)
    sistema = fabrica_sistema()
    try:
        for inicio in range(0, len(tickers), _SPLITS_TANDA):
            lote = tickers[inicio:inicio + _SPLITS_TANDA]
            try:
                cierres = precios.descargar(lote, desde)
            except Exception:
                continue
            for ticker in lote:
                try:
                    serie = [c for c in (cierres.get(ticker) or [])
                             if math.isfinite(c.cierre) and c.cierre > 0]
                    if not serie:
                        continue
                    precios.guardar(sistema, ticker, serie)
                    eventos = [(c.dia, _decimal_de(c.split)) for c in serie
                               if c.split and c.split != 1.0]
                    with _CANDADO_SPLITS:
                        _CACHE_SPLITS[ticker] = (
                            tiempo.monotonic() + 86_400, desde, eventos)
                except Exception:
                    # Sin rollback, la sesion queda envenenada y el resto del lote falla igual.
                    sistema.rollback()
                    continue
    finally:
        with _CANDADO_SPLITS:
            _SPLITS_EN_VUELO.difference_update(tickers)
        if liberar_semaforo:
            _semaforo_splits.release()
        sistema.close()


def _lanzar_descarga_splits_lote(tickers: list[str], desde: date) -> None:
    if not _SPLITS_DESCARGA_FONDO or not tickers:
        return
    with _CANDADO_SPLITS:
        nuevos = [t for t in tickers if t not in _SPLITS_EN_VUELO][:_SPLITS_MAX_LOTE]
    if not nuevos or not _semaforo_splits.acquire(blocking=False):
        return
    with _CANDADO_SPLITS:
        nuevos = [t for t in nuevos if t not in _SPLITS_EN_VUELO]
        _SPLITS_EN_VUELO.update(nuevos)
    if not nuevos:
        _semaforo_splits.release()
        return
    threading.Thread(target=_descargar_splits_lote, args=(nuevos, desde, True),
                     name="seguimiento-splits-lote", daemon=True).start()


def _splits_por_ticker(tickers: list[str], desde: date) -> dict[str, list[tuple[date, Decimal]]]:
    """Splits guardados desde `desde`; lo que falte se pide a Yahoo en segundo plano."""
    if not tickers:
        return {}
    desde = _splits_desde_acotado(desde)
    hoy = _hoy_ny()
    ahora = tiempo.monotonic()
    salida: dict[str, list[tuple[date, Decimal]]] = {}
    faltan: list[str] = []
    for ticker in sorted(set(tickers)):
        # Primero la cache: solo se lee la BD si no cubre el `desde` pedido.
        with _CANDADO_SPLITS:
            cacheado = _CACHE_SPLITS.get(ticker)
        if cacheado and cacheado[0] > ahora and cacheado[1] <= desde:
            salida[ticker] = [(d, f) for d, f in cacheado[2] if d > desde]
        else:
            faltan.append(ticker)
    por_descargar: list[str] = []
    if faltan:
        # Margen atras: si la serie leida empieza en `desde` o antes, la cobertura es real;
        # un hueco de dias tras `desde` puede esconder un split (el de 10 dias lo escondia).
        lectura_desde = desde - timedelta(days=15)
        try:
            cierres = _leer_cierres_por_tandas(faltan, lectura_desde, hoy)
        except Exception:
            cierres = {}
        for ticker in faltan:
            serie = cierres.get(ticker) or []
            eventos_todos = [(c.dia, _decimal_de(c.split)) for c in serie
                             if c.split and c.split != 1.0]
            salida[ticker] = [(d, f) for d, f in eventos_todos if d > desde]
            if serie:
                with _CANDADO_SPLITS:
                    _CACHE_SPLITS[ticker] = (ahora + 3600, serie[0].dia, eventos_todos)
            # Sin serie no se cachea cobertura: lo que el cupo o el semaforo descarto
            # tiene que poder reintentarse en la peticion siguiente.
            if not serie or serie[0].dia > desde:
                por_descargar.append(ticker)
    _lanzar_descarga_splits_lote(por_descargar, desde)
    return salida


# Orden unico de movimientos: por fecha y, el mismo dia, compras antes que ventas.
_ORDEN_MOVS = "fecha, case when tipo = 'venta' then 1 else 0 end, creada_en, id"


def _factor_splits(eventos: list[tuple[date, Decimal]], fecha_compra: date,
                   hasta: date | None = None) -> Decimal:
    factor = Decimal(1)
    for dia, valor in eventos:
        if dia > fecha_compra and (hasta is None or dia <= hasta):
            factor *= valor
    return factor


def _factor_a_base(eventos: list[tuple[date, Decimal]], fecha: date, base_t: date) -> Decimal:
    # Acciones crudas de `fecha` en unidades del dia base del ticker: si la compra es
    # posterior al split, se divide; el nivel ajustado ya lleva el split aplicado.
    if fecha <= base_t:
        return _factor_splits(eventos, fecha, base_t)
    divisor = _factor_splits(eventos, base_t, fecha)
    return Decimal(1) / divisor if divisor else Decimal(1)


def _insertar_version(db: Session, cartera_id: str, vigente_desde: date,
                      posiciones: list[dict]) -> None:
    # clock_timestamp, no now(): dos versiones en la misma transaccion no pueden empatar.
    db.execute(text("""
        insert into liga.carteras_versiones (cartera_id, vigente_desde, posiciones, creada_en)
        values (cast(:c as uuid), :fecha, cast(:pos as jsonb), clock_timestamp())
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
    ahora = _ahora_ny()
    objetivo = _objetivo_cambios(ahora)
    filas = db.execute(text(f"""
        select ticker, acciones, fecha, tipo from liga.compras
        where cartera_id = cast(:c as uuid) order by ticker, {_ORDEN_MOVS}
    """), {"c": cartera_id}).all()
    # Lotes crudos: los splits se aplican al leer la curva, cuando ya han llegado (no al guardar).
    # La venta consume los lotes mas viejos primero, convertida a las unidades de cada lote.
    splits_pend = _splits_por_ticker(
        sorted({str(f.ticker).upper() for f in filas}),
        min((f.fecha for f in filas), default=objetivo)) if filas else {}
    por_ticker: dict[str, dict] = {}
    for f in filas:
        entrada = por_ticker.setdefault(
            str(f.ticker).upper(), {"acciones": Decimal(0), "lotes": []})
        tipo = _tipo_movimiento(f)
        if tipo == "dividendo":
            continue
        crudas = _decimal_de(f.acciones) if f.acciones is not None else Decimal(0)
        if tipo == "venta":
            eventos = splits_pend.get(str(f.ticker).upper(), [])
            restante = crudas
            while restante > 0 and entrada["lotes"]:
                lote = entrada["lotes"][0]
                factor = _factor_splits(eventos, lote["_fecha"], f.fecha)
                en_venta = lote["_crudas"] * factor
                if en_venta <= restante:
                    restante -= en_venta
                    entrada["acciones"] -= lote["_crudas"]
                    entrada["lotes"].pop(0)
                else:
                    consumido = restante / factor if factor else restante
                    lote["_crudas"] -= consumido
                    lote["acciones"] = _decimal6(lote["_crudas"])
                    entrada["acciones"] -= consumido
                    restante = Decimal(0)
            continue
        entrada["acciones"] += crudas
        entrada["lotes"].append({"acciones": _decimal6(crudas), "_crudas": crudas,
                                 "_fecha": f.fecha, "fecha": f.fecha.isoformat()})
    for entrada in por_ticker.values():
        for lote in entrada["lotes"]:
            lote.pop("_crudas", None)
            lote.pop("_fecha", None)
    posiciones = [{"ticker": t, "acciones": _decimal6(v["acciones"]), "lotes": v["lotes"]}
                  for t, v in sorted(por_ticker.items()) if v["lotes"]]
    # Siempre INSERT: authenticated no tiene UPDATE aqui (B1) y la ultima version manda (B24).
    ultima = db.execute(text("""
        select posiciones from liga.carteras_versiones
        where cartera_id = cast(:c as uuid) and vigente_desde = :objetivo
        order by creada_en desc limit 1
    """), {"c": cartera_id, "objetivo": objetivo}).one_or_none()
    if ultima is not None and \
            _posiciones_canonicas(_posiciones(ultima.posiciones)) == \
            _posiciones_canonicas(posiciones):
        return
    _insertar_version(db, cartera_id, objetivo, posiciones)


def _fecha_de_lote(valor: Any) -> date:
    if isinstance(valor, date) and not isinstance(valor, datetime):
        return valor
    return date.fromisoformat(str(valor)[:10])


def _ajustar_posiciones_version(posiciones: list[dict],
                                hasta: date,
                                splits_precargados: dict | None = None) -> list[dict]:
    # La version guarda lotes crudos: al leer se aplica el split ya descargado, no el de al guardar.
    con_lotes = [p for p in posiciones
                 if isinstance(p.get("lotes"), list) and p.get("lotes")]
    if not con_lotes:
        return posiciones
    desde = min(_fecha_de_lote(lote["fecha"]) for p in con_lotes for lote in p["lotes"])
    splits = splits_precargados if splits_precargados is not None else _splits_por_ticker(
        sorted({str(p["ticker"]).upper() for p in con_lotes}), desde)
    salida = []
    for p in posiciones:
        if p not in con_lotes:
            salida.append(p)
            continue
        ticker = str(p["ticker"]).upper()
        ajustadas = sum((_decimal_de(lote["acciones"]) * _factor_a_base(
            splits.get(ticker, []), _fecha_de_lote(lote["fecha"]), hasta)
            for lote in p["lotes"]), Decimal(0))
        salida.append({**p, "acciones": _decimal6(ajustadas)})
    return salida


def _tipo_movimiento(fila: Any) -> str:
    # Filas de meses anteriores no traen tipo: son compras, como siempre fueron.
    tipo = getattr(fila, "tipo", None)
    return tipo if tipo in ("compra", "venta", "dividendo") else "compra"


def _movimiento_dict(fila: Any) -> dict:
    tipo = _tipo_movimiento(fila)
    def _dec(campo: str) -> Decimal | None:
        valor = getattr(fila, campo, None)
        return _decimal_de(valor) if valor is not None else None

    return {
        "id": str(getattr(fila, "id", "")), "tipo": tipo, "ticker": str(fila.ticker).upper(),
        "acciones": _dec("acciones"), "precio": _dec("precio"), "importe": _dec("importe"),
        "fecha": fila.fecha, "origen": getattr(fila, "origen", "manual"), "fila": fila,
    }


def _hesion_cartera(db: Session, compras: list[Any]) -> list[dict]:
    # Coste medio ponderado: la venta descuenta al precio medio vigente en su fecha
    # y lo realizado queda fijado; los splits ajustan acciones y precio medio a la vez.
    por_ticker: dict[str, list[Any]] = {}
    for compra in compras:
        por_ticker.setdefault(compra.ticker, []).append(compra)
    splits: dict[str, list[tuple[date, Decimal]]] = {}
    if compras:
        desde = min(c.fecha for c in compras if getattr(c, "fecha", None) is not None)
        splits = _splits_por_ticker(sorted(por_ticker), desde)
    posiciones = []
    for ticker in sorted(por_ticker):
        grupo = sorted(por_ticker[ticker], key=lambda c: (
            c.fecha, _tipo_movimiento(c) == "venta",
            str(getattr(c, "creada_en", "")), str(getattr(c, "id", ""))))
        eventos = splits.get(ticker, [])
        acciones = Decimal(0)
        coste = Decimal(0)
        realizado = Decimal(0)
        dividendos = Decimal(0)
        coste_historico = Decimal(0)
        ajustadas: dict[str, Decimal] = {}
        movimientos: list[dict] = []
        ult_venta: date | None = None
        for c in grupo:
            tipo = _tipo_movimiento(c)
            mov = _movimiento_dict(c)
            factor = _factor_splits(eventos, c.fecha) if c.fecha else Decimal(1)
            if tipo == "compra":
                cantidad = _decimal_de(c.acciones) * factor
                ajustadas[str(c.id)] = cantidad
                acciones += cantidad
                coste += _decimal_de(c.acciones) * _decimal_de(c.precio)
                coste_historico += _decimal_de(c.acciones) * _decimal_de(c.precio)
            elif tipo == "venta":
                # La venta tambien lleva su cantidad ajustada: sin ella la
                # vista previa mezcla unidades distintas.
                ajustadas[str(c.id)] = _decimal_de(c.acciones) * factor
                precio_venta = _decimal_de(c.precio) / factor if factor else _decimal_de(c.precio)
                medio_vigente = coste / acciones if acciones > 0 else Decimal(0)
                vendidas = min(_decimal_de(c.acciones) * factor, acciones)
                res_venta = vendidas * (precio_venta - medio_vigente)
                mov["realizado"] = res_venta
                realizado += res_venta
                coste -= vendidas * medio_vigente
                acciones -= vendidas
                if acciones <= Decimal("0.000000001"):
                    acciones = Decimal(0)
                    coste = Decimal(0)
                ult_venta = c.fecha
            elif getattr(c, "importe", None) is not None:
                dividendos += _decimal_de(c.importe)
            movimientos.append(mov)
        with localcontext() as ctx:
            ctx.prec = 28
            medio = coste / acciones if acciones else Decimal(0)
        posiciones.append({
            "ticker": ticker, "acciones": _decimal6(acciones),
            "precio_medio": _decimal6(medio), "compras": [c for c in grupo
                                                          if _tipo_movimiento(c) == "compra"],
            "ajustadas": ajustadas, "movimientos": movimientos,
            "coste_restante": _decimal6(coste), "realizado": _decimal6(realizado),
            "dividendos": _decimal6(dividendos), "coste_historico": _decimal6(coste_historico),
            "cerrada": acciones <= 0, "ult_venta": ult_venta,
            "splits": eventos,
        })
    return posiciones


def _movs_ticker_cartera(db: Session, cartera_id: str, ticker: str) -> list[dict]:
    filas = db.execute(text(f"""
        select id::text as id, ticker, tipo, acciones, precio, importe, fecha, origen
        from liga.compras where cartera_id = cast(:c as uuid) and ticker = :ticker
        order by {_ORDEN_MOVS}
    """), {"c": cartera_id, "ticker": ticker}).all()
    return [{"id": str(f.id), "tipo": _tipo_movimiento(f), "fecha": f.fecha,
             "acciones": _decimal_de(f.acciones) if f.acciones is not None else Decimal(0)}
            for f in filas]


def _hay_negativos(movs: list[dict], splits: dict[str, list]) -> bool:
    # Repeticion cronologica por ticker: compras antes que ventas el mismo dia y
    # cantidades convertidas con los splits hasta cada venta. Nunca por debajo de cero.
    por_ticker: dict[str, list[dict]] = {}
    for m in movs:
        if m["tipo"] != "dividendo":
            por_ticker.setdefault(str(m["ticker"]).upper(), []).append(m)
    for ticker, lista in por_ticker.items():
        eventos = splits.get(ticker, [])
        ordenados = [m for _, m in sorted(
            enumerate(lista), key=lambda p: (p[1]["fecha"], p[1]["tipo"] == "venta", p[0]))]
        disponibles = Decimal(0)
        vigente: date | None = None
        for m in ordenados:
            if vigente is None:
                vigente = m["fecha"]
            if m["fecha"] > vigente:
                disponibles *= _factor_splits(eventos, vigente, m["fecha"])
                vigente = m["fecha"]
            if m["tipo"] == "compra":
                disponibles += _decimal_de(m["acciones"])
            else:
                disponibles -= _decimal_de(m["acciones"])
                if disponibles < Decimal("-0.000001"):
                    return True
    return False


def _comprobar_sin_negativos(db: Session, cartera_id: str, ticker: str,
                               movs: list[dict]) -> None:
    if not movs:
        return
    splits = _splits_por_ticker([ticker], min(m["fecha"] for m in movs))
    con_ticker = [{**m, "ticker": ticker} for m in movs]
    if _hay_negativos(con_ticker, splits):
        raise HTTPException(422, translate("api_error_seg_venta_supera"))


def _filtrar_ventas_invalidas(existentes: list[dict], propuestas: list[dict],
                               splits: dict[str, list]) -> set[int]:
    # Repaso cronologico (compras antes que ventas el mismo dia, con splits) de lo
    # que ya habia mas lo que entra: devuelve las filas de venta sin respaldo.
    # Una venta importada tampoco vale si deja negativa una venta posterior que ya
    # existia: se retira la ultima propuesta que la precede y se repite el repaso.
    # La baja se clavea por posicion interna: el `fila` lo pone el cliente y puede repetirse.
    def clave(p: dict) -> int:
        return int(p.get("_pos", p["fila"]))

    bajas: set[int] = set()
    while True:
        vivas = [p for p in propuestas if clave(p) not in bajas]
        nuevas: set[int] = set()
        negativas: dict[str, date] = {}
        combinados = [{**m, "propuesta": False} for m in existentes] + \
            [{**m, "propuesta": True} for m in vivas]
        por_ticker: dict[str, list[dict]] = {}
        for m in combinados:
            if m["tipo"] != "dividendo":
                por_ticker.setdefault(str(m["ticker"]).upper(), []).append(m)
        for ticker, lista in por_ticker.items():
            eventos = splits.get(ticker, [])
            ordenados = [m for _, m in sorted(
                enumerate(lista), key=lambda p: (p[1]["fecha"], p[1]["tipo"] == "venta", p[0]))]
            disponibles = Decimal(0)
            vigente: date | None = None
            for m in ordenados:
                if vigente is None:
                    vigente = m["fecha"]
                if m["fecha"] > vigente:
                    disponibles *= _factor_splits(eventos, vigente, m["fecha"])
                    vigente = m["fecha"]
                cantidad = _decimal_de(m["acciones"])
                if m["tipo"] == "compra":
                    disponibles += cantidad
                elif m["propuesta"] and cantidad > disponibles + Decimal("0.000001"):
                    nuevas.add(clave(m))
                else:
                    if not m["propuesta"] and cantidad > disponibles + Decimal("0.000001"):
                        negativas.setdefault(ticker, m["fecha"])
                    disponibles -= cantidad
        bajas |= nuevas
        # Cada ticker negativa se resuelve por su cuenta: la de otro ticker,
        # previa o sin respaldo, no tapa la cascada de esta.
        retirada = False
        for ticker_neg, fecha_neg in negativas.items():
            candidatas = [p for p in vivas if p["tipo"] == "venta"
                          and str(p["ticker"]).upper() == ticker_neg
                          and p["fecha"] <= fecha_neg]
            if candidatas:
                bajas.add(clave(max(candidatas, key=lambda p: (p["fecha"], clave(p)))))
                retirada = True
                break
        if not retirada:
            # Toda negativa ya venia de antes: no se toca lo existente ni lo que entra.
            return bajas


def _fila_movimiento(db: Session, cartera_id: str, mov_id: str) -> Any:
    return db.execute(text("""
        select id::text as id, ticker, tipo, acciones, precio, importe, fecha, origen
        from liga.compras
        where id = cast(:m as uuid) and cartera_id = cast(:c as uuid)
    """), {"m": mov_id, "c": cartera_id}).one_or_none()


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
        # Sin cierre en la base (salio a bolsa despues): entra desde su primer cierre.
        return [c for c in serie if c.dia > base]
    ultimo = previos[-1]
    return [precios.Cierre(base, ultimo.cierre), *[c for c in serie if c.dia > base]]


def _nivel_en(puntos: list[tuple[date, float]], dia: date) -> float:
    fechas = [p[0] for p in puntos]
    i = bisect_right(fechas, dia) - 1
    if i < 0:
        return puntos[0][1]
    return puntos[i][1]


def _subcierres(precargados: dict[str, list], tickers: list[str],
                desde: date, hasta: date) -> dict[str, list]:
    salida: dict[str, list] = {}
    for ticker in tickers:
        puntos = [c for c in precargados.get(ticker, []) if desde <= c.dia <= hasta]
        if puntos:
            salida[ticker] = puntos
    return salida


def _serie_twr(db: Session, desde: date, posiciones: list[dict], hasta: date,
               cierres_precargados: dict | None = None,
               splits_precargados: dict | None = None,
               ) -> tuple[list[date], list[Decimal], list[str]]:
    # Cada dia rinde lo que rindieron las posiciones abiertas al cierre anterior,
    # ponderadas por su valor a ese cierre: lo operado hoy cuenta desde manana.
    # El indice ajustado ya lleva splits y dividendos; ni el precio operado ni el
    # dividendo anotado entran en la curva (si en coste y realizado, por su precio real).
    movs_por_ticker: dict[str, list[dict]] = {}
    for p in posiciones:
        ticker = str(p["ticker"]).upper()
        for m in p.get("movimientos") or []:
            movs_por_ticker.setdefault(ticker, []).append(m)
    tickers = sorted(movs_por_ticker)
    if not tickers:
        return [], [], []
    cierres = (_subcierres(cierres_precargados, [*tickers, "SPY"], desde, hasta)
               if cierres_precargados is not None
               else _cierres(db, [*tickers, "SPY"], desde, hasta))
    dias = [c.dia for c in cierres.get("SPY", []) if desde <= c.dia <= hasta]
    if not dias:
        return [], [], []
    base = dias[0]
    desde_movs = min((m["fecha"] for ms in movs_por_ticker.values() for m in ms
                      if m.get("fecha") is not None), default=desde)
    splits = splits_precargados if splits_precargados is not None else \
        _splits_por_ticker(tickers, desde_movs)
    curvas: dict[str, tuple[list, list[tuple[date, float]]]] = {}
    excluidas: list[str] = []
    for ticker in tickers:
        con_base = _con_base(cierres.get(ticker, []), base)
        if not con_base:
            excluidas.append(ticker)
            continue
        niveles = precios.indice(con_base, dividendos=1.0)
        curvas[ticker] = (con_base, sorted(niveles.items()))
    if not curvas:
        return [], [], excluidas
    incluidos = sorted(curvas)

    def acciones_en(ticker: str, dia: date) -> Decimal:
        # Acciones abiertas al cierre de `dia`, en las unidades de ese dia (con splits).
        eventos = splits.get(ticker, [])
        total = Decimal(0)
        for m in movs_por_ticker.get(ticker, []):
            if m.get("fecha") is None or m["fecha"] > dia:
                continue
            if m["tipo"] == "dividendo":
                continue
            cantidad = _decimal_de(m["acciones"]) * _factor_splits(eventos, m["fecha"], dia)
            total += cantidad if m["tipo"] == "compra" else -cantidad
        return total

    with localcontext() as ctx:
        ctx.prec = 28
        salida: list[Decimal] = [Decimal(0)]
        nivel = Decimal(1)
        for i in range(1, len(dias)):
            previo, dia = dias[i - 1], dias[i]
            total_previo = Decimal(0)
            ponderado = Decimal(0)
            for t in incluidos:
                acciones = acciones_en(t, previo)
                if acciones <= Decimal("0.000000001"):
                    continue
                serie, puntos = curvas[t]
                cierre_previo = precios.cierre_en(serie, previo)
                if cierre_previo is None:
                    # Sin cierre a fecha del previo (salida a bolsa posterior):
                    # ese ticker aun no pesa; jamas se valora con un cierre futuro.
                    continue
                valor_previo = acciones * _decimal_de(cierre_previo)
                nivel_previo = _decimal_de(_nivel_en(puntos, previo))
                if nivel_previo == 0:
                    continue
                rendimiento = _decimal_de(_nivel_en(puntos, dia)) / nivel_previo - Decimal(1)
                total_previo += valor_previo
                ponderado += valor_previo * rendimiento
            if total_previo > 0:
                nivel *= Decimal(1) + ponderado / total_previo
            salida.append((nivel - Decimal(1)) * Decimal(100))
    return dias, salida, excluidas


def _serie_cartera(db: Session, desde: date, posiciones: list[dict],
                   hasta: date,
                   cierres_precargados: dict | None = None,
                   splits_precargados: dict | None = None,
                   ) -> tuple[list[date], list[Decimal], list[str]]:
    if not posiciones:
        return [], [], []
    if any(p.get("movimientos") for p in posiciones):
        return _serie_twr(db, desde, posiciones, hasta, cierres_precargados, splits_precargados)
    acciones: dict[str, Decimal] = {}
    for p in posiciones:
        ticker = str(p["ticker"]).upper()
        acciones[ticker] = acciones.get(ticker, Decimal(0)) + _decimal_de(p.get("acciones", 0))
    tickers = sorted(acciones)
    cierres = (_subcierres(cierres_precargados, [*tickers, "SPY"], desde, hasta)
               if cierres_precargados is not None
               else _cierres(db, [*tickers, "SPY"], desde, hasta))
    dias = [c.dia for c in cierres.get("SPY", []) if desde <= c.dia <= hasta]
    if not dias:
        return [], [], []
    base = dias[0]
    # El corte es el primer dia de bolsa de la curva (base), no `desde`: un lunes
    # festivo con split el martes dejaba fuera el split del propio dia base.
    posiciones = _ajustar_posiciones_version(posiciones, base, splits_precargados)
    acciones = {}
    for p in posiciones:
        ticker = str(p["ticker"]).upper()
        acciones[ticker] = acciones.get(ticker, Decimal(0)) + _decimal_de(p.get("acciones", 0))
    curvas: dict[str, tuple[Decimal, list[tuple[date, float]]]] = {}
    excluidas: list[str] = []
    for ticker in tickers:
        con_base = _con_base(cierres.get(ticker, []), base)
        if not con_base:
            # Sin cierres en el rango no entra en la curva, pero no la vacía (B22).
            excluidas.append(ticker)
            continue
        niveles = precios.indice(con_base, dividendos=1.0)
        puntos = sorted(niveles.items())
        curvas[ticker] = (_decimal_de(con_base[0].cierre), puntos)
    if not curvas:
        return [], [], excluidas
    incluidos = sorted(curvas)
    with localcontext() as ctx:
        ctx.prec = 28
        valor_base = sum((acciones[t] * curvas[t][0] for t in incluidos), Decimal(0))
        if valor_base <= 0:
            return [], [], excluidas
        salida: list[Decimal] = []
        for dia in dias:
            valor = sum((acciones[t] * curvas[t][0] *
                         _decimal_de(_nivel_en(curvas[t][1], dia)) for t in incluidos), Decimal(0))
            salida.append((valor / valor_base - Decimal(1)) * Decimal(100))
    return dias, salida, excluidas


def _serie_referencia(db: Session, estrategia_id: str | None, dias: list[date],
                      hasta: date,
                      cierres_precargados: dict | None = None,
                      cache_estrategia: dict | None = None) -> tuple[list[Decimal], list[Decimal]]:
    serie_sp = (_subcierres(cierres_precargados, ["SPY"], dias[0], hasta).get("SPY", [])
                if cierres_precargados is not None
                else _cierres(db, ["SPY"], dias[0], hasta).get("SPY", []))
    cierres_sp = _con_base(serie_sp, dias[0])
    if not cierres_sp:
        return [], []
    niveles_sp = sorted(precios.indice(cierres_sp, dividendos=1.0).items())
    with localcontext() as ctx:
        ctx.prec = 28
        s = [(_decimal_de(_nivel_en(niveles_sp, dia)) - Decimal(1)) * Decimal(100)
             for dia in dias]
    if not estrategia_id:
        return s, []
    # La ficha de la estrategia se pide una vez por resumen, no por cartera.
    if cache_estrategia is not None and estrategia_id in cache_estrategia:
        datos = cache_estrategia[estrategia_id]
    else:
        datos = rendimiento.datos_ficha(db, estrategia_id)
        if cache_estrategia is not None:
            cache_estrategia[estrategia_id] = datos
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

    # La estrategia empieza en su fecha real: antes no hay linea, no un cero plano.
    primero = next((i for i, dia in enumerate(dias) if dia >= fechas[0]), None)
    if primero is None:
        return s, []
    base = valor_en(dias[primero])
    with localcontext() as ctx:
        ctx.prec = 28
        if base <= Decimal(-100):
            return s, []
        e: list[Decimal | None] = []
        for i, dia in enumerate(dias):
            if i < primero:
                e.append(None)
                continue
            valor = valor_en(dia)
            e.append(((Decimal(1) + valor / Decimal(100)) /
                      (Decimal(1) + base / Decimal(100)) - Decimal(1)) * Decimal(100))
    return s, e


def _series_para(db: Session, desde: date, posiciones: list[dict],
                 estrategia_id: str | None, per: str,
                 cierres_precargados: dict | None = None,
                 splits_precargados: dict | None = None,
                 cache_estrategia: dict | None = None) -> dict:
    hasta = _hoy_ny()
    if desde > hasta or not posiciones:
        return {"c": [], "s": [], "e": [], "excluidas": [], "d": [],
                "inicio": desde.isoformat()}
    dias, c, excluidas = _serie_cartera(db, desde, posiciones, hasta,
                                        cierres_precargados, splits_precargados)
    if not dias:
        return {"c": [], "s": [], "e": [], "excluidas": excluidas, "d": [],
                "inicio": desde.isoformat()}
    s, e = _serie_referencia(db, estrategia_id, dias, hasta,
                             cierres_precargados, cache_estrategia)
    dias_txt = [d.isoformat() for d in dias]
    # "Mes" son las ultimas 4 semanas de mercado (unas 20 sesiones), no 8 puntos.
    cortes = {"semana": -6, "mes": -21}
    if per in cortes and len(c) > 1:
        # La ventana necesita el cierre anterior como base y volver a cero (B2).
        corte = cortes[per] if len(c) >= -cortes[per] else None
        ventana_c = c[corte:] if corte else c
        ventana_s = s[corte:] if corte and s else s
        ventana_e = e[corte:] if corte and e else e

        def _rebasar(valores: list) -> list:
            base = next((v for v in valores if v is not None), None)
            if base is None:
                return list(valores)
            with localcontext() as ctx:
                ctx.prec = 28
                if Decimal(1) + base / Decimal(100) == 0:
                    return valores
                return [None if v is None else
                        ((Decimal(1) + v / Decimal(100)) /
                         (Decimal(1) + base / Decimal(100)) - Decimal(1)) * Decimal(100)
                        for v in valores]

        c, s, e = _rebasar(ventana_c), _rebasar(ventana_s), _rebasar(ventana_e)
        dias_txt = dias_txt[corte:] if corte else dias_txt
    return {
        "c": [_fmt_pct(v) for v in c],
        "s": [_fmt_pct(v) for v in s],
        # Sin valor (la estrategia aun no habia empezado) viaja "" para no romper a las apps.
        "e": [(_fmt_pct(v) if v is not None else "") for v in e] if estrategia_id else [],
        "excluidas": excluidas,
        "d": dias_txt,
        "inicio": dias_txt[0] if dias_txt else desde.isoformat(),
    }


def _ultima_version_vigente(db: Session, cartera_id: str) -> Any:
    return db.execute(text("""
        select vigente_desde, posiciones from liga.carteras_versiones
        where cartera_id = cast(:c as uuid) and vigente_desde <= :hoy
        order by vigente_desde desc, creada_en desc limit 1
    """), {"c": cartera_id, "hoy": _hoy_ny()}).one_or_none()


def _versiones_vigentes(db: Session, ids: list[str]) -> dict[str, Any]:
    # Una consulta para todas las carteras: antes eran tres por cartera en el resumen.
    if not ids:
        return {}
    filas = db.execute(text("""
        select distinct on (cartera_id)
               cartera_id::text as cartera_id, vigente_desde, posiciones
        from liga.carteras_versiones
        where cartera_id = any(cast(:ids as uuid[])) and vigente_desde <= :hoy
        order by cartera_id, vigente_desde desc, creada_en desc
    """), {"ids": ids, "hoy": _hoy_ny()}).all()
    return {str(f.cartera_id): f for f in filas}


def _pct_de(valor: Any) -> Decimal | None:
    if valor is None or valor == "":
        return None
    numero = _decimal_de(valor)
    return numero if numero.is_finite() else None


def _dif_de_serie(serie: dict, estrategia_id: str | None) -> str | None:
    # Con estrategia que empezar tarde, la dif compara solo el tramo comun a ambas.
    if not serie["c"]:
        return None
    c_fin = _pct_de(serie["c"][-1])
    if c_fin is None:
        return None
    if estrategia_id and serie.get("e"):
        primero = next((i for i, v in enumerate(serie["e"]) if _pct_de(v) is not None), None)
        if primero is not None:
            e_fin = _pct_de(serie["e"][-1])
            c_ini = _pct_de(serie["c"][primero]) if primero < len(serie["c"]) else None
            if e_fin is None or c_ini is None or Decimal(1) + c_ini / Decimal(100) == 0:
                return None
            with localcontext() as ctx:
                ctx.prec = 28
                tramo_c = ((Decimal(1) + c_fin / Decimal(100)) /
                           (Decimal(1) + c_ini / Decimal(100)) - Decimal(1)) * Decimal(100)
                return _fmt_pct(tramo_c - e_fin)
    referencia = serie["s"]
    if not referencia:
        return None
    ref_fin = _pct_de(referencia[-1])
    if ref_fin is None:
        return None
    with localcontext() as ctx:
        ctx.prec = 28
        return _fmt_pct(c_fin - ref_fin)


def _serie_desde_movimientos(agrupadas: list[dict]) -> tuple[date | None, list[dict]]:
    # La curva nace en la primera compra; sin compras no hay curva que pintar.
    fechas = [m["fecha"] for p in agrupadas for m in p.get("movimientos", [])
              if m["tipo"] == "compra" and m.get("fecha") is not None]
    if not fechas:
        return None, []
    posiciones = [{"ticker": p["ticker"], "acciones": str(p["acciones"]),
                   "movimientos": p.get("movimientos", [])} for p in agrupadas]
    return min(fechas), posiciones


def _dif_cartera(db: Session, cartera_id: str, estrategia_id: str | None) -> str | None:
    filas = db.execute(text("""
        select id::text as id, ticker, tipo, acciones, precio, importe, fecha, origen
        from liga.compras where cartera_id = cast(:c as uuid)
        order by creada_en, id
    """), {"c": cartera_id}).all()
    if not filas:
        return None
    agrupadas = _hesion_cartera(db, filas)
    desde, posiciones = _serie_desde_movimientos(agrupadas)
    if desde is None:
        return None
    serie = _series_para(db, desde, posiciones, estrategia_id, "total")
    return _dif_de_serie(serie, estrategia_id)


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
        select p.cartera_id::text as cartera_id, p.ticker, p.acciones, p.fecha,
               p.tipo, p.precio, p.importe
        from liga.compras p join liga.carteras_propias c on c.id = p.cartera_id
        where c.usuario_id = (select auth.uid())
        order by p.cartera_id, p.ticker, p.fecha, p.creada_en
    """)).all() if carteras else []
    por_cartera: dict[str, dict[str, Decimal]] = {}
    movs_resumen: dict[str, dict[str, list[dict]]] = {}
    splits_resumen: dict[str, list[tuple[date, Decimal]]] = {}
    if posiciones:
        splits_resumen = _splits_por_ticker(
            sorted({f.ticker for f in posiciones}), min(f.fecha for f in posiciones))
    for fila in posiciones:
        tipo = _tipo_movimiento(fila)
        movs_resumen.setdefault(fila.cartera_id, {}).setdefault(
            fila.ticker, []).append(_movimiento_dict(fila))
        if tipo == "dividendo" or fila.acciones is None:
            continue
        ajustadas = _decimal_de(fila.acciones) * _factor_splits(
            splits_resumen.get(fila.ticker, []), fila.fecha)
        destino = por_cartera.setdefault(fila.cartera_id, {})
        if tipo == "venta":
            destino[fila.ticker] = destino.get(fila.ticker, Decimal(0)) - ajustadas
        else:
            destino[fila.ticker] = destino.get(fila.ticker, Decimal(0)) + ajustadas
    # Mismo umbral de polvo que en la posicion (1e-9): si no, el resumen y el detalle difieren.
    por_cartera = {cid: {t: v for t, v in ps.items() if v > Decimal("0.000000001")}
                   for cid, ps in por_cartera.items()}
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
    tickers = sorted({t for ps in por_cartera.values() for t in ps}
                     | {t for suyos in por_lista.values() for t in suyos})
    vivo, hora = _filas_vivas(db, tickers) if tickers else ({}, None)
    nombres = _nombres_empresas(tickers) if tickers else {}
    # Cierres y splits se piden una vez para todas las carteras.
    datos_movs: dict[str, tuple[date, list[dict]]] = {}
    for cid, por_ticker_movs in movs_resumen.items():
        agrupadas = [{"ticker": t, "acciones": por_cartera.get(cid, {}).get(t, Decimal(0)),
                      "movimientos": ms} for t, ms in sorted(por_ticker_movs.items())]
        desde, posiciones_serie = _serie_desde_movimientos(agrupadas)
        if desde is not None:
            datos_movs[cid] = (desde, posiciones_serie)
    precargados: dict[str, list] = {}
    splits_precargados: dict[str, list[tuple[date, Decimal]]] = {}
    if datos_movs:
        union = sorted({str(p["ticker"]).upper()
                        for _desde, ps in datos_movs.values() for p in ps})
        desde_min = min(desde for desde, _ps in datos_movs.values())
        try:
            precargados = _leer_cierres([*union, "SPY"], desde_min, _hoy_ny())
        except Exception:
            precargados = {}
        if union:
            try:
                splits_precargados = _splits_por_ticker(union, desde_min)
            except Exception:
                splits_precargados = {}
    cache_estrategia: dict[str, Any] = {}

    def _dif_batch(cartera_id: str, estrategia_id: str | None) -> str | None:
        datos = datos_movs.get(cartera_id)
        if datos is None:
            return None
        serie = _series_para(db, datos[0], datos[1], estrategia_id, "total",
                             precargados, splits_precargados, cache_estrategia)
        return _dif_de_serie(serie, estrategia_id)

    def _precio_out(ticker: str) -> PrecioTickerOut:
        dato = vivo.get(ticker) or {}
        return PrecioTickerOut(
            ticker=ticker, nombre=nombres.get(ticker),
            precio=_fmt_precio(dato["precio"]) if dato.get("precio") is not None else None,
            hoy_pct=_fmt_pct(dato["hoy_pct"]) if dato.get("hoy_pct") is not None else None,
        )

    carteras_out = []
    for cartera in carteras:
        ps = por_cartera.get(cartera.id, {})
        valor = sum((cantidad * vivo[t]["precio"] for t, cantidad in ps.items()
                     if t in vivo and vivo[t].get("precio") is not None), Decimal(0))
        carteras_out.append(CarteraResumenOut(
            id=cartera.id, nombre=cartera.nombre, estrategia_id=cartera.estrategia_id,
            empresas=len(ps), valor=_fmt_importe(valor),
            dif=_dif_batch(cartera.id, cartera.estrategia_id),
            posiciones=[_precio_out(t) for t in sorted(ps)],
        ))
    listas_out = []
    for lista in listas:
        suyos = por_lista.get(lista.id, [])
        listas_out.append(ListaResumenOut(
            id=lista.id, nombre=lista.nombre, empresas=len(suyos), items=suyos,
            precios=[_precio_out(t) for t in suyos]))
    return SeguimientoOut(carteras=carteras_out, listas=listas_out,
                          hora_consulta=hora or "")


# --- Carteras -----------------------------------------------------------------------------------


@router.post("/carteras", response_model=IdOut, status_code=201)
def crear_cartera(body: CarteraIn, ident: Identidad = Depends(require_usuario),
                  db: Session = Depends(db_usuario)) -> IdOut:
    nombre = _nombre_valido(body.nombre)
    estrategia_id = _estrategia_propia(db, body.estrategia_id)
    _candado_usuario(db, f"cartera:{ident.uid}")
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
    # Sin version vacia inicial: tapaba la primera compra real con la misma vigente_desde.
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
    # Mismo candado que compras e importaciones: el borrado no se cuela entre la
    # comprobacion y la insercion de otra peticion de la misma cuenta.
    _candado_usuario(db, f"cartera:{ident.uid}")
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
        select id::text as id, ticker, acciones, precio, fecha, origen, tipo, importe
        from liga.compras where cartera_id = cast(:c as uuid)
        order by creada_en, id
    """), {"c": str(id)}).all()
    agrupadas = _hesion_cartera(db, compras)
    tickers = [p["ticker"] for p in agrupadas]
    vivo, hora = _filas_vivas(db, tickers) if tickers else ({}, None)
    nombres = _nombres_empresas(tickers) if tickers else {}
    calculadas = []
    valor_total = Decimal(0)
    for grupo in agrupadas:
        ticker = grupo["ticker"]
        datos = vivo.get(ticker) or {}
        precio_actual = datos.get("precio")
        acciones = grupo["acciones"]
        medio = grupo["precio_medio"]
        valor = acciones * precio_actual if precio_actual is not None else None
        total_pct = None
        if grupo.get("cerrada"):
            # Cerrada: el resultado es lo realizado y cobrado, sobre todo lo que costo.
            historico = grupo.get("coste_historico", Decimal(0))
            if historico > 0:
                with localcontext() as ctx:
                    ctx.prec = 28
                    total_pct = _fmt_pct((grupo["realizado"] + grupo["dividendos"])
                                         / historico * Decimal(100))
        elif precio_actual is not None and medio > 0:
            with localcontext() as ctx:
                ctx.prec = 28
                total_pct = _fmt_pct((precio_actual / medio - Decimal(1)) * Decimal(100))
        if valor is not None:
            valor_total += valor
        calculadas.append((grupo, precio_actual, valor, total_pct, datos.get("hoy_pct")))
    posiciones = []
    for grupo, precio_actual, valor, total_pct, hoy_pct in calculadas:
        ticker = grupo["ticker"]
        peso = None
        if not grupo["cerrada"] and valor is not None and valor_total > 0:
            with localcontext() as ctx:
                ctx.prec = 28
                peso = _fmt_pct(valor / valor_total * Decimal(100))
        ajustadas_grupo = dict(grupo["ajustadas"])

        def _salida_mov(mov: dict, ajustadas: dict = ajustadas_grupo) -> CompraOut:
            fila = mov["fila"]
            ajustada = ajustadas.get(
                mov["id"], _decimal_de(fila.acciones) if fila.acciones is not None else None)
            return CompraOut(
                id=mov["id"], tipo=mov["tipo"],
                acciones=_fmt(mov["acciones"]) if mov["acciones"] is not None else None,
                acciones_ajustadas=_fmt(ajustada) if ajustada is not None else None,
                precio=_fmt(mov["precio"]) if mov["precio"] is not None else None,
                importe=_fmt(mov["importe"]) if mov["importe"] is not None else None,
                realizado=_fmt(mov["realizado"]) if mov.get("realizado") is not None else None,
                fecha=mov["fecha"], origen=mov["origen"])

        posiciones.append(PosicionSeguimientoOut(
            ticker=ticker, nombre=nombres.get(ticker),
            acciones=_fmt(grupo["acciones"]), precio_medio=_fmt(grupo["precio_medio"]),
            precio=_fmt_precio(_decimal_de(precio_actual)) if precio_actual is not None else None,
            valor=_fmt_importe(valor) if valor is not None else None,
            hoy_pct=_fmt_pct(_decimal_de(hoy_pct)) if hoy_pct is not None else None,
            total_pct=total_pct, peso=peso,
            realizado=_fmt(grupo["realizado"]), dividendos=_fmt(grupo["dividendos"]),
            coste_restante=_fmt(grupo["coste_restante"]), cerrada=bool(grupo.get("cerrada")),
            compras=[_salida_mov(m) for m in grupo["movimientos"] if m["tipo"] == "compra"],
            movimientos=[_salida_mov(m) for m in grupo["movimientos"]],
        ))
    desde_serie, posiciones_serie = _serie_desde_movimientos(agrupadas)
    if desde_serie is None:
        serie = {"c": [], "s": [], "e": [], "d": [],
                 "inicio": _objetivo_cambios(_ahora_ny()).isoformat()}
    else:
        serie = _series_para(db, desde_serie, posiciones_serie,
                             cartera.estrategia_id, "total")
    return CarteraDetalleOut(
        id=cartera.id, nombre=cartera.nombre, estrategia_id=cartera.estrategia_id,
        valor=_fmt_importe(valor_total), hora_consulta=hora or "",
        posiciones=posiciones, serie=SerieOut(**serie),
    )


@router.get("/carteras/{id}/serie", response_model=SerieOut)
def serie_cartera(id: uuid.UUID, per: Literal["total", "semana", "mes"] = Query("total"),
                  ident: Identidad = Depends(require_usuario),
                  db: Session = Depends(db_usuario)) -> SerieOut:
    del ident
    cartera = _cartera_propia(db, id)
    compras = db.execute(text("""
        select id::text as id, ticker, acciones, precio, fecha, origen, tipo, importe
        from liga.compras where cartera_id = cast(:c as uuid)
        order by creada_en, id
    """), {"c": str(id)}).all()
    desde, posiciones = _serie_desde_movimientos(_hesion_cartera(db, compras))
    if desde is None:
        return SerieOut(c=[], s=[], e=[], d=[],
                        inicio=_objetivo_cambios(_ahora_ny()).isoformat())
    serie = _series_para(db, desde, posiciones, cartera.estrategia_id, per)
    return SerieOut(**serie)


@router.get("/carteras/{id}/coincidencias", response_model=CoincidenciasOut)
def coincidencias_cartera(id: uuid.UUID, ident: Identidad = Depends(require_usuario),
                          db: Session = Depends(db_usuario)) -> CoincidenciasOut:
    # Hechos sobre empresas abiertas y pesos: nunca una recomendacion de compra o venta.
    del ident
    cartera = _cartera_propia(db, id)
    if not cartera.estrategia_id:
        return CoincidenciasOut(cartera_id=str(id), estrategia_id=None)
    compras = db.execute(text("""
        select id::text as id, ticker, acciones, precio, fecha, origen, tipo, importe
        from liga.compras where cartera_id = cast(:c as uuid)
        order by creada_en, id
    """), {"c": str(id)}).all()
    agrupadas = _hesion_cartera(db, compras)
    abiertas = {p["ticker"]: p for p in agrupadas if not p.get("cerrada")}
    # La ultima jornada ya formada o cerrada manda: una aun en registro no.
    filas_est = db.execute(text("""
        select p.ticker, p.peso, e.nombre as estrategia_nombre
        from liga.posiciones p
        join liga.inscripciones i on i.id = p.inscripcion_id
        join liga.estrategias e on e.id = i.estrategia_id
        where i.estrategia_id = cast(:e as uuid)
          and i.jornada_id = (select max(i2.jornada_id) from liga.inscripciones i2
                              join liga.jornadas j on j.id = i2.jornada_id
                              where i2.estrategia_id = cast(:e as uuid)
                                and j.estado in ('formada', 'cerrada'))
        order by p.ticker
    """), {"e": str(cartera.estrategia_id)}).all()
    nombre_est = str(filas_est[0].estrategia_nombre) if filas_est else None
    sumas = sum((_decimal_de(f.peso) for f in filas_est), Decimal(0))
    peso_est: dict[str, Decimal] = {}
    for f in filas_est:
        peso_est[str(f.ticker).upper()] = (
            _decimal_de(f.peso) / sumas * Decimal(100) if sumas > 0
            else Decimal(100) / max(len(filas_est), 1))
    todos = sorted({*abiertas, *peso_est})
    vivo, _hora = _filas_vivas(db, todos) if todos else ({}, None)
    nombres = _nombres_empresas(todos) if todos else {}
    valor_total = Decimal(0)
    valores: dict[str, Decimal] = {}
    for ticker, grupo in abiertas.items():
        precio_actual = (vivo.get(ticker) or {}).get("precio")
        if precio_actual is not None:
            valores[ticker] = grupo["acciones"] * _decimal_de(precio_actual)
            valor_total += valores[ticker]

    def _fila(ticker: str) -> CoincidenciaFilaOut:
        dato = (vivo.get(ticker) or {})
        grupo = abiertas.get(ticker)
        return CoincidenciaFilaOut(
            ticker=ticker, nombre=nombres.get(ticker),
            acciones=_fmt(grupo["acciones"]) if grupo else None,
            peso_cartera=(_fmt_pct(valores[ticker] / valor_total * Decimal(100))
                          if ticker in valores and valor_total > 0 else None),
            peso_estrategia=_fmt_pct(peso_est[ticker]) if ticker in peso_est else None,
            precio=_fmt_precio(dato["precio"]) if dato.get("precio") is not None else None,
            hoy_pct=_fmt_pct(dato["hoy_pct"]) if dato.get("hoy_pct") is not None else None)

    compartidas = sorted((t for t in abiertas if t in peso_est), key=lambda t: t)
    solo_tuya = sorted((t for t in abiertas if t not in peso_est), key=lambda t: t)
    solo_est = sorted((t for t in peso_est if t not in abiertas), key=lambda t: t)
    return CoincidenciasOut(
        cartera_id=str(id), estrategia_id=str(cartera.estrategia_id),
        estrategia_nombre=nombre_est,
        compartidas=[_fila(t) for t in compartidas],
        solo_tuya=[_fila(t) for t in solo_tuya],
        solo_estrategia=[_fila(t) for t in solo_est],
    )


# --- Compras ------------------------------------------------------------------------------------


@router.post("/carteras/{id}/compras", response_model=IdOut, status_code=201)
def crear_compra(id: uuid.UUID, body: CompraIn, ident: Identidad = Depends(require_usuario),
                 db: Session = Depends(db_usuario)) -> IdOut:
    _cartera_propia(db, id)
    ticker = _ticker_valido_db(db, body.ticker)
    acciones = _numero_positivo(body.acciones)
    precio = _numero_positivo(body.precio)
    # Sin fecha se apunta el ultimo dia de bolsa, no un fin de semana imposible de guardar.
    fecha = _ultimo_dia_laborable(_hoy_ny()) if body.fecha is None else _fecha_valida(body.fecha)
    # El conteo y la insercion van bajo el mismo candado que la importacion: sin el,
    # dos peticiones a la vez se cuelan por encima del tope.
    _candado_usuario(db, f"cartera:{ident.uid}")
    _cartera_propia(db, id)
    total = db.execute(text(
        "select count(*) from liga.compras where cartera_id = cast(:c as uuid)"
    ), {"c": str(id)}).scalar_one()
    if int(total) >= MAX_COMPRAS:
        raise _error_limite()
    try:
        fila = db.execute(text("""
            insert into liga.compras
              (cartera_id, ticker, acciones, precio, fecha, origen, hash_fila)
            values (cast(:c as uuid), :ticker, :acciones, :precio, :fecha, 'manual', null)
            returning id::text as id
        """), {"c": str(id), "ticker": ticker, "acciones": acciones, "precio": precio,
               "fecha": fecha}).one()
    except IntegrityError:
        db.rollback()
        raise _no_existe() from None
    _actualizar_pendiente(db, str(id))
    return IdOut(id=fila.id)


@router.patch("/carteras/{id}/compras/{compra_id}", response_model=OkOut)
def editar_compra(id: uuid.UUID, compra_id: uuid.UUID, body: CompraPatch,
                  ident: Identidad = Depends(require_usuario),
                  db: Session = Depends(db_usuario)) -> OkOut:
    # Mismo candado que al crear: editar no se cuela entre el conteo y la insercion.
    _candado_usuario(db, f"cartera:{ident.uid}")
    _cartera_propia(db, id)
    actual = _fila_movimiento(db, str(id), str(compra_id))
    # /compras solo toca compras: una venta o dividendo aqui es inexistente, no un 500.
    if actual is None or _tipo_movimiento(actual) != "compra":
        raise _no_existe()
    cambios = body.model_dump(exclude_unset=True)
    sets: dict[str, Any] = {}
    if "ticker" in cambios:
        sets["ticker"] = _ticker_valido_db(db, cambios["ticker"])
    if "acciones" in cambios:
        sets["acciones"] = _numero_positivo(cambios["acciones"])
    if "precio" in cambios:
        sets["precio"] = _numero_positivo(cambios["precio"])
    if "fecha" in cambios:
        sets["fecha"] = _fecha_valida(cambios["fecha"])
    ticker_viejo = str(actual.ticker).upper()
    ticker_nuevo = str(sets.get("ticker", actual.ticker)).upper()
    fecha_nueva = sets.get("fecha", actual.fecha)
    acciones_nuevas = sets.get("acciones", _decimal_de(actual.acciones))
    propuesta = {"id": str(compra_id), "tipo": "compra", "fecha": fecha_nueva,
                 "acciones": acciones_nuevas}
    previos = [m for m in _movs_ticker_cartera(db, str(id), ticker_viejo)
               if m["id"] != str(compra_id)]
    # Se valida una sola vez el estado resultante, con la fila ya editada dentro:
    # sin ella, editar solo el precio de una compra con venta detras fallaria.
    if ticker_nuevo != ticker_viejo:
        _comprobar_sin_negativos(db, str(id), ticker_viejo, previos)
        destino = _movs_ticker_cartera(db, str(id), ticker_nuevo) + [propuesta]
        _comprobar_sin_negativos(db, str(id), ticker_nuevo, destino)
    else:
        _comprobar_sin_negativos(db, str(id), ticker_viejo, previos + [propuesta])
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
        fila = _fila_movimiento(db, str(id), str(compra_id))
    if fila is None:
        raise _no_existe()
    _actualizar_pendiente(db, str(id))
    return OkOut(ok=True)


@router.delete("/carteras/{id}/compras/{compra_id}", response_model=OkOut)
def borrar_compra(id: uuid.UUID, compra_id: uuid.UUID,
                  ident: Identidad = Depends(require_usuario),
                  db: Session = Depends(db_usuario)) -> OkOut:
    # Mismo candado que al crear y editar: el borrado tampoco se cuela.
    _candado_usuario(db, f"cartera:{ident.uid}")
    _cartera_propia(db, id)
    actual = _fila_movimiento(db, str(id), str(compra_id))
    if actual is None or _tipo_movimiento(actual) != "compra":
        raise _no_existe()
    movs = [m for m in _movs_ticker_cartera(db, str(id), str(actual.ticker))
            if m["id"] != str(compra_id)]
    _comprobar_sin_negativos(db, str(id), str(actual.ticker), movs)
    fila = db.execute(text("""
        delete from liga.compras
        where id = cast(:compra_id as uuid) and cartera_id = cast(:id as uuid)
        returning id
    """), {"id": str(id), "compra_id": str(compra_id)}).one_or_none()
    if fila is None:
        raise _no_existe()
    _actualizar_pendiente(db, str(id))
    return OkOut(ok=True)


@router.post("/carteras/{id}/movimientos", response_model=IdOut, status_code=201)
def crear_movimiento(id: uuid.UUID, body: MovimientoIn,
                     ident: Identidad = Depends(require_usuario),
                     db: Session = Depends(db_usuario)) -> IdOut:
    _cartera_propia(db, id)
    ticker = _ticker_valido_db(db, body.ticker)
    fecha = _ultimo_dia_laborable(_hoy_ny()) if body.fecha is None else _fecha_valida(body.fecha)
    acciones = precio = importe = None
    if body.tipo == "dividendo":
        importe = _numero_positivo(body.importe)
    else:
        acciones = _numero_positivo(body.acciones)
        precio = _numero_positivo(body.precio)
    _candado_usuario(db, f"cartera:{ident.uid}")
    _cartera_propia(db, id)
    total = db.execute(text(
        "select count(*) from liga.compras where cartera_id = cast(:c as uuid)"
    ), {"c": str(id)}).scalar_one()
    if int(total) >= MAX_COMPRAS:
        raise _error_limite()
    if body.tipo == "venta":
        assert acciones is not None
        movs = _movs_ticker_cartera(db, str(id), ticker)
        movs.append({"id": None, "tipo": "venta", "fecha": fecha, "acciones": acciones})
        _comprobar_sin_negativos(db, str(id), ticker, movs)
    try:
        fila = db.execute(text("""
            insert into liga.compras
              (cartera_id, ticker, tipo, acciones, precio, importe, fecha, origen, hash_fila)
            values (cast(:c as uuid), :ticker, :tipo, :acciones, :precio, :importe,
                    :fecha, 'manual', null)
            returning id::text as id
        """), {"c": str(id), "ticker": ticker, "tipo": body.tipo, "acciones": acciones,
               "precio": precio, "importe": importe, "fecha": fecha}).one()
    except IntegrityError:
        db.rollback()
        raise _no_existe() from None
    _actualizar_pendiente(db, str(id))
    return IdOut(id=fila.id)


@router.patch("/carteras/{id}/movimientos/{mov_id}", response_model=OkOut)
def editar_movimiento(id: uuid.UUID, mov_id: uuid.UUID, body: MovimientoPatch,
                      ident: Identidad = Depends(require_usuario),
                      db: Session = Depends(db_usuario)) -> OkOut:
    _candado_usuario(db, f"cartera:{ident.uid}")
    _cartera_propia(db, id)
    actual = _fila_movimiento(db, str(id), str(mov_id))
    if actual is None:
        raise _no_existe()
    tipo = _tipo_movimiento(actual)
    cambios = body.model_dump(exclude_unset=True)
    sets: dict[str, Any] = {}
    fecha_nueva = actual.fecha
    acciones_nuevas = _decimal_de(actual.acciones) if actual.acciones is not None else Decimal(0)
    if tipo == "dividendo":
        if "importe" in cambios:
            sets["importe"] = _numero_positivo(cambios["importe"])
    else:
        if "acciones" in cambios:
            sets["acciones"] = _numero_positivo(cambios["acciones"])
            acciones_nuevas = sets["acciones"]
        if "precio" in cambios:
            sets["precio"] = _numero_positivo(cambios["precio"])
    if "fecha" in cambios:
        fecha_nueva = _fecha_valida(cambios["fecha"])
        sets["fecha"] = fecha_nueva
    if tipo != "dividendo":
        # Vale para ventas y para compras editadas: ninguna fecha puede quedar negativa.
        movs = _movs_ticker_cartera(db, str(id), str(actual.ticker))
        movs = [{**m, "fecha": fecha_nueva, "acciones": acciones_nuevas}
                if m["id"] == str(mov_id) else m for m in movs]
        _comprobar_sin_negativos(db, str(id), str(actual.ticker), movs)
    if sets:
        sql_sets = ", ".join(f"{campo} = :{campo}" for campo in sets)
        params = {"id": str(id), "mov_id": str(mov_id), **sets}
        db.execute(text(f"""
            update liga.compras set {sql_sets}
            where id = cast(:mov_id as uuid) and cartera_id = cast(:id as uuid)
        """), params)
    _actualizar_pendiente(db, str(id))
    return OkOut(ok=True)


@router.delete("/carteras/{id}/movimientos/{mov_id}", response_model=OkOut)
def borrar_movimiento(id: uuid.UUID, mov_id: uuid.UUID,
                      ident: Identidad = Depends(require_usuario),
                      db: Session = Depends(db_usuario)) -> OkOut:
    _candado_usuario(db, f"cartera:{ident.uid}")
    _cartera_propia(db, id)
    actual = _fila_movimiento(db, str(id), str(mov_id))
    if actual is None:
        raise _no_existe()
    if _tipo_movimiento(actual) != "dividendo":
        # Borrar una compra no puede dejar una venta sin acciones en su fecha.
        movs = [m for m in _movs_ticker_cartera(db, str(id), str(actual.ticker))
                if m["id"] != str(mov_id)]
        _comprobar_sin_negativos(db, str(id), str(actual.ticker), movs)
    fila = db.execute(text("""
        delete from liga.compras
        where id = cast(:mov_id as uuid) and cartera_id = cast(:id as uuid)
        returning id
    """), {"id": str(id), "mov_id": str(mov_id)}).one_or_none()
    if fila is None:
        raise _no_existe()
    _actualizar_pendiente(db, str(id))
    return OkOut(ok=True)


# --- Listas -------------------------------------------------------------------------------------


@router.post("/listas", response_model=IdOut, status_code=201)
def crear_lista(body: ListaIn, ident: Identidad = Depends(require_usuario),
                db: Session = Depends(db_usuario)) -> IdOut:
    nombre = _nombre_valido(body.nombre)
    _candado_usuario(db, f"lista:{ident.uid}")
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
    ticker = _ticker_valido_db(db, body.ticker)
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


@router.get("/empresas/buscar", response_model=list[EmpresaBusquedaSeguimientoOut])
def buscar_empresas(q: str = Query(min_length=1, max_length=60),
                    ident: Identidad = Depends(require_usuario)) -> list[dict]:
    del ident
    # F8: filtra y limita en SQL sobre el snapshot completo; nunca carga miles por tecla.
    return _buscar_en_snapshot(q.strip().lower())


# --- Importación --------------------------------------------------------------------------------


def _tipo_import(valor: str | None) -> tuple[str | None, str | None]:
    # Devuelve (tipo, motivo): sin tipo en el JSON, la fila es una compra de siempre.
    from .importacion import _clave_nombre

    if valor is None:
        return "compra", None
    clave = _clave_nombre(valor).replace(" ", "")
    if not clave:
        return "compra", None
    if "split" in clave:
        return "split", None
    if clave.startswith(("sell", "vent", "sold", "sale")) or clave in {"salida", "cierre"}:
        return "venta", None
    if "divid" in clave or clave in {"div", "distribution", "distribucion"}:
        return "dividendo", None
    if clave.startswith(("buy", "compra", "bought", "purchase")) \
            or clave in {"entrada", "long", "apertura", "adquisicion"}:
        return "compra", None
    return None, "tipo_no_soportado"


def _motivo_tipo_texto(valor: str | None) -> str | None:
    _tipo, motivo = _tipo_import(valor)
    return motivo


def _huella_fila_import(fila: dict) -> str:
    from . import importacion

    tipo = fila.get("tipo") or "compra"
    precio = fila.get("importe") if tipo == "dividendo" else fila.get("precio", "")
    return importacion.huella_movimiento(
        tipo, fila["ticker"], fila.get("acciones", ""), precio, fila["fecha"])


@router.post("/importar/previsualizar")
def previsualizar_importacion(fichero: UploadFile = File(...),
                              cartera_id: str | None = Form(None),
                              ident: Identidad = Depends(require_usuario),
                              db: Session = Depends(db_usuario)) -> dict:
    del ident
    from . import importacion

    # Sincrono a proposito: FastAPI lo corre fuera del bucle y la sesion de
    # usuario no hace su primera consulta hasta que el fichero ya esta parseado.
    max_bytes = int(getattr(importacion, "MAX_BYTES", MAX_BYTES_POR_DEFECTO))
    contenido = fichero.file.read(max_bytes + 1)
    if len(contenido) > max_bytes:
        raise HTTPException(422, translate("api_error_seg_fichero_grande"))
    nombre = fichero.filename or ""
    validos, nombres = _cargar_snapshot_importacion()
    # Las ventas se validan siempre aqui, con splits: el parser no los conoce y
    # rechazaria una venta buena posterior a un split (o aceptaria una mala).
    resultado = importacion.previsualizar(
        nombre, contenido, validos, nombres, validar_ventas=False)
    if not resultado.get("error"):
        destino = None
        if cartera_id is not None:
            try:
                destino = uuid.UUID(cartera_id)
            except ValueError:
                raise HTTPException(422, translate("api_error_seg_cartera_invalida")) from None
            _cartera_propia(db, destino)
        previos = db.execute(text(f"""
            select ticker, tipo, acciones, fecha from liga.compras
            where cartera_id = cast(:c as uuid) order by {_ORDEN_MOVS}
        """), {"c": str(destino)}).all() if destino is not None else []
        existentes = [{"ticker": str(p.ticker).upper(), "tipo": _tipo_movimiento(p),
                       "fecha": p.fecha, "acciones": _decimal_de(p.acciones)}
                      for p in previos if p.acciones is not None]
        propuestas = [{"fila": f["fila"], "_pos": i,
                       "ticker": str(f["ticker"]).upper(),
                       "tipo": f.get("tipo") or "compra",
                       "fecha": date.fromisoformat(str(f["fecha"])),
                       "acciones": _decimal_de(f.get("acciones") or 0)}
                      for i, f in enumerate(resultado.get("filas_ok", []))]
        fechas = [m["fecha"] for m in existentes + propuestas]
        # Splits para todo lo que se repasa, tambien lo ya existente: sin ellos,
        # una venta ajena al import puede parecer negativa y tapar la cascada.
        splits = _splits_por_ticker(
            sorted({m["ticker"] for m in existentes + propuestas}),
            min(fechas) if fechas else date.today())
        bajas = _filtrar_ventas_invalidas(existentes, propuestas, splits)
        if bajas:
            quedan = []
            for i, f in enumerate(resultado["filas_ok"]):
                if i in bajas:
                    resultado["filas_error"].append(
                        {"fila": f["fila"], "motivo": "venta_supera",
                         "contenido": " · ".join(str(f.get(k, "")) for k in
                                                  ("ticker", "acciones", "precio", "fecha"))})
                else:
                    quedan.append(f)
            resultado["filas_ok"] = quedan
            resultado["filas_error"].sort(key=lambda e: e["fila"])
    if not resultado.get("error") and resultado.get("filas_ok"):
        existentes = db.execute(text("""
            select p.hash_fila from liga.compras p
            join liga.carteras_propias c on c.id = p.cartera_id
            where c.usuario_id = (select auth.uid()) and p.origen = 'importada'
              and p.hash_fila is not null
        """)).all()
        hashes = {f.hash_fila for f in existentes}
        resultado["ya_importadas"] = [
            fila["fila"] for fila in resultado["filas_ok"]
            if _huella_fila_import(fila) in hashes
            or (not fila.get("tipo") or fila.get("tipo") == "compra")
            and importacion.huella_fila(
                fila["ticker"], fila.get("acciones", ""), fila.get("precio", ""),
                fila["fecha"]) in hashes
        ]
    return resultado


@router.post("/importar", response_model=ImportarOut)
def confirmar_importacion(body: ImportarIn, ident: Identidad = Depends(require_usuario),
                          db: Session = Depends(db_usuario)) -> ImportarOut:
    from . import importacion

    # Con cartera_id se importa en una cartera propia ya existente (F5).
    destino_id: str | None = None
    if body.cartera_id is not None:
        destino_id = _cartera_propia(db, body.cartera_id).id
        nombre = ""
    else:
        nombre = _nombre_valido(body.nombre)
    validos = _tickers_validos(db, [(f.ticker or "") for f in body.filas])
    rechazadas: list[dict] = []
    omitidas: list[dict] = []
    validas: list[dict] = []
    for indice, fila in enumerate(body.filas):
        numero_fila = fila.fila if fila.fila is not None else indice + 1
        tipo_fila, motivo_tipo = _tipo_import(fila.tipo)
        # La fila rechazada se muestra tal cual vino: el dividendo enseña su importe.
        valor_contenido = fila.importe if tipo_fila == "dividendo" else fila.precio
        contenido = f"{fila.ticker} · {fila.acciones} · {valor_contenido} · {fila.fecha}"
        if motivo_tipo is not None:
            rechazadas.append(
                {"fila": numero_fila, "motivo": motivo_tipo, "contenido": contenido})
            continue
        if tipo_fila == "split":
            # El split se omite sin error: ya lo aplica el calendario de mercado.
            omitidas.append({"fila": numero_fila, "motivo": "split_omitido",
                             "contenido": contenido})
            continue
        ticker = (fila.ticker or "").strip().upper()
        if not ticker or ticker not in validos:
            rechazadas.append(
                {"fila": numero_fila, "motivo": "ticker_desconocido", "contenido": contenido})
            continue
        fecha, motivo = _fecha_import(fila.fecha)
        if motivo is not None:
            rechazadas.append({"fila": numero_fila, "motivo": motivo, "contenido": contenido})
            continue
        assert fecha is not None and tipo_fila is not None
        if tipo_fila == "dividendo":
            importe, motivo = _numero_import(
                fila.importe if fila.importe is not None else fila.precio)
            if motivo is not None:
                rechazadas.append(
                    {"fila": numero_fila, "motivo": motivo, "contenido": contenido})
                continue
            assert importe is not None
            huella = importacion.huella_movimiento(
                "dividendo", ticker, "", format(importe, "f"), fecha.isoformat())
            validas.append({"fila": numero_fila, "_pos": indice, "ticker": ticker,
                            "tipo": "dividendo",
                            "acciones": None, "precio": None, "importe": importe,
                            "fecha": fecha, "huella": huella, "contenido": contenido})
            continue
        acciones, motivo = _numero_import(fila.acciones)
        if motivo is not None:
            rechazadas.append({"fila": numero_fila, "motivo": motivo, "contenido": contenido})
            continue
        precio, motivo = _numero_import(fila.precio)
        if motivo is not None:
            rechazadas.append({"fila": numero_fila, "motivo": motivo, "contenido": contenido})
            continue
        assert acciones is not None and precio is not None
        huella = importacion.huella_movimiento(
            tipo_fila, ticker, format(acciones, "f"), format(precio, "f"), fecha.isoformat())
        huella_legada = importacion.huella_fila(
            ticker, format(acciones, "f"), format(precio, "f"), fecha.isoformat()) \
            if tipo_fila == "compra" else None
        # Igualdad dentro del fichero no es duplicado (B15): dos compras iguales entran.
        validas.append({"fila": numero_fila, "_pos": indice, "ticker": ticker, "tipo": tipo_fila,
                        "acciones": acciones, "precio": precio, "importe": None,
                        "fecha": fecha, "huella": huella, "huella_legada": huella_legada,
                        "contenido": contenido})
    omitidas_out = [RechazoOut(**r) for r in sorted(omitidas, key=lambda r: r["fila"])]
    if not validas:
        return ImportarOut(cartera_id=destino_id, importadas=0, omitidas=omitidas_out,
                           rechazadas=[RechazoOut(**r) for r in sorted(
                               rechazadas, key=lambda r: r["fila"])])
    # Hashes, cupo y tope de carteras se leen ya con el candado puesto: fuera de el,
    # dos importaciones a la vez duplican fichas o se pasan del tope.
    _candado_usuario(db, f"cartera:{ident.uid}")
    if destino_id is not None:
        _cartera_propia(db, uuid.UUID(destino_id))
    existentes = db.execute(text("""
        select p.hash_fila from liga.compras p
        join liga.carteras_propias c on c.id = p.cartera_id
        where c.usuario_id = (select auth.uid()) and p.origen = 'importada'
          and p.hash_fila is not null
    """)).all()
    hashes = {f.hash_fila for f in existentes}
    # Primero duplicadas y cupo: la venta solo se valida sobre lo que de verdad entrara,
    # nunca contra una compra que luego se descarta.
    cupo = MAX_COMPRAS
    if destino_id is not None:
        ya = db.execute(text(
            "select count(*) from liga.compras where cartera_id = cast(:c as uuid)"
        ), {"c": destino_id}).scalar_one()
        cupo = max(0, MAX_COMPRAS - int(ya))
    aceptadas: list[dict] = []
    for valida in validas:
        if valida["huella"] in hashes or valida.get("huella_legada") in hashes:
            rechazadas.append({"fila": valida["fila"], "motivo": "duplicada",
                               "contenido": valida["contenido"]})
            continue
        if len(aceptadas) >= cupo:
            rechazadas.append({"fila": valida["fila"], "motivo": "limite",
                               "contenido": valida["contenido"]})
            continue
        aceptadas.append(valida)
    # La venta se contrasta con lo que ya habia en la cartera destino y con lo que
    # entra ahora, en orden de fecha y con splits: sin acciones abiertas, no entra.
    existentes_previos: list[dict] = []
    if destino_id is not None:
        previos = db.execute(text(f"""
            select ticker, tipo, acciones, fecha from liga.compras
            where cartera_id = cast(:c as uuid) order by {_ORDEN_MOVS}
        """), {"c": destino_id}).all()
        existentes_previos = [
            {"ticker": str(p.ticker).upper(), "tipo": _tipo_movimiento(p), "fecha": p.fecha,
             "acciones": _decimal_de(p.acciones)}
            for p in previos if p.acciones is not None]
    todas_fechas = [m["fecha"] for m in existentes_previos] + \
        [v["fecha"] for v in aceptadas if v["acciones"] is not None]
    splits_imp = _splits_por_ticker(
        sorted({v["ticker"] for v in aceptadas} | {m["ticker"] for m in existentes_previos}),
        min(todas_fechas) if todas_fechas else date.today())
    bajas = _filtrar_ventas_invalidas(existentes_previos, aceptadas, splits_imp)
    if bajas:
        for valida in aceptadas:
            if valida.get("_pos", valida["fila"]) in bajas:
                rechazadas.append({"fila": valida["fila"], "motivo": "venta_supera",
                                   "contenido": valida["contenido"]})
        aceptadas = [v for v in aceptadas if v.get("_pos", v["fila"]) not in bajas]
    if not aceptadas:
        return ImportarOut(cartera_id=destino_id, importadas=0, omitidas=omitidas_out,
                           rechazadas=[RechazoOut(**r) for r in sorted(
                               rechazadas, key=lambda r: r["fila"])])
    if destino_id is not None:
        cartera_id_final = destino_id
    else:
        total_carteras = db.execute(text(
            "select count(*) from liga.carteras_propias where usuario_id = (select auth.uid())"
        )).scalar_one()
        if int(total_carteras) >= MAX_CARTERAS:
            raise _error_limite()
        cartera = db.execute(text("""
            insert into liga.carteras_propias (usuario_id, nombre, estrategia_id)
            values (cast(:u as uuid), :nombre, null) returning id::text as id
        """), {"u": ident.uid, "nombre": nombre}).one()
        cartera_id_final = cartera.id
    # La compra guarda la huella de siempre; venta y dividendo, la suya con tipo.
    params = [{"c": cartera_id_final, "ticker": v["ticker"], "tipo": v["tipo"],
               "acciones": v["acciones"], "precio": v["precio"], "importe": v["importe"],
               "fecha": v["fecha"], "huella": v.get("huella_legada") or v["huella"]}
              for v in aceptadas]
    try:
        db.execute(text("""
            insert into liga.compras
              (cartera_id, ticker, tipo, acciones, precio, importe, fecha, origen, hash_fila)
            values (cast(:c as uuid), :ticker, :tipo, :acciones, :precio, :importe,
                    :fecha, 'importada', :huella)
        """), params)
    except IntegrityError:
        db.rollback()
        raise _no_existe() from None
    _actualizar_pendiente(db, cartera_id_final)
    db.commit()
    return ImportarOut(
        cartera_id=cartera_id_final, importadas=len(aceptadas), omitidas=omitidas_out,
        rechazadas=[RechazoOut(**r) for r in sorted(rechazadas, key=lambda r: r["fila"])],
    )


def _numero_import(valor: Any) -> tuple[Decimal | None, str | None]:
    if isinstance(valor, bool) or valor is None:
        return None, "numero_invalido"
    try:
        numero = valor if isinstance(valor, Decimal) else Decimal(str(valor).strip())
    except (InvalidOperation, ValueError):
        return None, "numero_invalido"
    if not numero.is_finite() or abs(numero) >= Decimal(10) ** 12:
        return None, "numero_invalido"
    with localcontext() as ctx:
        ctx.prec = 60
        try:
            ajustado = numero.quantize(_SEIS)
        except InvalidOperation:
            return None, "numero_invalido"
    if ajustado != numero:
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
    if fecha < FECHA_MINIMA or fecha.weekday() >= 5:
        return None, "fecha_invalida"
    if fecha > _hoy_ny():
        return None, "fecha_futura"
    return fecha, None
