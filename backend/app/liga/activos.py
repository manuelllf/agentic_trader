"""Calculadora de activos: cuánto habría valido un importe comprado y vendido en dos fechas, con
dividendos, en euros o en dólares y frente al S&P 500.

Solo lee `public.precio_cierre` (los cierres que ya guarda la recarga diaria) y calcula con
`precios.indice`. Nunca llama a Yahoo ni importa `yfinance`: lo vigila un test. Devuelve el
resultado, nunca series de precios.
"""

from __future__ import annotations

import threading
import time
from collections import OrderedDict
from dataclasses import dataclass
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import Date, String, bindparam, text
from sqlalchemy.orm import Session

from app import precios
from app.liga import activos_catalogo as catalogo
from app.liga.activos_catalogo import DIVISA, REFERENCIA
from app.liga.motor.calendario import TZ_NUEVA_YORK
from app.liga.procesos.comun import fabrica_sistema

Moneda = Literal["EUR", "USD"]

IMPORTE_MAXIMO = 1_000_000_000.0
# Plazo y moneda del ejemplo que pinta el servidor de la web.
EJEMPLO_TICKER = "NVDA"
EJEMPLO_IMPORTE = 1000.0
EJEMPLO_ANIOS = 5

_TTL_CALCULOS_S = 600.0
_TTL_CATALOGO_S = 3600.0
_MAX_CALCULOS = 2000


class ErrorActivos(Exception):
    """Entrada que no se puede calcular. `codigo` es estable para que la web ponga el texto en cada
    idioma; `detalle` lleva lo que ese texto necesita (ticker, primer día…)."""

    def __init__(self, codigo: str, **detalle: object) -> None:
        super().__init__(codigo)
        self.codigo = codigo
        self.detalle = detalle


# --- Entrada ------------------------------------------------------------------------------------


class ConsultaActivos(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ticker: str = Field(min_length=1, max_length=16, pattern=r"^[A-Z0-9.\-=^]+$")
    compra: date
    venta: date
    importe: float = Field(gt=0, le=IMPORTE_MAXIMO, allow_inf_nan=False)
    moneda: Moneda

    @field_validator("ticker", "moneda", mode="before")
    @classmethod
    def _mayusculas(cls, valor: object) -> object:
        return valor.strip().upper() if isinstance(valor, str) else valor


# --- Salida -------------------------------------------------------------------------------------


class OperacionOut(BaseModel):
    fecha_pedida: date
    dia: date            # cierre usado: el último día de bolsa con dato en o antes de la fecha
    precio: float        # cierre en dólares, tal como se negoció


class TramoOut(BaseModel):
    ticker: str
    nombre: str
    primer_dia: date     # primer día con datos de este ticker
    ultimo_dato: date    # último cierre guardado de este ticker
    compra: OperacionOut
    venta: OperacionOut
    importe_final: float                # en la moneda del importe, con dividendos reinvertidos
    ganancia: float
    rentabilidad: float                 # fracción (0.25 = 25 %) en la moneda del importe
    rentabilidad_sin_dividendos: float
    rentabilidad_usd: float             # la del activo en dólares, antes del cambio de divisa
    dividendos_importe: float           # lo que añaden los dividendos, en la moneda del importe


class TasaOut(BaseModel):
    dia: date
    tasa: float          # dólares por euro


class CambioDivisaOut(BaseModel):
    ticker: str
    compra: TasaOut
    venta: TasaOut
    variacion: float     # venta / compra - 1: lo que se movió el euro frente al dólar


class ActivosOut(BaseModel):
    moneda: Moneda
    importe: float
    activo: TramoOut
    referencia: TramoOut
    diferencia: float    # rentabilidad del activo menos la de la referencia
    cambio: CambioDivisaOut | None = None   # solo si la moneda es EUR
    ultimo_dato: date    # el más antiguo de los últimos cierres usados


class CatalogoItemOut(BaseModel):
    ticker: str
    nombre: str
    tipo: Literal["empresa", "referencia"]
    primer_dia: date | None


class CatalogoOut(BaseModel):
    activos: list[CatalogoItemOut]
    ultimo_dato: date | None


class EjemploOut(BaseModel):
    estado: Literal["ok", "sin_datos"]
    anios: int = EJEMPLO_ANIOS
    resultado: ActivosOut | None = None


# --- Caché con caducidad ------------------------------------------------------------------------


class CacheTTL:
    """Memoria del proceso con caducidad y tamaño acotado: al llenarse suelta lo más antiguo."""

    def __init__(self, ttl_s: float, maximo: int, reloj=time.monotonic) -> None:  # noqa: ANN001
        self.ttl_s, self.maximo, self._reloj = ttl_s, maximo, reloj
        self._datos: OrderedDict[object, tuple[float, object]] = OrderedDict()
        self._lock = threading.Lock()

    def obtener(self, clave: object) -> object | None:
        with self._lock:
            hit = self._datos.get(clave)
            if hit is None:
                return None
            if self._reloj() - hit[0] >= self.ttl_s:
                del self._datos[clave]
                return None
            return hit[1]

    def guardar(self, clave: object, valor: object) -> None:
        with self._lock:
            self._datos[clave] = (self._reloj(), valor)
            self._datos.move_to_end(clave)
            while len(self._datos) > self.maximo:
                self._datos.popitem(last=False)

    def vaciar(self) -> None:
        with self._lock:
            self._datos.clear()


_calculos = CacheTTL(_TTL_CALCULOS_S, _MAX_CALCULOS)
_catalogos = CacheTTL(_TTL_CATALOGO_S, 1)
# Lo que pide la web al renderizar: sin esto cada petición recorrería `precio_cierre` entera.
_vistas = CacheTTL(300, 4)


def olvidar() -> None:
    """Vacía las cachés (pruebas)."""
    _calculos.vaciar()
    _catalogos.vaciar()
    _vistas.vaciar()


# --- Lectura de cierres -------------------------------------------------------------------------


@dataclass(frozen=True)
class _Extremos:
    primer_dia: date
    ultimo_dato: date
    dia_compra: date | None   # último cierre en o antes de la fecha de compra
    dia_venta: date | None


# SQL y no el modelo de `public`: la liga no importa modelos de las salas (`test_separacion`).
_EXTREMOS = text("""
    select ticker, min(dia) as primero, max(dia) as ultimo,
           max(dia) filter (where dia <= :compra) as dia_compra,
           max(dia) filter (where dia <= :venta) as dia_venta
    from precio_cierre where ticker in :tickers group by ticker
""").bindparams(bindparam("tickers", expanding=True)).columns(
    ticker=String, primero=Date, ultimo=Date, dia_compra=Date, dia_venta=Date)


def _extremos(db: Session, tickers: list[str], compra: date, venta: date) -> dict[str, _Extremos]:
    filas = db.execute(_EXTREMOS, {"tickers": tickers, "compra": compra, "venta": venta}).all()
    return {f.ticker: _Extremos(f.primero, f.ultimo, f.dia_compra, f.dia_venta) for f in filas}


def rangos(db: Session, tickers: list[str]) -> dict[str, tuple[date, date]]:
    """Primer y último día con cierre guardado de cada ticker que tenga alguno."""
    return {t: (e.primer_dia, e.ultimo_dato)
            for t, e in _extremos(db, tickers, date.max, date.max).items()}


def _extremos_de(extremos: dict[str, _Extremos], ticker: str) -> _Extremos:
    """Los de `ticker`, o el error que explica por qué no se puede calcular con él."""
    e = extremos.get(ticker)
    if e is None:
        raise ErrorActivos("sin_datos", ticker=ticker)
    if e.dia_compra is None:
        raise ErrorActivos("fecha_anterior_a_los_datos", ticker=ticker, campo="compra",
                           primer_dia=e.primer_dia.isoformat())
    return e


# --- Cálculo ------------------------------------------------------------------------------------


@dataclass(frozen=True)
class _Tramo:
    ticker: str
    nombre: str
    extremos: _Extremos
    precio_compra: float
    precio_venta: float
    factor: float            # valor final por unidad invertida, con dividendos
    factor_sin_dividendos: float


@dataclass(frozen=True)
class _Tasa:
    dia: date
    tasa: float


@dataclass(frozen=True)
class _Calculo:
    """Todo lo que sale de los cierres para unas fechas y una moneda, por unidad invertida: el
    importe solo escala el resultado, así que no forma parte de la clave de la caché."""

    moneda: Moneda
    compra: date
    venta: date
    activo: _Tramo
    referencia: _Tramo
    tasa_compra: _Tasa | None
    tasa_venta: _Tasa | None
    ultimo_cambio: date | None = None


def _tramo(entrada: catalogo.Entrada, e: _Extremos, cierres: list[precios.Cierre]) -> _Tramo:
    tramo = [c for c in cierres if e.dia_compra <= c.dia <= e.dia_venta]
    total = precios.indice(tramo)
    sin_dividendos = precios.indice(tramo, dividendos=0)
    return _Tramo(entrada.ticker, entrada.nombre, e, tramo[0].cierre, tramo[-1].cierre,
                  total[e.dia_venta], sin_dividendos[e.dia_venta])


def _tasa(db: Session, dia: date) -> _Tasa:
    cierres = precios.series(db, [DIVISA], dia, dia).get(DIVISA)
    if not cierres:
        raise ErrorActivos("sin_datos", ticker=DIVISA)
    return _Tasa(dia, cierres[0].cierre)


def _tasas(db: Session, del_activo: _Extremos) -> tuple[_Tasa, _Tasa, date]:
    """El cambio EUR/USD del mismo día de bolsa en que se compra y se vende el activo: con un
    festivo de EE. UU. y el cambio abierto, el del día pedido no cuadraría con el cierre usado."""
    fx = _extremos_de(_extremos(db, [DIVISA], del_activo.dia_compra, del_activo.dia_venta), DIVISA)
    return _tasa(db, fx.dia_compra), _tasa(db, fx.dia_venta), fx.ultimo_dato


def _calcular(db: Session, entrada: catalogo.Entrada, compra: date, venta: date,
              moneda: Moneda) -> _Calculo:
    nombres = {entrada.ticker: entrada, REFERENCIA: catalogo.ENTRADA_REFERENCIA}
    pedidos = [*nombres, *([DIVISA] if moneda == "EUR" else [])]
    extremos = _extremos(db, pedidos, compra, venta)
    de = {t: _extremos_de(extremos, t) for t in pedidos}
    if de[entrada.ticker].dia_compra >= de[entrada.ticker].dia_venta:
        # Dos fechas sin bolsa entre medias (un fin de semana) resuelven al mismo cierre.
        raise ErrorActivos("compra_no_anterior_a_venta")
    inicio = min(de[t].dia_compra for t in nombres)
    fin = max(de[t].dia_venta for t in nombres)
    cierres = precios.series(db, list(nombres), inicio, fin)
    tramos = {t: _tramo(nombres[t], de[t], cierres.get(t, [])) for t in nombres}
    tasas = _tasas(db, de[entrada.ticker]) if moneda == "EUR" else (None, None, None)
    return _Calculo(moneda, compra, venta, tramos[entrada.ticker], tramos[REFERENCIA], *tasas)


def _en_moneda(c: _Calculo, factor: float) -> float:
    """Pasa un factor de dólares a la moneda del importe: con euros se compra al cambio del día de
    compra y se vende al del día de venta."""
    if c.moneda == "USD":
        return factor
    return factor * c.tasa_compra.tasa / c.tasa_venta.tasa


def _tramo_out(c: _Calculo, t: _Tramo, importe: float) -> TramoOut:
    total = _en_moneda(c, t.factor)
    sin_dividendos = _en_moneda(c, t.factor_sin_dividendos)
    e = t.extremos
    return TramoOut(
        ticker=t.ticker, nombre=t.nombre, primer_dia=e.primer_dia, ultimo_dato=e.ultimo_dato,
        compra=OperacionOut(fecha_pedida=c.compra, dia=e.dia_compra,
                            precio=round(t.precio_compra, 4)),
        venta=OperacionOut(fecha_pedida=c.venta, dia=e.dia_venta,
                           precio=round(t.precio_venta, 4)),
        importe_final=round(importe * total, 2), ganancia=round(importe * (total - 1), 2),
        rentabilidad=round(total - 1, 6),
        rentabilidad_sin_dividendos=round(sin_dividendos - 1, 6),
        rentabilidad_usd=round(t.factor - 1, 6),
        dividendos_importe=round(importe * (total - sin_dividendos), 2))


def _cambio_out(c: _Calculo) -> CambioDivisaOut | None:
    if c.moneda == "USD":
        return None
    return CambioDivisaOut(
        ticker=DIVISA, compra=TasaOut(dia=c.tasa_compra.dia, tasa=round(c.tasa_compra.tasa, 4)),
        venta=TasaOut(dia=c.tasa_venta.dia, tasa=round(c.tasa_venta.tasa, 4)),
        variacion=round(c.tasa_venta.tasa / c.tasa_compra.tasa - 1, 6))


def _resultado(c: _Calculo, importe: float) -> ActivosOut:
    activo, referencia = _tramo_out(c, c.activo, importe), _tramo_out(c, c.referencia, importe)
    ultimos = [c.activo.extremos.ultimo_dato, c.referencia.extremos.ultimo_dato]
    if c.moneda == "EUR":
        ultimos.append(c.ultimo_cambio)
    return ActivosOut(
        moneda=c.moneda, importe=importe, activo=activo, referencia=referencia,
        diferencia=round(activo.rentabilidad - referencia.rentabilidad, 6),
        cambio=_cambio_out(c), ultimo_dato=min(ultimos))


# --- Catálogo y entradas ------------------------------------------------------------------------


def hoy() -> date:
    return datetime.now(TZ_NUEVA_YORK).date()


def catalogo_vigente(fabrica=fabrica_sistema) -> list[catalogo.Entrada]:  # noqa: ANN001
    """El catálogo de la última foto, en memoria una hora: cambia una vez al mes."""
    hit = _catalogos.obtener("catalogo")
    if hit is not None:
        return hit
    db = fabrica()
    try:
        lista = catalogo.catalogo(db)
    finally:
        db.close()
    _catalogos.guardar("catalogo", lista)
    return lista


def _validar(consulta: ConsultaActivos, lista: list[catalogo.Entrada]) -> catalogo.Entrada:
    entrada = next((e for e in lista if e.ticker == consulta.ticker and e.invertible), None)
    if entrada is None:
        raise ErrorActivos("ticker_fuera_del_catalogo", ticker=consulta.ticker)
    if consulta.compra >= consulta.venta:
        raise ErrorActivos("compra_no_anterior_a_venta")
    if consulta.venta > hoy():
        raise ErrorActivos("fecha_futura", campo="venta")
    return entrada


def calcular(consulta: ConsultaActivos, fabrica=fabrica_sistema) -> ActivosOut:  # noqa: ANN001
    """El resultado de la consulta, de la caché si está fresco. Lanza `ErrorActivos`."""
    entrada = _validar(consulta, catalogo_vigente(fabrica))
    clave = (consulta.ticker, consulta.compra, consulta.venta, consulta.moneda)
    calculo = _calculos.obtener(clave)
    if calculo is None:
        db = fabrica()
        try:
            calculo = _calcular(db, entrada, consulta.compra, consulta.venta, consulta.moneda)
        finally:
            db.close()
        _calculos.guardar(clave, calculo)
    return _resultado(calculo, round(consulta.importe, 2))


def lista_de_activos(fabrica=fabrica_sistema) -> CatalogoOut:  # noqa: ANN001
    """Lo que se puede elegir como activo, con el primer día con datos de cada uno."""
    elegibles = [e for e in catalogo_vigente(fabrica) if e.invertible]
    db = fabrica()
    try:
        dias = rangos(db, [e.ticker for e in elegibles])
    finally:
        db.close()
    referencia = dias.get(REFERENCIA)
    return CatalogoOut(
        activos=[CatalogoItemOut(ticker=e.ticker, nombre=e.nombre, tipo=e.tipo,
                                 primer_dia=dias[e.ticker][0] if e.ticker in dias else None)
                 for e in elegibles],
        ultimo_dato=referencia[1] if referencia else None)


def hace_anios(dia: date, anios: int) -> date:
    try:
        return dia.replace(year=dia.year - anios)
    except ValueError:      # 29 de febrero
        return dia.replace(year=dia.year - anios, day=28)


def ejemplo(moneda: Moneda = "EUR", fabrica=fabrica_sistema) -> EjemploOut:  # noqa: ANN001
    """El ejemplo fijo de la web: `EJEMPLO_IMPORTE` en `EJEMPLO_TICKER` durante `EJEMPLO_ANIOS`
    años hasta el último cierre guardado del S&P. Sin datos suficientes no se inventa nada."""
    db = fabrica()
    try:
        referencia = rangos(db, [REFERENCIA]).get(REFERENCIA)
    finally:
        db.close()
    if referencia is None:
        return EjemploOut(estado="sin_datos")
    ultimo = referencia[1]
    consulta = ConsultaActivos(ticker=EJEMPLO_TICKER, compra=hace_anios(ultimo, EJEMPLO_ANIOS),
                               venta=ultimo, importe=EJEMPLO_IMPORTE, moneda=moneda)
    try:
        return EjemploOut(estado="ok", resultado=calcular(consulta, fabrica))
    except ErrorActivos:
        return EjemploOut(estado="sin_datos")


def lista_en_cache() -> CatalogoOut:
    hit = _vistas.obtener("lista")
    if hit is None:
        hit = lista_de_activos()
        _vistas.guardar("lista", hit)
    return hit  # type: ignore[return-value]


def ejemplo_en_cache(moneda: Moneda = "EUR") -> EjemploOut:
    hit = _vistas.obtener(("ejemplo", moneda))
    if hit is None:
        hit = ejemplo(moneda)
        _vistas.guardar(("ejemplo", moneda), hit)
    return hit  # type: ignore[return-value]
