"""Seguimiento privado de la cuenta (`/liga/yo/seguimiento`): carteras propias con compras,
listas de empresas y series de comparación contra el S&P 500 o una estrategia enlazada."""

from __future__ import annotations

import calendar
import json
import logging
import math
import threading
import time as tiempo
import uuid
from bisect import bisect_left, bisect_right
from contextlib import contextmanager
from datetime import date, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation, localcontext
from typing import Any, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel, ConfigDict
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, IntegrityError, TimeoutError
from sqlalchemy.orm import Session

from app import precios
from app.i18n import translate
from app.liga import rendimiento
from app.liga.auth import Identidad, require_usuario
from app.liga.db import db_usuario
from app.liga.motor import calendario
from app.liga.motor.rentabilidad import rentabilidad_cartera, rentabilidad_sp
from app.liga.procesos import diario
from app.liga.procesos.comun import fabrica_sistema

logger = logging.getLogger(__name__)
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
    rentabilidad: str | None = None
    dia_pct: str | None = None
    dia_fecha: date | None = None
    dia_usd: str | None = None
    contra_estrategia: bool = False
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
    # True: la descarga de hoy sigue en vuelo tras una espera corta; el cliente repite en segundos.
    cotizaciones_pendientes: bool = False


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
    dia_pct: str | None = None
    dia_usd: str | None = None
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
    t: list[str] = []
    inicio: str | None = None
    ganancia: str | None = None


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
    dia_pct: str | None = None
    dia_fecha: date | None = None
    dia_usd: str | None = None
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
    # Usa la sesion recibida: abrir otra retiene dos conexiones y un timeout no es un invalido.
    limpio = str(ticker).strip().upper()
    if not limpio:
        return False
    if limpio == "SPY":
        return True
    foto_id = _foto_completa_id(db)
    if foto_id is None:
        return False
    return db.execute(text(
        _SNAPSHOT + " and upper(s.ticker) = :t limit 1"),
        {"f": foto_id, "t": limpio}).one_or_none() is not None


def _tickers_validos(db: Session, tickers: list[str] | None = None) -> set[str]:
    # Sin lista devuelve el conjunto entero (solo para quien de verdad lo necesita);
    # con lista, la pregunta va en SQL acotada a esos tickers (F8), en la sesion recibida.
    foto_id = _foto_completa_id(db)
    if foto_id is None:
        return {"SPY"}
    if tickers is None:
        filas = db.execute(text(_SNAPSHOT), {"f": foto_id}).all()
        return {"SPY"} | {str(f.ticker).upper() for f in filas}
    pedidos = sorted({str(t).strip().upper() for t in tickers if str(t).strip()})
    salida = {"SPY"} & set(pedidos)
    if pedidos:
        # Se pregunta por las variantes (BRK.B tambien vive en el snapshot como BRK-B).
        expandidas = sorted({v for t in pedidos for v in _variantes_ticker(t)})
        filas = db.execute(text(
            _SNAPSHOT + " and upper(s.ticker) = any(:ts)"),
            {"f": foto_id, "ts": expandidas}).all()
        salida |= {str(f.ticker).upper() for f in filas}
    return salida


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
    except (DBAPIError, TimeoutError):
        raise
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


def _ticker_valido_sistema(ticker: str | None) -> str:
    # Validez como sistema y sin conexion de usuario retenida (fase previa a la escritura).
    sistema = fabrica_sistema()
    try:
        return _ticker_valido_db(sistema, ticker)
    finally:
        sistema.close()


def _tickers_validos_sistema(tickers: list[str]) -> set[str]:
    sistema = fabrica_sistema()
    try:
        return _tickers_validos(sistema, tickers)
    finally:
        sistema.close()


def _tickers_cartera(db: Session, cartera_id: str) -> tuple[list[str], date | None]:
    # Misma lectura que _actualizar_pendiente: tickers y fecha mas vieja para precargar splits.
    filas = db.execute(text(f"""
        select ticker, acciones, fecha, tipo from liga.compras
        where cartera_id = cast(:c as uuid) order by ticker, {_ORDEN_MOVS}
    """), {"c": cartera_id}).all()
    tickers = sorted({str(f.ticker).upper() for f in filas})
    desde = min((f.fecha for f in filas if f.fecha is not None), default=None)
    return tickers, desde


def _splits_escritura(tickers, desde: date | None) -> dict:
    # Splits como sistema antes de la transaccion, con margen ante una edicion a la vez;
    # el split de hoy llega del vivo o de la fila ya guardada, como el resto de la peticion.
    if not tickers:
        return {}
    ordenados = sorted(tickers)
    hoy = _hoy_ny()
    splits = _splits_por_ticker(ordenados, (desde or hoy) - timedelta(days=366))
    try:
        vivo, _hora = _filas_vivas(None, ordenados)
    except Exception:
        vivo = {}
    recientes = _leer_cierres(ordenados, hoy - timedelta(days=7), hoy)
    return _splits_efectivos(splits, vivo, recientes, hoy)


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


def _filas_vivas(db: Session, tickers: list[str],
                 recargar: bool = True,
                 espera_pendiente: list | None = None) -> tuple[dict[str, dict], str | None]:
    """Precio, cambio del día y hora de consulta por ticker con la caché fresca compartida.
    Si un ticker no llega fresco usa los cierres guardados; la pública es de inscripciones.
    Con `recargar` falso no se descarga en la petición: se espera un cuarto de segundo a la
    descarga ya lanzada y, si no llegó, `espera_pendiente` recibe True (se sirve lo guardado)."""
    del db
    salida: dict[str, dict] = {}
    if not tickers:
        return salida, None
    try:
        if recargar:
            fresco = diario.vivo_tickers(tickers)
        else:
            diario.lanzar_cotizaciones(tickers)
            completo = diario.esperar_cotizaciones(tickers, 0.25)
            if espera_pendiente is not None:
                espera_pendiente.append(not completo)
            fresco = diario.vivo_desde_cotizaciones(diario.cotizaciones_en_cache(tickers))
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
            "dia": dia_dato,
            "dividendo": _decimal_de(datos["dividendo"])
            if dia_dato in (None, hoy) and datos.get("dividendo") is not None else None,
            "split": _decimal_de(datos["split"])
            if dia_dato in (None, hoy) and datos.get("split") is not None else None,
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
                "dia": ultimo.dia,
                "dividendo": _decimal_de(ultimo.dividendo) if ultimo.dia == hoy else None,
                "split": _decimal_de(ultimo.split) if ultimo.dia == hoy else None,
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
        except (DBAPIError, TimeoutError):
            raise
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


def _splits_vivos(splits: dict | None, vivo: dict | None, dia: date) -> dict[str, list]:
    # El split de hoy puede venir solo en el vivo: se suma copiando, sin duplicar el guardado.
    salida = {t: list(ev) for t, ev in (splits or {}).items()}
    for ticker, dato in (vivo or {}).items():
        crudo = dato.get("split") if isinstance(dato, dict) else None
        if crudo is None:
            continue
        factor = _decimal_de(crudo)
        if factor == 1:
            continue
        eventos = salida.setdefault(ticker, [])
        if not any(d == dia for d, _f in eventos):
            eventos.append((dia, factor))
            eventos.sort(key=lambda e: e[0])
    return salida


def _splits_efectivos(splits: dict | None, vivo: dict | None, cierres: dict | None,
                      dia: date) -> dict[str, list]:
    # Una sola fuente por peticion: cache de BD, split vivo de hoy y splits ya guardados
    # en las filas de hoy leidas en esta misma peticion (la cache puede ir por detras).
    salida = _splits_vivos(splits, vivo, dia)
    for ticker, filas in (cierres or {}).items():
        eventos = list(salida.get(ticker, []))
        nuevos = [e for e in eventos]
        for c in filas or []:
            if not c.split or c.split == 1.0:
                continue
            factor = _decimal_de(c.split)
            if not any(d == c.dia for d, _f in nuevos):
                nuevos.append((c.dia, factor))
        if len(nuevos) != len(eventos):
            nuevos.sort(key=lambda e: e[0])
            salida[ticker] = nuevos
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


def _actualizar_pendiente(db: Session, cartera_id: str,
                          splits_precargados: dict | None = None) -> None:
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
    splits_pend = splits_precargados if splits_precargados is not None else (
        _splits_por_ticker(
            sorted({str(f.ticker).upper() for f in filas}),
            min((f.fecha for f in filas), default=objetivo)) if filas else {})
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


def _hesion_cartera(db: Session, compras: list[Any], vivo: dict | None = None,
                    cierres: dict | None = None) -> list[dict]:
    # Coste medio ponderado: la venta descuenta al precio medio vigente en su fecha
    # y lo realizado queda fijado; los splits ajustan acciones y precio medio a la vez.
    por_ticker: dict[str, list[Any]] = {}
    for compra in compras:
        por_ticker.setdefault(compra.ticker, []).append(compra)
    splits: dict[str, list[tuple[date, Decimal]]] = {}
    if compras:
        desde = min(c.fecha for c in compras if getattr(c, "fecha", None) is not None)
        splits = _splits_efectivos(
            _splits_por_ticker(sorted(por_ticker), desde), vivo, cierres, _hoy_ny())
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
                               movs: list[dict],
                               splits_precargados: dict | None = None) -> None:
    del db
    if not movs:
        return
    splits = splits_precargados if splits_precargados is not None else _splits_por_ticker(
        [ticker], min(m["fecha"] for m in movs))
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
    elif _es_omega(estrategia_id):
        from app.liga.procesos import omega as omega_proceso

        datos = omega_proceso.datos_ficha(estrategia_id, False)[1]
        if cache_estrategia is not None:
            cache_estrategia[estrategia_id] = datos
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


def _objetivo_ventana(ultimo: date, per: str) -> date:
    # La ventana se cuenta en dias de calendario desde la ultima sesion, no en sesiones.
    if per == "semana":
        return ultimo - timedelta(days=7)
    if per == "mes":
        anio, mes = (ultimo.year - 1, 12) if ultimo.month == 1 else (ultimo.year, ultimo.month - 1)
        return date(anio, mes, min(ultimo.day, calendar.monthrange(anio, mes)[1]))
    if per in ("ano", "lustro"):
        anos = 1 if per == "ano" else 5
        try:
            return ultimo.replace(year=ultimo.year - anos)
        except ValueError:
            return ultimo.replace(year=ultimo.year - anos, day=28)
    return ultimo


def _valor_en_fecha(movs: list[dict], eventos: list, serie: list, dia: date) -> Decimal | None:
    # Valor a una fecha con el ultimo cierre en o antes de ella, en las unidades de ese dia.
    cierre = next((c for c in reversed(serie) if c.dia <= dia), None)
    if cierre is None:
        return None
    factor = _factor_splits(eventos, cierre.dia, dia)
    if factor == 0:
        return None
    return _acciones_en_cierre(movs, eventos, dia) * (_decimal_de(cierre.cierre) / factor)


def _ganancia_periodo(db: Session, posiciones: list[dict], per: str, base_dia: date,
                      end_dia: date, desde: date, cierres_precargados: dict | None,
                      splits_precargados: dict | None, vivo: dict | None = None,
                      sesion_viva: date | None = None) -> Decimal | None:
    """Dinero del tramo: valor final menos base y flujos cobrados o pagados tras la base."""
    movs_por_ticker: dict[str, list[dict]] = {}
    for p in posiciones:
        for m in p.get("movimientos") or []:
            movs_por_ticker.setdefault(str(p["ticker"]).upper(), []).append(m)
    if not movs_por_ticker:
        return None
    tickers = sorted(movs_por_ticker)
    cierres = cierres_precargados
    if cierres is None:
        try:
            cierres = _cierres(db, [*tickers, "SPY"], desde, end_dia)
        except (DBAPIError, TimeoutError):
            raise
        except Exception:
            return None
    splits = splits_precargados
    if splits is None:
        desde_movs = min(m["fecha"] for ms in movs_por_ticker.values() for m in ms
                         if m.get("fecha") is not None)
        try:
            splits = _splits_por_ticker(tickers, desde_movs)
        except (DBAPIError, TimeoutError):
            raise
        except Exception:
            return None
    splits = _splits_efectivos(splits, vivo if sesion_viva is not None else None,
                               cierres, sesion_viva or end_dia)
    total = Decimal(0)
    contado = False
    for ticker in tickers:
        movs = movs_por_ticker[ticker]
        eventos = splits.get(ticker, [])
        serie = cierres.get(ticker, []) or []

        if per == "total":
            valor_base = Decimal(0)
        else:
            valor_base = _valor_en_fecha(movs, eventos, serie, base_dia)
            if valor_base is None:
                if _acciones_en_cierre(movs, eventos, base_dia) > Decimal("0.000000001"):
                    return None
                valor_base = Decimal(0)
        valor_fin = None
        if sesion_viva is not None and vivo is not None:
            # Con el punto de hoy, el valor final es el vivo: lo comprado hoy ya esta dentro.
            dato_vivo = vivo.get(ticker) or {}
            dia_precio = dato_vivo.get("dia")
            if isinstance(dia_precio, datetime):
                dia_precio = dia_precio.date()
            if dato_vivo.get("precio") is not None and (
                    dia_precio == sesion_viva
                    or (dia_precio is None and dato_vivo.get("hoy_pct") is not None)):
                valor_fin = _acciones_en_cierre(movs, eventos, sesion_viva) * _decimal_de(
                    dato_vivo["precio"])
        if valor_fin is None:
            valor_fin = _valor_en_fecha(movs, eventos, serie, end_dia)
        if valor_fin is None:
            continue
        contado = True
        compras = ventas = dividendos = Decimal(0)
        for m in movs:
            fecha = m.get("fecha")
            if fecha is None or fecha > end_dia:
                continue
            if per != "total" and fecha <= base_dia:
                continue
            if m.get("tipo") == "dividendo":
                if m.get("importe") is not None:
                    dividendos += _decimal_de(m["importe"])
            elif m.get("acciones") is not None and m.get("precio") is not None:
                caja = _decimal_de(m["acciones"]) * _decimal_de(m["precio"])
                if m.get("tipo") == "venta":
                    ventas += caja
                else:
                    compras += caja
        total += valor_fin - valor_base - compras + ventas + dividendos
    # Sin ningun ticker con precio no hay cifra que ensenar, no un cero inventado.
    return total if contado else None


def _encadenar_pct(ultimo: Decimal, retorno: Decimal) -> Decimal:
    with localcontext() as ctx:
        ctx.prec = 28
        return ((Decimal(1) + ultimo / Decimal(100))
                * (Decimal(1) + retorno / Decimal(100)) - Decimal(1)) * Decimal(100)


def _posiciones_estrategia(
        db: Session, estrategia_id: str) -> tuple[list[tuple[str, Decimal]], date] | None:
    # Las de la ultima jornada formada o cerrada con su dia base, como en las coincidencias.
    filas = db.execute(text("""
        select p.ticker, p.peso, j.dia_base
        from liga.posiciones p
        join liga.inscripciones i on i.id = p.inscripcion_id
        join liga.jornadas j on j.id = i.jornada_id
        where i.estrategia_id = cast(:e as uuid)
          and i.jornada_id = (select max(i2.jornada_id) from liga.inscripciones i2
                              join liga.jornadas j2 on j2.id = i2.jornada_id
                              where i2.estrategia_id = cast(:e as uuid)
                                and j2.estado in ('formada', 'cerrada'))
        order by p.ticker
    """), {"e": str(estrategia_id)}).all()
    posiciones = [(str(f.ticker).upper(), _decimal_de(f.peso)) for f in filas
                  if _decimal_de(f.peso) > 0]
    if not posiciones:
        return None
    dia_base = filas[0].dia_base
    return posiciones, dia_base.date() if isinstance(dia_base, datetime) else dia_base


def _posiciones_vigentes(
        db: Session, estrategia_id: str,
        sesion: date) -> tuple[list[tuple[str, Decimal]], date] | None:
    # Solo la ronda en curso (formada con base anterior a la sesion): entre rondas no hay vigente.
    filas = db.execute(text("""
        select p.ticker, p.peso, j.dia_base
        from liga.posiciones p
        join liga.inscripciones i on i.id = p.inscripcion_id
        join liga.jornadas j on j.id = i.jornada_id
        where i.estrategia_id = cast(:e as uuid)
          and i.jornada_id = (select max(i2.jornada_id) from liga.inscripciones i2
                              join liga.jornadas j2 on j2.id = i2.jornada_id
                              where i2.estrategia_id = cast(:e as uuid)
                                and j2.estado = 'formada' and j2.dia_base < :s)
        order by p.ticker
    """), {"e": str(estrategia_id), "s": sesion}).all()
    posiciones = [(str(f.ticker).upper(), _decimal_de(f.peso)) for f in filas
                  if _decimal_de(f.peso) > 0]
    if not posiciones:
        return None
    dia_base = filas[0].dia_base
    return posiciones, dia_base.date() if isinstance(dia_base, datetime) else dia_base


def _visibilidad_desde_fila(fila, uid: str, pro: bool) -> str:
    # La unica regla de visibilidad de una estrategia: directo, cerrado o nada.
    if fila is None:
        return "nada"
    en_directo = (fila.dueno == uid
                  or (fila.tipo == "usuario" and fila.visibilidad == "publicada")
                  or (pro and fila.tipo == "casa"))
    if en_directo:
        return "directo"
    return "cerrado" if fila.tipo == "casa" else "nada"


def _visibilidad_estrategia(db: Session, estrategia_id: str, uid: str) -> str:
    fila = db.execute(text("""
        select e.dueno_id::text as dueno, e.tipo, e.visibilidad, e.casa_clave
        from liga.estrategias e where e.id = cast(:e as uuid)
    """), {"e": str(estrategia_id)}).one_or_none()
    if fila is None:
        return "nada"
    pro = bool(db.execute(text("select liga.es_pro()")).scalar_one())
    return _visibilidad_desde_fila(fila, uid, pro)


def _visibilidad_segura(db: Session, estrategia_id: str, uid: str) -> str:
    # Ante un fallo que no es de BD se cierra a "nada": abrir en directo enseñaría
    # datos de pago. La serie sigue, solo sin la línea de la estrategia enlazada.
    try:
        return _visibilidad_estrategia(db, estrategia_id, uid)
    except (DBAPIError, TimeoutError):
        raise
    except Exception:
        logger.exception("No se pudo comprobar la visibilidad de la estrategia enlazada")
        return "nada"


def _liberar_conexion(db: Session) -> None:
    # Devuelve la conexion al pool antes de la red: despues solo sesiones del sistema.
    try:
        db.rollback()
    except Exception:
        pass


@contextmanager
def _escritura(ident):  # noqa: ANN001, ANN202
    # La escritura abre su propia sesion de usuario tras soltar la primera: una transaccion sola,
    # con la puerta aal2 en el gancho de arranque (503 si no se puede comprobar, 403 si no pasa).
    from app.liga.db import sesion_como

    puerta = True
    try:
        with sesion_como(ident, exigir_puerta=True) as db:
            puerta = False
            yield db
    except HTTPException:
        raise
    except Exception:
        if puerta:
            raise HTTPException(
                503, "No se pudo comprobar la sesión. Prueba en un momento.") from None
        raise


def _precargar_estrategia_usuario(db: Session, ids,
                                   visibilidad_por_id: dict | None = None) -> tuple[dict, dict]:  # noqa: ANN001
    # Solo SQL del usuario: posiciones y tickers de la hoja, antes de soltar la conexion.
    posiciones: dict = {}
    tickers_ficha: dict = {}
    for eid in ids:
        if not eid:
            continue
        try:
            posiciones[eid] = _posiciones_vigentes(db, eid, _ultima_sesion(_ahora_ny())[0])
        except (DBAPIError, TimeoutError):
            raise
        except Exception:
            posiciones[eid] = None
        try:
            tickers_ficha[eid] = rendimiento.tickers_ficha(
                db, eid, solo_cerradas=(visibilidad_por_id or {}).get(eid, "directo") != "directo")
        except (DBAPIError, TimeoutError):
            raise
        except Exception:
            tickers_ficha[eid] = None
    return posiciones, tickers_ficha


def _completar_estrategia(db: Session, tickers_ficha: dict,
                           visibilidad_por_id: dict | None = None) -> dict:  # noqa: ANN001
    # Cierres como sistema y hoja en memoria: ya sin conexion de usuario retenida.
    cache: dict = {}
    hasta = _hoy_ny()
    omegas = _casas_omega(tickers_ficha.keys())
    for eid, datos_tickers in tickers_ficha.items():
        if eid in omegas:
            try:
                from app.liga.procesos import omega as omega_proceso

                cache[eid] = omega_proceso.datos_ficha(
                    eid, (visibilidad_por_id or {}).get(eid, "directo") != "directo")[1]
            except (DBAPIError, TimeoutError):
                raise
            except Exception:
                cache[eid] = {}
            continue
        if datos_tickers is None:
            cache[eid] = {}
            continue
        try:
            series = _cierres(db, datos_tickers[0], datos_tickers[1], hasta)
            cache[eid] = rendimiento.datos_ficha(
                db, eid, series_precargadas=series, base_precargada=datos_tickers[2],
                solo_cerradas=(visibilidad_por_id or {}).get(eid, "directo") != "directo")
        except (DBAPIError, TimeoutError):
            raise
        except Exception:
            cache[eid] = {}
    return cache


def _retorno_estrategia_hoy(db: Session, estrategia_id: str, sesion: date,
                            vivo: dict, precargadas: tuple | None) -> Decimal | None:
    """Retorno de hoy con la misma cuenta de la liga: pesos del dia base y vivo superpuesto."""
    if not precargadas:
        return None
    posiciones, dia_base = precargadas
    if not posiciones or dia_base > sesion:
        return None
    tickers = sorted({t for t, _peso in posiciones})
    faltan = [t for t in tickers if (vivo.get(t) or {}).get("precio") is None]
    if faltan:
        try:
            extra, _hora = _filas_vivas(db, faltan)
            vivo = {**vivo, **extra}
        except (DBAPIError, TimeoutError):
            raise
        except Exception:
            return None
    try:
        cierres_db = _cierres(db, tickers, dia_base, sesion)
    except (DBAPIError, TimeoutError):
        raise
    except Exception:
        return None
    cotizaciones: dict[str, list] = {}
    for t in tickers:
        dato = vivo.get(t) or {}
        dia_precio = dato.get("dia")
        if isinstance(dia_precio, datetime):
            dia_precio = dia_precio.date()
        if dato.get("precio") is not None and (
                dia_precio == sesion
                or (dia_precio is None and dato.get("hoy_pct") is not None)):
            cotizaciones[t] = [precios.Cierre(
                sesion, float(_decimal_de(dato["precio"])),
                float(_decimal_de(dato.get("dividendo") or 0)),
                float(_decimal_de(dato.get("split") or 1)))]
    cierres_mix = diario.superponer(cierres_db, cotizaciones, dia_base, sesion)
    if any(not any(c.dia == sesion for c in cierres_mix.get(t, [])) for t in tickers):
        return None
    try:
        r_hoy = rentabilidad_cartera(posiciones, cierres_mix, dia_base, sesion)
        if dia_base >= sesion:
            return Decimal(0)
        r_prev = rentabilidad_cartera(
            posiciones, cierres_mix, dia_base, _sesion_previa(sesion))
    except Exception:
        return None
    with localcontext() as ctx:
        ctx.prec = 28
        denominador = Decimal(1) + r_prev / Decimal(100)
        if denominador == 0:
            return None
        return ((Decimal(1) + r_hoy / Decimal(100)) / denominador - Decimal(1)) * Decimal(100)


def _curva_intradia_estrategia(db: Session, estrategia_id: str, sesion: date,
                               vivo: dict | None, precargadas: tuple | None,
                               ahora: datetime | None = None):
    """Curva intradia de la estrategia: pesos del dia base derivados al cierre previo."""
    if not precargadas:
        return None
    posiciones, dia_base = precargadas
    if not posiciones or dia_base >= sesion:
        return None
    ahora = ahora or _ahora_ny()
    hoy = _hoy_ny()
    previa = _sesion_previa(sesion)
    tickers = sorted({t for t, _peso in posiciones})
    if vivo is None:
        try:
            vivo, _hora_v = _filas_vivas(db, [*tickers, "SPY"])
        except (DBAPIError, TimeoutError):
            raise
        except Exception:
            vivo = {}
    try:
        cierres_db = _cierres(db, [*tickers, "SPY"], dia_base, sesion)
        splits_db = _splits_por_ticker(tickers, dia_base)
    except (DBAPIError, TimeoutError):
        raise
    except Exception:
        return None
    splits = _splits_efectivos(splits_db, vivo, cierres_db, sesion)
    pesos: dict[str, Decimal] = {}
    cierre_previo: dict[str, Decimal] = {}
    div_ex: dict[str, Decimal] = {}
    for ticker, peso in posiciones:
        eventos = splits.get(ticker, [])
        precio_previa = _cierre_en_o_antes(cierres_db.get(ticker, []), previa)
        factor_previa = _factor_splits(eventos, previa, sesion)
        if precio_previa is None or not factor_previa:
            return None
        # El peso deriva con el dividendo reinvertido, como la serie oficial de la liga.
        niveles = precios.indice([c for c in cierres_db.get(ticker, []) if c.dia <= previa])
        if not niveles:
            return None
        cierre_previo[ticker] = precio_previa / factor_previa
        pesos[ticker] = _decimal_de(peso) * _decimal_de(niveles[max(niveles)]) \
            / cierre_previo[ticker]
        dato_vivo = (vivo.get(ticker) or {}).get("dividendo") if sesion == hoy else None
        div_ex[ticker] = _dividendo_ex(cierres_db.get(ticker, []), sesion, dato_vivo)
    caja = Decimal(100) - sum((_decimal_de(p) for _t, p in posiciones), Decimal(0))
    if caja > 0:
        pesos["CAJA"] = caja
        cierre_previo["CAJA"] = Decimal(1)
        div_ex["CAJA"] = Decimal(0)
    spy_previo = _cierre_en_o_antes(cierres_db.get("SPY", []), previa)
    splits_spy = _splits_efectivos(
        _splits_por_ticker(["SPY"], previa) if previa else {}, vivo, cierres_db, sesion)
    factor_spy = _factor_splits(splits_spy.get("SPY", []), previa, sesion) if previa else Decimal(1)
    spy_div = _dividendo_ex(cierres_db.get("SPY", []), sesion,
                            (vivo.get("SPY") or {}).get("dividendo") if sesion == hoy else None)
    try:
        barras_raw = diario.intradia(sorted([*pesos, "SPY"]), sesion, ahora)
    except Exception:
        barras_raw = {}
    barras = {t: {h: _decimal_de(p) for h, p in barras_raw.get(t, {}).items()} for t in pesos}
    barras_spy = {h: _decimal_de(p) for h, p in barras_raw.get("SPY", {}).items()}
    cierre_hora = diario.cierre_sesion(sesion)
    hora_vivo = ahora.strftime("%H:%M") \
        if sesion == hoy and time(9, 30) <= ahora.time() < cierre_hora else None
    hora_fin = cierre_hora.strftime("%H:%M") if sesion < hoy or ahora.time() >= cierre_hora \
        else (hora_vivo or ahora.strftime("%H:%M"))
    dia_pct = _retorno_estrategia_hoy(db, estrategia_id, sesion, vivo, precargadas)
    spy_ret_guardado = None
    cierre_spy_sesion = next(
        (c for c in cierres_db.get("SPY", []) if c.dia == sesion), None)
    if cierre_spy_sesion is not None and spy_previo is not None and factor_spy:
        spy_ret_guardado = ((_decimal_de(cierre_spy_sesion.cierre) + spy_div)
                            / (spy_previo / factor_spy) - Decimal(1)) * Decimal(100)
    valores_c, valores_s, tiempos = _curva_intradia(
        pesos, cierre_previo, div_ex, barras, barras_spy,
        (spy_previo / factor_spy if spy_previo is not None else None), spy_div,
        dia_pct, hora_vivo, hora_fin,
        spy_retorno_vivo=_pct_de((vivo.get("SPY") or {}).get("hoy_pct"))
        if sesion == hoy else None,
        spy_retorno_guardado=spy_ret_guardado)
    if not tiempos:
        return None
    return tiempos, valores_c, valores_s


def _curva_intradia_omega(db: Session, estrategia_id: str, sesion: date,
                          vivo: dict | None, ahora: datetime | None = None):
    """Curva intradia de Omega desde sus huecos (`liga.omega_operaciones`), con el motor.

    Devuelve (tiempos, valores, valores_sp) como `_curva_intradia_estrategia`, o None si la
    estrategia no es Omega o no tiene ronda formada en curso."""
    from types import SimpleNamespace

    from app.liga.motor.omega_huecos import rentabilidad_mes
    from app.liga.motor.rentabilidad import rentabilidad_sp
    from app.liga.procesos import omega as omega_proceso

    ahora = ahora or _ahora_ny()
    hoy = _hoy_ny()
    previa = _sesion_previa(sesion)
    sistema = fabrica_sistema()
    try:
        fila = sistema.execute(text("""
            select j.id, j.dia_base, j.temporada_id from liga.jornadas j
            where j.id in (select jornada_id from liga.inscripciones
                           where estrategia_id = cast(:e as uuid))
              and j.estado = 'formada'
              and exists (select 1 from liga.estrategias o
                          where o.id = cast(:e as uuid) and o.casa_clave = 'omega')
            order by j.dia_base desc, j.id desc limit 1
        """), {"e": str(estrategia_id)}).one_or_none()
        if fila is None:
            return None
        dia_base = fila.dia_base.date() if isinstance(fila.dia_base, datetime) else fila.dia_base
        if dia_base >= sesion:
            return None
        jornada = SimpleNamespace(id=fila.id, dia_base=dia_base, temporada_id=fila.temporada_id)
        ops = [o for o in omega_proceso.operaciones(sistema, jornada) if o.entrada_dia <= sesion]
        if not ops:
            return None
        tickers = sorted({o.ticker for o in ops})
        desde = min(min(o.entrada_dia for o in ops), dia_base)
        cierres_db = precios.series(sistema, [*tickers, "SPY"], desde, sesion)
    except (DBAPIError, TimeoutError):
        raise
    except Exception:
        return None
    finally:
        sistema.close()
    # Una cartera trae solo el precio vivo de sus empresas: aqui se piden las que falten.
    faltan = [t for t in [*tickers, "SPY"] if t not in (vivo or {})]
    if faltan:
        try:
            vivo = {**(vivo or {}), **_filas_vivas(db, faltan)[0]}
        except (DBAPIError, TimeoutError):
            raise
        except Exception:
            vivo = dict(vivo or {})
    try:
        barras_raw = diario.intradia(sorted([*tickers, "SPY"]), sesion, ahora)
    except Exception:
        barras_raw = {}
    barras = {t: {h: _decimal_de(p) for h, p in barras_raw.get(t, {}).items()}
              for t in [*tickers, "SPY"]}
    cierre_hora = diario.cierre_sesion(sesion)
    hora_vivo = ahora.strftime("%H:%M") \
        if sesion == hoy and time(9, 30) <= ahora.time() < cierre_hora else None
    hora_fin = cierre_hora.strftime("%H:%M") if sesion < hoy or ahora.time() >= cierre_hora \
        else (hora_vivo or ahora.strftime("%H:%M"))

    def _precio_en(t: str, hora: str):
        dato = vivo.get(t) or {}
        dia_dato = dato.get("dia")
        if isinstance(dia_dato, datetime):
            dia_dato = dia_dato.date()
        en_vivo = hora == hora_vivo or (hora_vivo is None and hora == hora_fin)
        if en_vivo and sesion == hoy and dato.get("precio") is not None \
                and dia_dato in (None, sesion):
            return _decimal_de(dato["precio"])
        previas_b = [h for h in barras.get(t, {}) if h <= hora]
        if previas_b:
            return barras[t][max(previas_b)]
        guardado = next((c for c in cierres_db.get(t, []) if c.dia == sesion), None)
        if guardado is not None:
            return _decimal_de(guardado.cierre)
        previo = _cierre_en_o_antes(cierres_db.get(t, []), previa)
        if previo is not None:
            return previo
        entradas = [o.entrada_precio for o in ops if o.ticker == t and o.entrada_dia == sesion]
        return _decimal_de(entradas[0]) if entradas else None

    def _mix(hora: str):
        mezcla: dict[str, list] = {}
        for t in [*tickers, "SPY"]:
            precio = _precio_en(t, hora)
            if precio is None:
                return None
            guardado = next((c for c in cierres_db.get(t, []) if c.dia == sesion), None)
            if guardado is not None:
                dividendo, split = float(guardado.dividendo or 0), float(guardado.split or 1)
            elif sesion == hoy:
                dato = vivo.get(t) or {}
                dividendo = float(_decimal_de(dato.get("dividendo") or 0))
                split = float(_decimal_de(dato.get("split") or 1))
            else:
                dividendo, split = 0.0, 1.0
            mezcla[t] = [c for c in cierres_db.get(t, []) if c.dia < sesion] + [
                precios.Cierre(sesion, float(precio), dividendo, split)]
        return mezcla

    horas = sorted({"09:30", hora_fin, *(h for bh in barras.values() for h in bh)})
    # El motor da el acumulado de la ronda: el dia es ese acumulado frente al del cierre previo.
    valores_e: list = []
    valores_s: list = []
    try:
        base_e = Decimal(1) + rentabilidad_mes(ops, cierres_db, dia_base, previa) / 100
        base_s = Decimal(1) + rentabilidad_sp(cierres_db.get("SPY", []), dia_base, previa) / 100
        for hora in horas:
            mezcla = {} if hora == "09:30" else _mix(hora)
            if mezcla is None:
                return None
            if not mezcla:
                valores_e.append(Decimal(0))
                valores_s.append(Decimal(0))
                continue
            acum_e = Decimal(1) + rentabilidad_mes(ops, mezcla, dia_base, sesion) / 100
            acum_s = Decimal(1) + rentabilidad_sp(mezcla["SPY"], dia_base, sesion) / 100
            valores_e.append((acum_e / base_e - 1) * 100)
            valores_s.append((acum_s / base_s - 1) * 100)
    except Exception:
        logger.exception("No se pudo calcular el dia de Omega")
        return None
    return horas, valores_e, valores_s


def _es_omega(estrategia_id: str) -> bool:
    sistema = fabrica_sistema()
    if sistema.get_bind().dialect.name != "postgresql":
        sistema.close()
        return False
    try:
        fila = sistema.execute(text(
            "select casa_clave from liga.estrategias where id = cast(:e as uuid)"),
            {"e": str(estrategia_id)}).one_or_none()
    except (DBAPIError, TimeoutError):
        raise
    except Exception:
        return False
    finally:
        sistema.close()
    return bool(fila is not None and fila.casa_clave == "omega")


def _casas_omega(ids) -> set[str]:  # noqa: ANN001
    lista = [str(i) for i in ids if i]
    if not lista:
        return set()
    sistema = fabrica_sistema()
    if sistema.get_bind().dialect.name != "postgresql":
        sistema.close()
        return set()
    try:
        return {str(f.id) for f in sistema.execute(text(
            "select id::text as id from liga.estrategias "
            "where casa_clave = 'omega' and id = any(cast(:ids as uuid[]))"),
            {"ids": lista})}
    except (DBAPIError, TimeoutError):
        raise
    except Exception:
        return set()
    finally:
        sistema.close()


def _calcular_series_para(db: Session, desde: date, posiciones: list[dict],
                          estrategia_id: str | None, per: str,
                          cierres_precargados: dict | None = None,
                          splits_precargados: dict | None = None,
                          cache_estrategia: dict | None = None,
                          vivo: dict | None = None,
                          posiciones_estrategia_pre: dict | None = None,
                          visibilidad: str = "directo",
                          ) -> tuple[dict, list[date], list[Decimal]]:
    hasta = _hoy_ny()
    if desde > hasta or not posiciones:
        return {"c": [], "s": [], "e": [], "excluidas": [], "d": [],
                "inicio": desde.isoformat()}, [], []
    # Fase de usuario primero: posiciones y tickers de la hoja; el resto ya es sistema o red.
    posiciones_est = None
    tickers_ficha = None
    if estrategia_id:
        if posiciones_estrategia_pre is not None:
            posiciones_est = posiciones_estrategia_pre.get(estrategia_id)
        else:
            try:
                posiciones_est = _posiciones_vigentes(
                    db, estrategia_id, _ultima_sesion(_ahora_ny())[0])
            except (DBAPIError, TimeoutError):
                raise
            except Exception:
                posiciones_est = None
        if cache_estrategia is None or estrategia_id not in cache_estrategia:
            try:
                tickers_ficha = rendimiento.tickers_ficha(
                    db, estrategia_id, solo_cerradas=visibilidad != "directo")
            except (DBAPIError, TimeoutError):
                raise
            except Exception:
                tickers_ficha = None
    _liberar_conexion(db)
    if estrategia_id and (cache_estrategia is None or estrategia_id not in cache_estrategia):
        if cache_estrategia is None:
            cache_estrategia = {}
        if tickers_ficha is None:
            cache_estrategia[estrategia_id] = {}
        elif _es_omega(estrategia_id):
            try:
                from app.liga.procesos import omega as omega_proceso

                cache_estrategia[estrategia_id] = omega_proceso.datos_ficha(
                    estrategia_id, visibilidad != "directo")[1]
            except (DBAPIError, TimeoutError):
                raise
            except Exception:
                cache_estrategia[estrategia_id] = {}
        else:
            try:
                series_f = _cierres(db, tickers_ficha[0], tickers_ficha[1], hasta)
                cache_estrategia[estrategia_id] = rendimiento.datos_ficha(
                    db, estrategia_id, series_precargadas=series_f,
                    base_precargada=tickers_ficha[2],
                    solo_cerradas=visibilidad != "directo")
            except (DBAPIError, TimeoutError):
                raise
            except Exception:
                cache_estrategia[estrategia_id] = {}
    dias, c, excluidas = _serie_cartera(db, desde, posiciones, hasta,
                                        cierres_precargados, splits_precargados)
    if not dias:
        # Sin curva guardada (primera compra hoy): la ganancia es la acumulada en vivo.
        _liberar_conexion(db)
        vivo_g = vivo
        if vivo_g is None:
            try:
                vivo_g, _hora_g = _filas_vivas(
                    db, sorted({str(p["ticker"]).upper() for p in posiciones} | {"SPY"}))
            except Exception:
                vivo_g = {}
        ganancia_dec = _ganancia_periodo(
            db, posiciones, "total", hasta, hasta, desde,
            cierres_precargados, splits_precargados, vivo=vivo_g, sesion_viva=hasta)
        return {"c": [], "s": [], "e": [], "excluidas": excluidas, "d": [],
                "inicio": desde.isoformat(),
                "ganancia": (_fmt_importe(ganancia_dec)
                               if ganancia_dec is not None else None)}, [], []
    s, e = _serie_referencia(db, estrategia_id, dias, hasta,
                             cierres_precargados, cache_estrategia)
    # Punto de hoy encadenado si la diaria es de una sesion aun sin guardar en cierres.
    # No vuelve en dias/c: la diaria de cierre usa los dos ultimos dias guardados.
    viva: tuple[date, Decimal, dict] | None = None
    vivo_g = vivo
    splits_g = splits_precargados
    cierres_g = cierres_precargados
    movs_vivos: dict[str, list[dict]] = {}
    for p in posiciones:
        for m in p.get("movimientos") or []:
            movs_vivos.setdefault(str(p["ticker"]).upper(), []).append(m)
    if movs_vivos and per != "dia":
        tickers_vivos = sorted(movs_vivos)
        if vivo_g is None:
            try:
                vivo_g, _hora_viva = _filas_vivas(db, [*tickers_vivos, "SPY"])
            except Exception:
                vivo_g = {}
        if splits_g is None:
            desde_movs = min(m["fecha"] for ms in movs_vivos.values() for m in ms
                             if m.get("fecha") is not None)
            try:
                splits_g = _splits_por_ticker(tickers_vivos, desde_movs)
            except Exception:
                splits_g = {}
        if cierres_g is None:
            try:
                cierres_g = _cierres(db, [*tickers_vivos, "SPY"], desde, hasta)
            except Exception:
                cierres_g = {}
        dia_txt_v, dia_fecha_v, _pp, _pu, _pt = _calcular_diaria(
            movs_vivos, vivo_g, splits_g, hasta, dias, c, cierres_g, con_por_pos=False)
        if dia_txt_v is not None and dia_fecha_v is not None and dia_fecha_v > dias[-1]:
            viva = (dia_fecha_v, _pct_de(dia_txt_v), vivo_g)
    dias_ext, c_ext, s_ext, e_ext = dias, c, s, e
    if viva is not None:
        fecha_v, dia_dec, vivo_g = viva
        dias_ext = [*dias, fecha_v]
        c_ext = [*c, _encadenar_pct(c[-1], dia_dec)]
        if len(s) == len(dias):
            spy_dec = _pct_de((vivo_g.get("SPY") or {}).get("hoy_pct"))
            s_ext = [*s, _encadenar_pct(s[-1], spy_dec)
                     if spy_dec is not None and s[-1] is not None else None]
        if estrategia_id and len(e) == len(dias) and visibilidad == "directo":
            est_dec = _retorno_estrategia_hoy(db, estrategia_id, fecha_v, vivo_g, posiciones_est)
            e_ext = [*e, _encadenar_pct(e[-1], est_dec)
                     if est_dec is not None and e[-1] is not None else None]
    if visibilidad == "nada":
        e_ext = []
    s, e = s_ext, e_ext
    dias_txt = [d.isoformat() for d in dias_ext]
    c_formatear = c_ext
    corte = 0
    if per in ("semana", "mes", "ano", "lustro") and len(c_ext) > 1:
        # Base: ultimo cierre en o antes del mismo dia de hace una semana, un mes o un ano.
        corte = max(0, bisect_right(dias_ext, _objetivo_ventana(dias_ext[-1], per)) - 1)
        ventana_c = c_ext[corte:]
        ventana_s = s_ext[corte:] if s_ext else s_ext
        ventana_e = e_ext[corte:] if e_ext else e_ext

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

        c_formatear, s, e = _rebasar(ventana_c), _rebasar(ventana_s), _rebasar(ventana_e)
        dias_txt = dias_txt[corte:] if corte else dias_txt
    ganancia_dec = _ganancia_periodo(
        db, posiciones, per, dias_ext[corte], dias_ext[-1], desde, cierres_g, splits_g,
        vivo=(viva[2] if viva is not None else None),
        sesion_viva=(viva[0] if viva is not None else None)) if per != "dia" else None
    serie = {
        "c": [_fmt_pct(v) for v in c_formatear],
        "s": [(_fmt_pct(v) if v is not None else "") for v in s],
        # Sin valor (la estrategia aun no habia empezado) viaja "" para no romper a las apps.
        "e": [(_fmt_pct(v) if v is not None else "") for v in e] if estrategia_id else [],
        "excluidas": excluidas,
        "d": dias_txt,
        "inicio": dias_txt[0] if dias_txt else desde.isoformat(),
        "ganancia": _fmt_importe(ganancia_dec) if ganancia_dec is not None else None,
    }
    return serie, dias, c


def _series_para(db: Session, desde: date, posiciones: list[dict],
                 estrategia_id: str | None, per: str,
                 cierres_precargados: dict | None = None,
                 splits_precargados: dict | None = None,
                 cache_estrategia: dict | None = None,
                 vivo: dict | None = None,
                 posiciones_estrategia_pre: dict | None = None,
                 visibilidad: str = "directo") -> dict:
    serie, _dias, _c = _calcular_series_para(
        db, desde, posiciones, estrategia_id, per,
        cierres_precargados, splits_precargados, cache_estrategia, vivo=vivo,
        posiciones_estrategia_pre=posiciones_estrategia_pre, visibilidad=visibilidad)
    return serie


def _acciones_en_cierre(movs: list[dict], eventos: list[tuple[date, Decimal]],
                        dia: date) -> Decimal:
    total = Decimal(0)
    for m in movs:
        fecha = m.get("fecha")
        if fecha is None or fecha > dia or m.get("tipo") == "dividendo":
            continue
        if m.get("acciones") is None:
            continue
        cantidad = _decimal_de(m["acciones"]) * _factor_splits(eventos, fecha, dia)
        total += cantidad if m.get("tipo", "compra") == "compra" else -cantidad
    return total


def _ponderar(pesos: dict[str, Decimal], retornos: dict[str, Decimal]) -> Decimal | None:
    # Media ponderada por el valor al cierre previo: la misma cuenta para la diaria y su curva.
    total = sum(pesos.values(), Decimal(0))
    if total <= 0:
        return None
    with localcontext() as ctx:
        ctx.prec = 28
        return sum(pesos[t] * retornos[t] for t in pesos) / total


def _sesion_previa(dia: date) -> date:
    # El cierre previo es la sesion bursatil anterior, no el dia de calendario de ayer.
    todas = calendario.sesiones()
    i = bisect_left(todas, dia) - 1
    return todas[i] if i >= 0 else dia - timedelta(days=1)


def _calcular_diaria(
    movs_por_ticker: dict[str, list[dict]],
    vivo: dict[str, dict],
    splits: dict[str, list[tuple[date, Decimal]]],
    hoy: date,
    dias_serie: list[date],
    niveles_serie: list[Decimal],
    cierres: dict[str, list],
    *,
    con_por_pos: bool = True,
) -> tuple[str | None, date | None, dict[str, str], dict[str, Decimal], Decimal | None]:
    """Diaria compartida con su dinero: porcentaje y dolares salen de los mismos pesos."""
    splits = _splits_efectivos(splits, vivo, cierres, hoy)
    previa = _sesion_previa(hoy)
    prev_abiertas: dict[str, Decimal] = {}
    abiertas_hoy: set[str] = set()
    for ticker, movs in movs_por_ticker.items():
        acc = _acciones_en_cierre(movs, splits.get(ticker, []), previa)
        if acc > Decimal("0.000000001"):
            prev_abiertas[ticker] = acc
        if _acciones_en_cierre(movs, splits.get(ticker, []), hoy) > Decimal("0.000000001"):
            abiertas_hoy.add(ticker)
    # La barra de hoy manda si la tiene cualquier abierta hoy o al cierre previo.
    hay_barra_hoy = any(
        (vivo.get(t) or {}).get("hoy_pct") is not None
        for t in set(prev_abiertas) | abiertas_hoy
    )
    with localcontext() as ctx:
        ctx.prec = 28
        if hay_barra_hoy:
            pesos_d: dict[str, Decimal] = {}
            retornos_d: dict[str, Decimal] = {}
            usd_d: dict[str, Decimal] = {}
            por_pos: dict[str, str] = {}
            for ticker, acc_prev in prev_abiertas.items():
                dato = vivo.get(ticker) or {}
                precio = dato.get("precio")
                if precio is None:
                    continue
                hoy_pct = dato.get("hoy_pct")
                cambio = Decimal(0) if hoy_pct is None else _decimal_de(hoy_pct)
                por_pos[ticker] = _fmt_pct(cambio)
                factor = Decimal(1) + cambio / Decimal(100)
                if factor <= 0:
                    continue
                # A las unidades del precio: el split convierte solo si el precio ya lo lleva.
                dia_precio = dato.get("dia") or (hoy if hoy_pct is not None else previa)
                if isinstance(dia_precio, datetime):
                    dia_precio = dia_precio.date()
                en_unidad_precio = acc_prev * _factor_a_base(
                    splits.get(ticker, []), previa, dia_precio)
                # El dividendo que va ex hoy entra en el precio previo: peso y dinero a la vez.
                div_precio = dato.get("dividendo") \
                    if dia_precio == hoy and dato.get("dividendo") is not None else None
                precio_previo = _decimal_de(precio) + (
                    _decimal_de(div_precio) if div_precio is not None else Decimal(0))
                pesos_d[ticker] = en_unidad_precio * (precio_previo / factor)
                retornos_d[ticker] = cambio
                usd_d[ticker] = pesos_d[ticker] * cambio / Decimal(100)
            for ticker in movs_por_ticker:
                if ticker in por_pos:
                    continue
                hoy_pct = (vivo.get(ticker) or {}).get("hoy_pct")
                if hoy_pct is not None:
                    # Sin acciones al cierre previo hay titulo en movimiento, pero sin dinero.
                    por_pos[ticker] = _fmt_pct(_decimal_de(hoy_pct))
            media = _ponderar(pesos_d, retornos_d)
            if media is None:
                return None, None, por_pos, usd_d, None
            return _fmt_pct(media), hoy, por_pos, usd_d, sum(usd_d.values(), Decimal(0))
        if len(dias_serie) < 2 or len(niveles_serie) < 2:
            return None, None, {}, {}, None
        prev_dia, ult_dia = dias_serie[-2], dias_serie[-1]
        base = Decimal(1) + niveles_serie[-2] / Decimal(100)
        fin = Decimal(1) + niveles_serie[-1] / Decimal(100)
        pct_dec = (fin / base - Decimal(1)) * Decimal(100) if base != 0 else None
        dia_pct = _fmt_pct(pct_dec) if pct_dec is not None else None
        if not con_por_pos:
            # Sin reparto: el dinero sale del valor previo total por la diaria de la curva.
            total_previo = Decimal(0)
            for ticker, movs in movs_por_ticker.items():
                acc_prev = _acciones_en_cierre(movs, splits.get(ticker, []), prev_dia)
                if acc_prev <= Decimal("0.000000001"):
                    continue
                cierre_previo = _cierre_en_o_antes(cierres.get(ticker, []), prev_dia)
                if cierre_previo is not None:
                    total_previo += acc_prev * cierre_previo
            usd_total = total_previo * pct_dec / Decimal(100) if pct_dec is not None else None
            return dia_pct, (ult_dia if dia_pct is not None else None), {}, {}, usd_total
        por_pos_cierre: dict[str, str] = {}
        usd_cierre: dict[str, Decimal] = {}
        for ticker in movs_por_ticker:
            con_base = _con_base(cierres.get(ticker, []), dias_serie[0])
            if not con_base or not any(c.dia <= prev_dia for c in con_base):
                continue
            niveles = sorted(precios.indice(con_base, dividendos=1.0).items())
            n_prev = _decimal_de(_nivel_en(niveles, prev_dia))
            n_ult = _decimal_de(_nivel_en(niveles, ult_dia))
            if n_prev != 0:
                por_pos_cierre[ticker] = _fmt_pct((n_ult / n_prev - Decimal(1)) * Decimal(100))
                acc_prev = _acciones_en_cierre(
                    movs_por_ticker[ticker], splits.get(ticker, []), prev_dia)
                cierre_previo = precios.cierre_en(con_base, prev_dia)
                if acc_prev > Decimal("0.000000001") and cierre_previo is not None:
                    usd_cierre[ticker] = acc_prev * _decimal_de(cierre_previo) * (
                        n_ult / n_prev - Decimal(1))
        usd_total = sum(usd_cierre.values(), Decimal(0)) if dia_pct is not None else None
        return (dia_pct, (ult_dia if dia_pct is not None else None), por_pos_cierre,
                usd_cierre, usd_total)


def _diaria_cartera(
    movs_por_ticker: dict[str, list[dict]],
    vivo: dict[str, dict],
    splits: dict[str, list[tuple[date, Decimal]]],
    hoy: date,
    dias_serie: list[date],
    niveles_serie: list[Decimal],
    cierres: dict[str, list],
    *,
    con_por_pos: bool = True,
) -> tuple[str | None, date | None, dict[str, str]]:
    """Rentabilidad diaria compartida por resumen y detalle: barra de hoy o ultimo cierre."""
    pct, fecha, por_pos, _usd_pos, _usd_total = _calcular_diaria(
        movs_por_ticker, vivo, splits, hoy, dias_serie, niveles_serie, cierres,
        con_por_pos=con_por_pos)
    return pct, fecha, por_pos


def _ultima_sesion(ahora: datetime) -> tuple[date, date | None]:
    # Con el mercado ya abierto manda hoy; antes de abrir, la ultima sesion de bolsa.
    hoy = ahora.date()
    todas = calendario.sesiones()
    if calendario.es_dia_de_bolsa(hoy) and ahora.time() >= time(9, 30):
        sesion = hoy
    else:
        i = bisect_left(todas, hoy) - 1
        sesion = todas[i] if i >= 0 else hoy
    j = bisect_left(todas, sesion) - 1
    return sesion, (todas[j] if j >= 0 else None)


def _cierre_en_o_antes(serie: list, dia: date) -> Decimal | None:
    previos = [c for c in serie if c.dia <= dia]
    return _decimal_de(previos[-1].cierre) if previos else None


def _dividendo_ex(serie: list, sesion: date, vivo_div: Decimal | None) -> Decimal:
    # El dividendo que va ex hoy suma en la rentabilidad del dia, como en la diaria.
    if vivo_div is not None:
        return vivo_div
    cierre = next((c for c in serie if c.dia == sesion), None)
    return _decimal_de(cierre.dividendo) if cierre else Decimal(0)


def _curva_intradia(
    pesos: dict[str, Decimal],
    cierre_previo: dict[str, Decimal],
    dividendo_ex: dict[str, Decimal],
    barras: dict[str, dict[str, Decimal]],
    barras_spy: dict[str, Decimal],
    cierre_previo_spy: Decimal | None,
    dividendo_spy: Decimal,
    dia_pct: Decimal | None,
    hora_vivo: str | None,
    hora_fin: str,
    *,
    spy_retorno_vivo: Decimal | None = None,
    spy_retorno_guardado: Decimal | None = None,
) -> tuple[list[Decimal], list[Decimal | None], list[str]]:
    """Curva del dia desde el cierre previo: abre en cero y cierra en la diaria compartida."""
    tickers = [t for t in pesos if cierre_previo.get(t, Decimal(0)) > 0]
    if not tickers:
        return [], [], []
    horas = sorted({h for t in tickers for h in barras.get(t, {})} | set(barras_spy))
    horas = [h for h in horas if "09:30" <= h <= "16:00"]
    actuales = {t: cierre_previo[t] for t in tickers}
    spy_actual = cierre_previo_spy
    pesos_previos = {t: pesos[t] * cierre_previo[t] for t in tickers}
    valores_c: list[Decimal] = [Decimal(0)]
    valores_s: list[Decimal | None] = [Decimal(0)]
    tiempos: list[str] = ["09:30"]

    def _punto(hora: str) -> None:
        nonlocal spy_actual
        for t in tickers:
            precio = barras.get(t, {}).get(hora)
            if precio is not None:
                actuales[t] = precio
        precio_spy = barras_spy.get(hora)
        if precio_spy is not None:
            spy_actual = precio_spy
        retornos = {t: (actuales[t] + dividendo_ex.get(t, Decimal(0)))
                    / cierre_previo[t] * Decimal(100) - Decimal(100) for t in tickers}
        valores_c.append(_ponderar(pesos_previos, retornos) or Decimal(0))
        if barras_spy and cierre_previo_spy:
            valores_s.append((spy_actual + dividendo_spy) / cierre_previo_spy
                             * Decimal(100) - Decimal(100))
        elif barras_spy:
            valores_s.append(Decimal(0))
        else:
            # Sin barras del SPY no hay curva suya: el cierre diario va al ultimo punto.
            valores_s.append(None)
        tiempos.append(hora)

    for hora in horas:
        if hora != "09:30":
            _punto(hora)
        else:
            for t in tickers:
                precio = barras.get(t, {}).get(hora)
                if precio is not None:
                    actuales[t] = precio
            if barras_spy.get(hora) is not None:
                spy_actual = barras_spy[hora]
    if len(valores_c) == 1:
        if dia_pct is None:
            return [], [], []
        fin_s = spy_retorno_vivo if spy_retorno_vivo is not None else spy_retorno_guardado
        return [Decimal(0), dia_pct], [Decimal(0), fin_s], ["09:30", hora_fin]
    if not barras_spy:
        valores_s[-1] = spy_retorno_vivo if spy_retorno_vivo is not None else spy_retorno_guardado
    if dia_pct is not None:
        if hora_vivo is not None and hora_vivo > tiempos[-1]:
            valores_c.append(dia_pct)
            valores_s.append(valores_s[-1])
            tiempos.append(hora_vivo)
        else:
            valores_c[-1] = dia_pct
    return valores_c, valores_s, tiempos


def _serie_dia_cartera(db: Session, agrupadas: list[dict],
                       estrategia_id: str | None,
                       precargadas_estrategia: tuple | None = None,
                       visibilidad: str = "directo") -> dict:
    # Solo pesa lo abierto al cierre previo: lo comprado o vendido hoy cuenta desde manana.
    ahora = _ahora_ny()
    hoy = ahora.date()
    sesion, previa = _ultima_sesion(ahora)
    vacia = {"c": [], "s": [], "e": [], "excluidas": [], "d": [], "t": [],
             "inicio": sesion.isoformat(), "ganancia": None}
    if previa is None:
        return vacia
    desde, posiciones_serie = _serie_desde_movimientos(agrupadas)
    if desde is None:
        return {**vacia, "inicio": _objetivo_cambios(ahora).isoformat()}
    movs: dict[str, list[dict]] = {p["ticker"]: p.get("movimientos", []) for p in agrupadas}
    splits: dict[str, list] = {p["ticker"]: p.get("splits", []) for p in agrupadas}
    tickers = sorted(movs)
    try:
        cierres = _leer_cierres([*tickers, "SPY"], min(desde, previa - timedelta(days=30)), hoy)
    except (DBAPIError, TimeoutError):
        raise
    except Exception:
        cierres = {}
    vivo, _hora = _filas_vivas(db, [*tickers, "SPY"])
    splits = _splits_efectivos(splits, vivo, cierres, hoy)
    # La estrategia no hace falta para la curva guardada del dia: sin su hoja ni su SQL.
    _serie_total, dias_s, niveles_c = _calcular_series_para(
        db, desde, posiciones_serie, None, "total", cierres, splits, vivo=vivo)
    dia_pct_txt, fecha_dia, _por_pos, _usd_pos, usd_total = _calcular_diaria(
        movs, vivo, splits, hoy, dias_s, niveles_c, cierres, con_por_pos=False)
    dia_pct = _pct_de(dia_pct_txt)
    # Recien abierto puede no haber precio de hoy: la sesion es la de la diaria, no la del reloj.
    if fecha_dia is not None and fecha_dia != sesion:
        sesion, previa = fecha_dia, _sesion_previa(fecha_dia)
    pesos: dict[str, Decimal] = {}
    cierre_previo: dict[str, Decimal] = {}
    div_ex: dict[str, Decimal] = {}
    excluidas: list[str] = []
    for ticker in tickers:
        en_previa = _acciones_en_cierre(movs.get(ticker, []), splits.get(ticker, []), previa)
        if en_previa <= Decimal("0.000000001"):
            continue
        factor = _factor_splits(splits.get(ticker, []), previa, sesion)
        previo = _cierre_en_o_antes(cierres.get(ticker, []), previa)
        if previo is None or factor == 0:
            excluidas.append(ticker)
            continue
        pesos[ticker] = en_previa * factor
        cierre_previo[ticker] = previo / factor
        dato_vivo = (vivo.get(ticker) or {}).get("dividendo") if sesion == hoy else None
        div_ex[ticker] = _dividendo_ex(cierres.get(ticker, []), sesion, dato_vivo)
    spy_previo = _cierre_en_o_antes(cierres.get("SPY", []), previa)
    cierre_spy_sesion = next((c for c in cierres.get("SPY", []) if c.dia == sesion), None)
    factor_spy = _decimal_de(cierre_spy_sesion.split) \
        if cierre_spy_sesion and cierre_spy_sesion.split else Decimal(1)
    spy_vivo = (vivo.get("SPY") or {}).get("dividendo") if sesion == hoy else None
    spy_div = _dividendo_ex(cierres.get("SPY", []), sesion, spy_vivo)
    try:
        barras_raw = diario.intradia(sorted([*pesos, "SPY"]), sesion, ahora)
    except Exception:
        barras_raw = {}
    barras = {t: {h: _decimal_de(p) for h, p in barras_raw.get(t, {}).items()} for t in pesos}
    barras_spy = {h: _decimal_de(p) for h, p in barras_raw.get("SPY", {}).items()}
    # El cierre real manda: en dias cortos la sesion acaba a las 13:00, no a las 16:00.
    cierre_hora = diario.cierre_sesion(sesion)
    hora_vivo = ahora.strftime("%H:%M") \
        if sesion == hoy and time(9, 30) <= ahora.time() < cierre_hora else None
    hora_fin = cierre_hora.strftime("%H:%M") if sesion < hoy or ahora.time() >= cierre_hora \
        else (hora_vivo or ahora.strftime("%H:%M"))
    spy_ret_vivo = _pct_de((vivo.get("SPY") or {}).get("hoy_pct")) if sesion == hoy else None
    spy_ret_guardado = None
    if cierre_spy_sesion is not None and spy_previo is not None and factor_spy:
        spy_ret_guardado = ((_decimal_de(cierre_spy_sesion.cierre) + spy_div)
                            / (spy_previo / factor_spy) - Decimal(1)) * Decimal(100)
    valores_c, valores_s, horas = _curva_intradia(
        pesos, cierre_previo, div_ex, barras, barras_spy,
        (spy_previo / factor_spy if spy_previo is not None else None), spy_div,
        dia_pct, hora_vivo, hora_fin,
        spy_retorno_vivo=spy_ret_vivo, spy_retorno_guardado=spy_ret_guardado)
    valores_e: list[str] = []
    if estrategia_id and visibilidad != "nada":
        if visibilidad == "cerrado":
            valores_e = [""] * len(horas)
        else:
            curva_e = _curva_intradia_estrategia(
                db, str(estrategia_id), sesion, vivo, precargadas_estrategia, ahora)
            if curva_e is None:
                curva_e = _curva_intradia_omega(
                    db, str(estrategia_id), sesion, vivo, ahora)
            if curva_e is not None:
                tiempos_e, lista_e, _lista_s = curva_e
                # Ultimo valor conocido en o antes de cada hora; el ultimo punto es siempre
                # el retorno diario de la estrategia cuando se conoce.
                alineados: list[str] = []
                for h in horas:
                    idx = bisect_right(tiempos_e, h) - 1
                    alineados.append(_fmt_pct(lista_e[idx]) if idx >= 0 else "")
                if alineados and lista_e:
                    alineados[-1] = _fmt_pct(lista_e[-1])
                valores_e = alineados
            else:
                valores_e = [""] * len(horas)
    return {
        "c": [_fmt_pct(v) for v in valores_c],
        "s": [(_fmt_pct(v) if v is not None else "") for v in valores_s],
        "e": valores_e,
        "excluidas": excluidas,
        "d": [sesion.isoformat()] * len(valores_c),
        "t": horas,
        "inicio": sesion.isoformat(),
        "ganancia": _fmt_importe(usd_total) if usd_total is not None else None,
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
    movs_resumen: dict[str, dict[str, list[dict]]] = {}
    for fila in posiciones:
        movs_resumen.setdefault(fila.cartera_id, {}).setdefault(
            fila.ticker, []).append(_movimiento_dict(fila))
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
    hoy = _hoy_ny()
    tickers = sorted({f.ticker for f in posiciones}
                     | {t for suyos in por_lista.values() for t in suyos})
    # SQL del usuario terminado: precarga de estrategia y conexion suelta antes de la red.
    vis_resumen = {eid: _visibilidad_segura(db, eid, ident.uid)
                   for eid in {c.estrategia_id for c in carteras if c.estrategia_id}}
    posiciones_pre, tickers_resumen = _precargar_estrategia_usuario(
        db, set(vis_resumen), visibilidad_por_id=vis_resumen)
    _liberar_conexion(db)
    cache_estrategia = _completar_estrategia(db, tickers_resumen, visibilidad_por_id=vis_resumen)
    # El resumen se sondea cada 2 min: espera acotada (0,25 s) y lo guardado mientras tanto.
    pendientes_cot: list = []
    vivo, hora = (_filas_vivas(db, sorted({*tickers, "SPY"}), recargar=False,
                              espera_pendiente=pendientes_cot)
                  if tickers else ({}, None))
    nombres = _nombres_empresas(tickers) if tickers else {}
    # Cierres y splits se piden una vez para todas las carteras.
    # Cierres y splits una sola vez para todas las carteras, ya fusionados con el vivo:
    # la misma fuente alimenta las posiciones del resumen y las series del lote.
    precargados: dict[str, list] = {}
    splits_precargados: dict[str, list[tuple[date, Decimal]]] = {}
    if posiciones:
        desde_min = min(f.fecha for f in posiciones)
        tickers_movs = sorted({f.ticker for f in posiciones})
        precargados = _leer_cierres([*tickers_movs, "SPY"], desde_min, hoy)
        splits_precargados = _splits_efectivos(
            _splits_por_ticker(tickers_movs, desde_min), vivo, precargados, hoy)
    por_cartera: dict[str, dict[str, Decimal]] = {}
    for fila in posiciones:
        tipo = _tipo_movimiento(fila)
        if tipo == "dividendo" or fila.acciones is None:
            continue
        ajustadas = _decimal_de(fila.acciones) * _factor_splits(
            splits_precargados.get(fila.ticker, []), fila.fecha)
        destino = por_cartera.setdefault(fila.cartera_id, {})
        if tipo == "venta":
            destino[fila.ticker] = destino.get(fila.ticker, Decimal(0)) - ajustadas
        else:
            destino[fila.ticker] = destino.get(fila.ticker, Decimal(0)) + ajustadas
    # Mismo umbral de polvo que en la posicion (1e-9): si no, el resumen y el detalle difieren.
    por_cartera = {cid: {t: v for t, v in ps.items() if v > Decimal("0.000000001")}
                   for cid, ps in por_cartera.items()}
    datos_movs: dict[str, tuple[date, list[dict]]] = {}
    for cid, por_ticker_movs in movs_resumen.items():
        agrupadas = [{"ticker": t, "acciones": por_cartera.get(cid, {}).get(t, Decimal(0)),
                      "movimientos": ms} for t, ms in sorted(por_ticker_movs.items())]
        desde, posiciones_serie = _serie_desde_movimientos(agrupadas)
        if desde is not None:
            datos_movs[cid] = (desde, posiciones_serie)
    def _cifras_batch(cartera_id: str, estrategia_id: str | None) -> dict[str, Any]:
        datos = datos_movs.get(cartera_id)
        if datos is None:
            return {"dif": None, "rentabilidad": None, "dia_pct": None, "dia_fecha": None,
                    "dia_usd": None}
        serie, dias_s, niveles_c = _calcular_series_para(
            db, datos[0], datos[1], estrategia_id, "total",
            precargados, splits_precargados, cache_estrategia, vivo=vivo,
            posiciones_estrategia_pre=posiciones_pre,
            visibilidad=vis_resumen.get(estrategia_id, "directo"))
        # Un solo punto es la base de la curva: todavia no hay resultado que ensenar.
        total = _pct_de(serie["c"][-1]) if len(serie["c"]) > 1 else None
        # Sin sesiones de la estrategia la diferencia es contra el S&P 500.
        contra = bool(estrategia_id) and any(_pct_de(v) is not None for v in serie.get("e") or [])
        # El resumen no reparte por posicion: calcularlo seria trabajo tirado por cartera.
        dia_pct, dia_fecha, _dia_pos, _usd_pos, usd_total = _calcular_diaria(
            movs_resumen.get(cartera_id, {}), vivo, splits_precargados,
            hoy, dias_s, niveles_c, precargados, con_por_pos=False)
        return {"dif": _dif_de_serie(serie, estrategia_id), "contra_estrategia": contra,
                "rentabilidad": None if total is None else _fmt_pct(total),
                "dia_pct": dia_pct, "dia_fecha": dia_fecha,
                "dia_usd": _fmt_importe(usd_total) if usd_total is not None else None}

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
            **_cifras_batch(cartera.id, cartera.estrategia_id),
            posiciones=[_precio_out(t) for t in sorted(ps)],
        ))
    listas_out = []
    for lista in listas:
        suyos = por_lista.get(lista.id, [])
        listas_out.append(ListaResumenOut(
            id=lista.id, nombre=lista.nombre, empresas=len(suyos), items=suyos,
            precios=[_precio_out(t) for t in suyos]))
    return SeguimientoOut(carteras=carteras_out, listas=listas_out,
                          hora_consulta=hora or "",
                          cotizaciones_pendientes=bool(pendientes_cot and pendientes_cot[0]))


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
    cartera = _cartera_propia(db, id)
    compras = db.execute(text("""
        select id::text as id, ticker, acciones, precio, fecha, origen, tipo, importe
        from liga.compras where cartera_id = cast(:c as uuid)
        order by creada_en, id
    """), {"c": str(id)}).all()
    # SQL del usuario terminado: precarga de estrategia y conexion suelta antes de la red.
    vis_detalle = _visibilidad_segura(db, cartera.estrategia_id, ident.uid) \
        if cartera.estrategia_id else "directo"
    posiciones_pre, tickers_detalle = _precargar_estrategia_usuario(
        db, [cartera.estrategia_id] if cartera.estrategia_id else [],
        visibilidad_por_id={cartera.estrategia_id: vis_detalle} if cartera.estrategia_id else None)
    _liberar_conexion(db)
    tickers_todos = sorted({str(f.ticker).upper() for f in compras})
    vivo, hora = _filas_vivas(db, sorted({*tickers_todos, "SPY"})) \
        if tickers_todos else ({}, None)
    desde_min = min((f.fecha for f in compras if f.fecha is not None), default=None)
    cierres_detalle = _cierres(db, [*tickers_todos, "SPY"], desde_min, _hoy_ny()) \
        if desde_min is not None else {}
    agrupadas = _hesion_cartera(db, compras, vivo, cierres_detalle)
    tickers = [p["ticker"] for p in agrupadas]
    cache_estrategia_pre = _completar_estrategia(
        db, tickers_detalle,
        visibilidad_por_id={cartera.estrategia_id: vis_detalle} if cartera.estrategia_id else None)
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
    hoy = _hoy_ny()
    splits_detalle = {p["ticker"]: p.get("splits", []) for p in agrupadas}
    movs_detalle = {p["ticker"]: p.get("movimientos", []) for p in agrupadas}
    if desde_serie is None:
        serie = {"c": [], "s": [], "e": [], "d": [],
                 "inicio": _objetivo_cambios(_ahora_ny()).isoformat()}
        dias_s, niveles_c = [], []
    else:
        serie, dias_s, niveles_c = _calcular_series_para(
            db, desde_serie, posiciones_serie, cartera.estrategia_id, "total",
            cierres_detalle, splits_detalle, cache_estrategia_pre, vivo=vivo,
            posiciones_estrategia_pre=posiciones_pre, visibilidad=vis_detalle)
    dia_pct, dia_fecha, dia_por_pos, dia_usd_pos, dia_usd_total = _calcular_diaria(
        movs_detalle, vivo, splits_detalle, hoy, dias_s, niveles_c, cierres_detalle)
    posiciones = [
        p.model_copy(update={
            "dia_pct": dia_por_pos.get(p.ticker),
            "dia_usd": _fmt_importe(dia_usd_pos[p.ticker]) if p.ticker in dia_usd_pos else None})
        for p in posiciones
    ]
    return CarteraDetalleOut(
        id=cartera.id, nombre=cartera.nombre, estrategia_id=cartera.estrategia_id,
        valor=_fmt_importe(valor_total), hora_consulta=hora or "",
        dia_pct=dia_pct, dia_fecha=dia_fecha,
        dia_usd=_fmt_importe(dia_usd_total) if dia_usd_total is not None else None,
        posiciones=posiciones, serie=SerieOut(**serie),
    )


@router.get("/carteras/{id}/serie", response_model=SerieOut)
def serie_cartera(id: uuid.UUID,
                  per: Literal["dia", "semana", "mes", "ano", "lustro", "total"] = Query("total"),
                  ident: Identidad = Depends(require_usuario),
                  db: Session = Depends(db_usuario)) -> SerieOut:
    cartera = _cartera_propia(db, id)
    compras = db.execute(text("""
        select id::text as id, ticker, acciones, precio, fecha, origen, tipo, importe
        from liga.compras where cartera_id = cast(:c as uuid)
        order by creada_en, id
    """), {"c": str(id)}).all()
    desde_preliminar = min((f.fecha for f in compras if f.fecha is not None), default=None)
    if desde_preliminar is None:
        return SerieOut(c=[], s=[], e=[], d=[], t=[],
                        inicio=_objetivo_cambios(_ahora_ny()).isoformat())
    # SQL del usuario terminado: precarga salvo la hoja en dia y conexion suelta antes de la red.
    vis_serie = _visibilidad_segura(db, cartera.estrategia_id, ident.uid) \
        if cartera.estrategia_id else "directo"
    posiciones_pre, tickers_serie = _precargar_estrategia_usuario(
        db, [cartera.estrategia_id]
        if per != "dia" and cartera.estrategia_id else [],
        visibilidad_por_id={cartera.estrategia_id: vis_serie} if cartera.estrategia_id else None)
    precargadas_dia = None
    if per == "dia" and cartera.estrategia_id and vis_serie == "directo":
        try:
            precargadas_dia = _posiciones_vigentes(
                db, cartera.estrategia_id, _ultima_sesion(_ahora_ny())[0])
        except (DBAPIError, TimeoutError):
            raise
        except Exception:
            precargadas_dia = None
    _liberar_conexion(db)
    agrupadas = _hesion_cartera(db, compras)
    desde, posiciones = _serie_desde_movimientos(agrupadas)
    if desde is None:
        return SerieOut(c=[], s=[], e=[], d=[], t=[],
                        inicio=_objetivo_cambios(_ahora_ny()).isoformat())
    cache_estrategia_pre = _completar_estrategia(
        db, tickers_serie,
        visibilidad_por_id={cartera.estrategia_id: vis_serie} if cartera.estrategia_id else None)
    if per == "dia":
        return SerieOut(**_serie_dia_cartera(db, agrupadas, cartera.estrategia_id,
                                            precargadas_dia, visibilidad=vis_serie))
    serie = _series_para(db, desde, posiciones, cartera.estrategia_id, per,
                         cache_estrategia=cache_estrategia_pre,
                         posiciones_estrategia_pre=posiciones_pre, visibilidad=vis_serie)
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
    _liberar_conexion(db)
    nombre_est = str(filas_est[0].estrategia_nombre) if filas_est else None
    sumas = sum((_decimal_de(f.peso) for f in filas_est), Decimal(0))
    peso_est: dict[str, Decimal] = {}
    for f in filas_est:
        peso_est[str(f.ticker).upper()] = (
            _decimal_de(f.peso) / sumas * Decimal(100) if sumas > 0
            else Decimal(100) / max(len(filas_est), 1))
    vivo, _hora = _filas_vivas(
        db, sorted({str(f.ticker).upper() for f in compras} | set(peso_est)))
    agrupadas = _hesion_cartera(db, compras, vivo)
    abiertas = {p["ticker"]: p for p in agrupadas if not p.get("cerrada")}
    todos = sorted({*abiertas, *peso_est})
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
    acciones = _numero_positivo(body.acciones)
    precio = _numero_positivo(body.precio)
    # Sin fecha se apunta el ultimo dia de bolsa, no un fin de semana imposible de guardar.
    fecha = _ultimo_dia_laborable(_hoy_ny()) if body.fecha is None else _fecha_valida(body.fecha)
    tickers_pre, desde_pre = _tickers_cartera(db, str(id))
    _liberar_conexion(db)
    ticker = _ticker_valido_sistema(body.ticker)
    splits_pre = _splits_escritura(
        {*tickers_pre, ticker}, min([d for d in (desde_pre, fecha) if d is not None]))
    # El conteo y la insercion van bajo el mismo candado que la importacion: sin el,
    # dos peticiones a la vez se cuelan por encima del tope.
    with _escritura(ident) as db:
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
        _actualizar_pendiente(db, str(id), splits_pre)
        return IdOut(id=fila.id)


@router.patch("/carteras/{id}/compras/{compra_id}", response_model=OkOut)
def editar_compra(id: uuid.UUID, compra_id: uuid.UUID, body: CompraPatch,
                  ident: Identidad = Depends(require_usuario),
                  db: Session = Depends(db_usuario)) -> OkOut:
    _cartera_propia(db, id)
    actual = _fila_movimiento(db, str(id), str(compra_id))
    # /compras solo toca compras: una venta o dividendo aqui es inexistente, no un 500.
    if actual is None or _tipo_movimiento(actual) != "compra":
        raise _no_existe()
    cambios = body.model_dump(exclude_unset=True)
    sets: dict[str, Any] = {}
    if "acciones" in cambios:
        sets["acciones"] = _numero_positivo(cambios["acciones"])
    if "precio" in cambios:
        sets["precio"] = _numero_positivo(cambios["precio"])
    if "fecha" in cambios:
        sets["fecha"] = _fecha_valida(cambios["fecha"])
    ticker_viejo = str(actual.ticker).upper()
    fecha_nueva = sets.get("fecha", actual.fecha)
    tickers_pre, desde_pre = _tickers_cartera(db, str(id))
    previos_pre = [m for m in _movs_ticker_cartera(db, str(id), ticker_viejo)
                   if m["id"] != str(compra_id)]
    _liberar_conexion(db)
    if "ticker" in cambios:
        sets["ticker"] = _ticker_valido_sistema(cambios["ticker"])
    ticker_nuevo = str(sets.get("ticker", actual.ticker)).upper()
    desde_splits = min([fecha_nueva, desde_pre]
                       + [m["fecha"] for m in previos_pre if m.get("fecha") is not None])
    splits_pre = _splits_escritura({*tickers_pre, ticker_viejo, ticker_nuevo}, desde_splits)
    # Mismo candado que al crear: editar no se cuela entre el conteo y la insercion.
    with _escritura(ident) as db:
        _candado_usuario(db, f"cartera:{ident.uid}")
        _cartera_propia(db, id)
        actual = _fila_movimiento(db, str(id), str(compra_id))
        if actual is None or _tipo_movimiento(actual) != "compra":
            raise _no_existe()
        # Con el candado puesto: lo que otro PATCH simultaneo haya dejado es lo que vale.
        ticker_viejo = str(actual.ticker).upper()
        ticker_nuevo = str(sets.get("ticker", actual.ticker)).upper()
        propuesta = {"id": str(compra_id), "tipo": "compra",
                     "fecha": sets.get("fecha", actual.fecha),
                     "acciones": sets.get("acciones", _decimal_de(actual.acciones))}
        previos = [m for m in _movs_ticker_cartera(db, str(id), ticker_viejo)
                   if m["id"] != str(compra_id)]
        # Se valida una sola vez el estado resultante, con la fila ya editada dentro:
        # sin ella, editar solo el precio de una compra con venta detras fallaria.
        if ticker_nuevo != ticker_viejo:
            _comprobar_sin_negativos(db, str(id), ticker_viejo, previos, splits_pre)
            destino = _movs_ticker_cartera(db, str(id), ticker_nuevo) + [propuesta]
            _comprobar_sin_negativos(db, str(id), ticker_nuevo, destino, splits_pre)
        else:
            _comprobar_sin_negativos(db, str(id), ticker_viejo, previos + [propuesta],
                                     splits_pre)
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
        _actualizar_pendiente(db, str(id), splits_pre)
        return OkOut(ok=True)


@router.delete("/carteras/{id}/compras/{compra_id}", response_model=OkOut)
def borrar_compra(id: uuid.UUID, compra_id: uuid.UUID,
                  ident: Identidad = Depends(require_usuario),
                  db: Session = Depends(db_usuario)) -> OkOut:
    _cartera_propia(db, id)
    actual = _fila_movimiento(db, str(id), str(compra_id))
    if actual is None or _tipo_movimiento(actual) != "compra":
        raise _no_existe()
    tickers_pre, desde_pre = _tickers_cartera(db, str(id))
    movs_pre = [m for m in _movs_ticker_cartera(db, str(id), str(actual.ticker))
                if m["id"] != str(compra_id)]
    _liberar_conexion(db)
    desde_splits = min([desde_pre] + [m["fecha"] for m in movs_pre
                                      if m.get("fecha") is not None])
    splits_pre = _splits_escritura({*tickers_pre, str(actual.ticker).upper()}, desde_splits)
    # Mismo candado que al crear y editar: el borrado tampoco se cuela.
    with _escritura(ident) as db:
        _candado_usuario(db, f"cartera:{ident.uid}")
        _cartera_propia(db, id)
        actual = _fila_movimiento(db, str(id), str(compra_id))
        if actual is None or _tipo_movimiento(actual) != "compra":
            raise _no_existe()
        movs = [m for m in _movs_ticker_cartera(db, str(id), str(actual.ticker))
                if m["id"] != str(compra_id)]
        _comprobar_sin_negativos(db, str(id), str(actual.ticker), movs, splits_pre)
        fila = db.execute(text("""
            delete from liga.compras
            where id = cast(:compra_id as uuid) and cartera_id = cast(:id as uuid)
            returning id
        """), {"id": str(id), "compra_id": str(compra_id)}).one_or_none()
        if fila is None:
            raise _no_existe()
        _actualizar_pendiente(db, str(id), splits_pre)
        return OkOut(ok=True)


@router.post("/carteras/{id}/movimientos", response_model=IdOut, status_code=201)
def crear_movimiento(id: uuid.UUID, body: MovimientoIn,
                     ident: Identidad = Depends(require_usuario),
                     db: Session = Depends(db_usuario)) -> IdOut:
    _cartera_propia(db, id)
    fecha = _ultimo_dia_laborable(_hoy_ny()) if body.fecha is None else _fecha_valida(body.fecha)
    acciones = precio = importe = None
    if body.tipo == "dividendo":
        importe = _numero_positivo(body.importe)
    else:
        acciones = _numero_positivo(body.acciones)
        precio = _numero_positivo(body.precio)
    tickers_pre, desde_pre = _tickers_cartera(db, str(id))
    _liberar_conexion(db)
    ticker = _ticker_valido_sistema(body.ticker)
    desde_splits = min([d for d in (desde_pre, fecha) if d is not None])
    splits_pre = _splits_escritura({*tickers_pre, ticker}, desde_splits)
    with _escritura(ident) as db:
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
            movs.append({"id": None, "tipo": "venta", "fecha": fecha,
                         "acciones": acciones})
            _comprobar_sin_negativos(db, str(id), ticker, movs, splits_pre)
        try:
            fila = db.execute(text("""
                insert into liga.compras
                  (cartera_id, ticker, tipo, acciones, precio, importe, fecha, origen,
                   hash_fila)
                values (cast(:c as uuid), :ticker, :tipo, :acciones, :precio, :importe,
                        :fecha, 'manual', null)
                returning id::text as id
            """), {"c": str(id), "ticker": ticker, "tipo": body.tipo, "acciones": acciones,
                   "precio": precio, "importe": importe, "fecha": fecha}).one()
        except IntegrityError:
            db.rollback()
            raise _no_existe() from None
        _actualizar_pendiente(db, str(id), splits_pre)
        return IdOut(id=fila.id)


@router.patch("/carteras/{id}/movimientos/{mov_id}", response_model=OkOut)
def editar_movimiento(id: uuid.UUID, mov_id: uuid.UUID, body: MovimientoPatch,
                      ident: Identidad = Depends(require_usuario),
                      db: Session = Depends(db_usuario)) -> OkOut:
    _cartera_propia(db, id)
    actual = _fila_movimiento(db, str(id), str(mov_id))
    if actual is None:
        raise _no_existe()
    tipo = _tipo_movimiento(actual)
    cambios = body.model_dump(exclude_unset=True)
    sets: dict[str, Any] = {}
    fecha_nueva = actual.fecha
    if tipo == "dividendo":
        if "importe" in cambios:
            sets["importe"] = _numero_positivo(cambios["importe"])
    else:
        if "acciones" in cambios:
            sets["acciones"] = _numero_positivo(cambios["acciones"])
        if "precio" in cambios:
            sets["precio"] = _numero_positivo(cambios["precio"])
    if "fecha" in cambios:
        fecha_nueva = _fecha_valida(cambios["fecha"])
        sets["fecha"] = fecha_nueva
    tickers_pre, desde_pre = _tickers_cartera(db, str(id))
    _liberar_conexion(db)
    desde_splits = min([d for d in (desde_pre, fecha_nueva) if d is not None])
    splits_pre = _splits_escritura({*tickers_pre, str(actual.ticker).upper()}, desde_splits)
    with _escritura(ident) as db:
        _candado_usuario(db, f"cartera:{ident.uid}")
        _cartera_propia(db, id)
        fila_tx = _fila_movimiento(db, str(id), str(mov_id))
        if fila_tx is None:
            raise _no_existe()
        # Con el candado puesto: la validacion usa la fila tal como quedo tras el otro PATCH.
        tipo_tx = _tipo_movimiento(fila_tx)
        ticker_tx = str(fila_tx.ticker).upper()
        fecha_tx = sets.get("fecha", fila_tx.fecha)
        acciones_tx = sets.get("acciones", _decimal_de(fila_tx.acciones)
                               if fila_tx.acciones is not None else Decimal(0))
        if tipo_tx != "dividendo":
            # Vale para ventas y para compras editadas: ninguna fecha puede quedar negativa.
            movs = _movs_ticker_cartera(db, str(id), ticker_tx)
            movs = [{**m, "fecha": fecha_tx, "acciones": acciones_tx}
                    if m["id"] == str(mov_id) else m for m in movs]
            _comprobar_sin_negativos(db, str(id), ticker_tx, movs, splits_pre)
        if sets:
            sql_sets = ", ".join(f"{campo} = :{campo}" for campo in sets)
            params = {"id": str(id), "mov_id": str(mov_id), **sets}
            db.execute(text(f"""
                update liga.compras set {sql_sets}
                where id = cast(:mov_id as uuid) and cartera_id = cast(:id as uuid)
            """), params)
        _actualizar_pendiente(db, str(id), splits_pre)
        return OkOut(ok=True)


@router.delete("/carteras/{id}/movimientos/{mov_id}", response_model=OkOut)
def borrar_movimiento(id: uuid.UUID, mov_id: uuid.UUID,
                      ident: Identidad = Depends(require_usuario),
                      db: Session = Depends(db_usuario)) -> OkOut:
    _cartera_propia(db, id)
    actual = _fila_movimiento(db, str(id), str(mov_id))
    if actual is None:
        raise _no_existe()
    tickers_pre, desde_pre = _tickers_cartera(db, str(id))
    movs_pre = [m for m in _movs_ticker_cartera(db, str(id), str(actual.ticker))
                if m["id"] != str(mov_id)]
    _liberar_conexion(db)
    desde_splits = min([desde_pre] + [m["fecha"] for m in movs_pre
                                      if m.get("fecha") is not None])
    splits_pre = _splits_escritura({*tickers_pre, str(actual.ticker).upper()}, desde_splits)
    with _escritura(ident) as db:
        _candado_usuario(db, f"cartera:{ident.uid}")
        _cartera_propia(db, id)
        actual = _fila_movimiento(db, str(id), str(mov_id))
        if actual is None:
            raise _no_existe()
        if _tipo_movimiento(actual) != "dividendo":
            # Borrar una compra no puede dejar una venta sin acciones en su fecha.
            movs = [m for m in _movs_ticker_cartera(db, str(id), str(actual.ticker))
                    if m["id"] != str(mov_id)]
            _comprobar_sin_negativos(db, str(id), str(actual.ticker), movs, splits_pre)
        fila = db.execute(text("""
            delete from liga.compras
            where id = cast(:mov_id as uuid) and cartera_id = cast(:id as uuid)
            returning id
        """), {"id": str(id), "mov_id": str(mov_id)}).one_or_none()
        if fila is None:
            raise _no_existe()
        _actualizar_pendiente(db, str(id), splits_pre)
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
    _lista_propia(db, id)
    _liberar_conexion(db)
    ticker = _ticker_valido_sistema(body.ticker)
    with _escritura(ident) as db:
        _lista_propia(db, id)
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
                    ident: Identidad = Depends(require_usuario),
                    db: Session = Depends(db_usuario)) -> list[dict]:
    del ident
    _liberar_conexion(db)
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
        hashes_pre = None
        if resultado.get("filas_ok"):
            hashes_pre = {f.hash_fila for f in db.execute(text("""
                select p.hash_fila from liga.compras p
                join liga.carteras_propias c on c.id = p.cartera_id
                where c.usuario_id = (select auth.uid()) and p.origen = 'importada'
                  and p.hash_fila is not null
            """)).all()}
        _liberar_conexion(db)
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
        hashes = hashes_pre or set()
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
    previos_pre: list = []
    if body.cartera_id is not None:
        destino_id = _cartera_propia(db, body.cartera_id).id
        nombre = ""
        previos_pre = db.execute(text(f"""
            select ticker, tipo, acciones, fecha from liga.compras
            where cartera_id = cast(:c as uuid) order by {_ORDEN_MOVS}
        """), {"c": destino_id}).all()
    else:
        nombre = _nombre_valido(body.nombre)
    existentes_pre = [
        {"ticker": str(p.ticker).upper(), "tipo": _tipo_movimiento(p), "fecha": p.fecha,
         "acciones": _decimal_de(p.acciones)}
        for p in previos_pre if p.acciones is not None]
    _liberar_conexion(db)
    validos = _tickers_validos_sistema([(f.ticker or "") for f in body.filas])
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
    todas_pre = [m["fecha"] for m in existentes_pre] + \
        [v["fecha"] for v in validas if v["acciones"] is not None]
    splits_pre = _splits_escritura(
        {v["ticker"] for v in validas} | {m["ticker"] for m in existentes_pre},
        min(todas_pre) if todas_pre else date.today())
    with _escritura(ident) as db:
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
        splits_imp = splits_pre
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
        _actualizar_pendiente(db, cartera_id_final, splits_pre)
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
