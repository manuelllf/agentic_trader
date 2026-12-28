"""Hoja de empresa de Seguimiento (`/liga/yo/seguimiento/empresas/{ticker}`): cierre e historia
de la empresa, su rango de 52 semanas y medias, las notas de Vennett del escaneo en juego y los
fundamentales de la última foto completa con la mediana de su sector.

Solo lee el sistema (`fabrica_sistema`): la respuesta no lleva datos de la cuenta de quien pide.
La historia que falta se descarga en segundo plano (5 años, un hilo por ticker y semáforo como
el de los splits de `rutas_seguimiento`); la petición nunca espera a Yahoo."""

from __future__ import annotations

import json
import math
import statistics
import threading
import time
from datetime import date, datetime, timedelta
from datetime import time as hora
from decimal import Decimal
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.orm import Session

from app import precios
from app.liga import estrategias
from app.liga import rutas_seguimiento as rs
from app.liga.auth import Identidad, require_usuario
from app.liga.db import db_usuario
from app.liga.motor.calendario import dias_de_bolsa
from app.liga.motor.catalogo import EmpresaFoto
from app.liga.motor.seleccion import notas_en_cien
from app.liga.nombres_empresas import corto
from app.liga.procesos import datos as procesos_datos
from app.liga.procesos.comun import TZ_BOLSA, fabrica_sistema

router = APIRouter(prefix="/yo/seguimiento", tags=["liga-seguimiento"])

CLAVES_METRICAS = (
    "per", "per_previsto", "valor_contable", "margen_neto", "roe", "crecimiento_ventas",
    "deuda_capital", "liquidez", "dividendo", "reparto", "beta",
    "capitalizacion", "margen_bruto", "margen_operativo", "crecimiento_beneficios",
    "caja_libre", "peg", "ev_ebitda", "beneficio_accion",
)
_MIN_EMPRESAS_SECTOR = 20
_MIN_CAP_SECTOR_USD = 2_000_000_000.0
_MAX_PCT = 100_000.0
_MAX_RATIO = 100_000.0
_MAX_PRECIO = 1e9
_MAX_DINERO = 1e16
_MAX_NUEVAS_DESCARGAS_DIA = 300
_HISTORIA_DESCARGA_FONDO = True
_candado_historia = threading.Lock()
_historia_en_vuelo: set[str] = set()
_historia_5a_pedidas: set[str] = set()
_historia_intento_en: dict[str, date] = {}
_descargas_nuevas_dia: tuple[date | None, int] = (None, 0)
_semaforo_historia = threading.BoundedSemaphore(2)
_Thread = threading.Thread
_historia_fallo_hasta: dict[str, datetime] = {}
_candado_foto = threading.Lock()
_cache_foto: tuple[int, date | None, dict[str, EmpresaFoto],
                   dict[str, dict[str, float | None]]] | None = None
_foto_en_curso: int | None = None
_foto_reintentar_tras: datetime | None = None
_cache_mensual: dict[str, tuple[float, list[tuple[date, Decimal]]]] = {}
_candado_mensual = threading.Lock()
_vuelos_mensual: dict[str, threading.Lock] = {}
_TTL_MENSUAL = 86400.0
_MAX_MENSUAL = 64


class SerieEmpresaOut(BaseModel):
    d: list[str] = []
    t: list[str] = []
    p: list[str] = []
    previo: str | None = None
    sesion: date | None = None


class PuntoSerieOut(BaseModel):
    dia: date
    cierre: str


class RangoOut(BaseModel):
    minimo: str | None = None
    maximo: str | None = None
    posicion_pct: str | None = None


class MediasOut(BaseModel):
    media_50: str | None = None
    dif_50_pct: str | None = None
    media_200: str | None = None
    dif_200_pct: str | None = None


class NotasOut(BaseModel):
    negocio: int
    precio: int
    deuda: int
    pronto: int
    dia: date | None = None


class MetricaOut(BaseModel):
    valor: str | None = None
    sector: str | None = None


class EmpresaHojaOut(BaseModel):
    ticker: str
    nombre: str | None = None
    corto: str | None = None
    sector: str | None = None
    precio: str | None = None
    precio_dia: date | None = None
    historia: Literal["lista", "cargando", "no_disponible"]
    serie: list[PuntoSerieOut] = []
    rango: RangoOut = RangoOut()
    medias: MediasOut = MediasOut()
    notas: NotasOut | None = None
    fundamentales_dia: date | None = None
    metricas: dict[str, MetricaOut] = {}


def _fmt_valor(valor: float | None) -> str | None:
    return None if valor is None else rs._fmt(rs._decimal_de(valor))


def _finito(valor: Any, maximo: float) -> float | None:
    if isinstance(valor, bool) or not isinstance(valor, (int, float)):
        return None
    numero = float(valor)
    return numero if math.isfinite(numero) and abs(numero) < maximo else None


def _pct(valor: Any) -> float | None:
    """De tanto por uno a tanto por ciento, con el límite ya en tanto por ciento."""
    numero = _finito(valor, _MAX_PCT)
    if numero is None:
        return None
    porcentaje = numero * 100
    return porcentaje if abs(porcentaje) < _MAX_PCT else None


def _positivo(valor: Any, maximo: float = _MAX_PRECIO) -> float | None:
    numero = _finito(valor, maximo)
    return numero if numero is not None and numero > 0 else None


def _margenes_sin_dato(e: EmpresaFoto) -> bool:
    return (_finito(e.margen_bruto_pct, _MAX_PCT) == 0
            and _finito(e.margen_operativo, _MAX_PCT) == 0
            and _finito(e.margen_neto, _MAX_PCT) == 0)


def _valor_metrica(clave: str, e: EmpresaFoto, cruda: dict[str, Any] | None) -> float | None:
    """El valor de una métrica en las unidades del contrato: porcentajes como número de tanto
    por ciento. Los de la foto ya vienen convertidos por `procesos.datos` (el rendimiento por
    dividendo sale de `dividendRate/precio*100` y el reparto de `payoutRatio*100`, así que para
    KO salen 2,2 y 62 sin depender de la escala de la fuente)."""
    metricas = cruda.get("metricas") if cruda else None
    if isinstance(metricas, str):
        try:
            metricas = json.loads(metricas)
        except ValueError:
            metricas = None
    if not isinstance(metricas, dict):
        metricas = {}

    def de_cruda(nombre: str, maximo: float) -> float | None:
        return _finito(metricas.get(nombre), maximo)

    eps = de_cruda("trailingEps", _MAX_PRECIO)
    if clave == "beneficio_accion":
        return eps
    if clave == "caja_libre":
        return de_cruda("freeCashflow", _MAX_DINERO)
    if clave == "per":
        return None if eps is not None and eps <= 0 else _positivo(e.per, _MAX_RATIO)
    if clave == "per_previsto":
        if eps is not None and eps <= 0:
            return None
        return _positivo(e.per_futuro, _MAX_RATIO)
    if clave == "peg":
        return None if eps is not None and eps <= 0 else _positivo(e.peg, _MAX_RATIO)
    if clave == "valor_contable":
        return _positivo(e.pb, _MAX_RATIO)
    if clave == "ev_ebitda":
        return _positivo(e.ev_ebitda, _MAX_RATIO)
    if clave == "margen_neto":
        return None if _margenes_sin_dato(e) else _pct(e.margen_neto)
    if clave == "roe":
        return _pct(e.roe)
    if clave == "crecimiento_ventas":
        return _pct(e.crecimiento_ventas)
    if clave == "margen_operativo":
        return None if _margenes_sin_dato(e) else _pct(e.margen_operativo)
    if clave == "margen_bruto":
        return None if _margenes_sin_dato(e) else _finito(e.margen_bruto_pct, _MAX_PCT)
    if clave == "crecimiento_beneficios":
        return _finito(e.crecimiento_beneficio_pct, _MAX_PCT)
    if clave == "deuda_capital":
        numero = _finito(e.deuda_pn_pct, _MAX_PCT)
        return numero if numero is not None and numero >= 0 else None
    if clave == "liquidez":
        numero = _finito(e.liquidez_corriente, _MAX_RATIO)
        return numero if numero is not None and numero >= 0 else None
    if clave == "dividendo":
        numero = _finito(e.dividend_yield_pct, _MAX_PCT)
        return numero if numero is not None and 0 < numero <= 100 else None
    if clave == "reparto":
        return _positivo(e.payout_pct, _MAX_PCT)
    if clave == "beta":
        numero = _finito(e.beta, _MAX_RATIO)
        return numero if numero is not None and abs(numero) <= 50 else None
    if clave == "capitalizacion":
        return _positivo(e.market_cap_usd, _MAX_DINERO)
    return None


def _medianas_desde(empresas: list[EmpresaFoto]) -> tuple[dict[str, EmpresaFoto],
                                                          dict[str, dict[str, float | None]]]:
    """Empresas por ticker y mediana por sector de cada métrica, calculada solo con las de
    capitalización desde 2.000 millones. Con menos de 20 de esas el sector no tiene mediana.
    `beneficio_accion` y `caja_libre` solo viven en el json crudo de cada fila, así que su
    sector queda a null."""
    por_ticker = {e.ticker: e for e in empresas}
    por_sector: dict[str, list[EmpresaFoto]] = {}
    for e in empresas:
        capital = _finito(e.market_cap_usd, _MAX_DINERO)
        sector = e.sector.strip() if isinstance(e.sector, str) else None
        if sector and capital is not None and capital >= _MIN_CAP_SECTOR_USD:
            por_sector.setdefault(sector, []).append(e)
    medianas: dict[str, dict[str, float | None]] = {}
    for sector, grupo in por_sector.items():
        if len(grupo) < _MIN_EMPRESAS_SECTOR:
            continue
        medianas[sector] = {}
        for clave in CLAVES_METRICAS:
            valores = [v for e in grupo
                       if (v := _valor_metrica(clave, e, None)) is not None]
            medianas[sector][clave] = statistics.median(valores) if valores else None
    return por_ticker, medianas


def _empresas_de_foto(foto_id: int) -> list[EmpresaFoto]:
    sistema = fabrica_sistema()
    try:
        return procesos_datos.cargar_empresas(sistema, foto_id)
    finally:
        sistema.close()


def _dia_foto(foto_id: int) -> date | None:
    sistema = fabrica_sistema()
    try:
        fin = sistema.execute(text("select fin from foto where id = :f"),
                              {"f": foto_id}).scalar()
        if isinstance(fin, datetime):
            return fin.astimezone(TZ_BOLSA).date()
        return fin if isinstance(fin, date) else None
    finally:
        sistema.close()


def _preparar_foto(foto_id: int) -> tuple[int, date | None, dict[str, EmpresaFoto],
                                          dict[str, dict[str, float | None]]]:
    por_ticker, medianas = _medianas_desde(_empresas_de_foto(foto_id))
    return foto_id, _dia_foto(foto_id), por_ticker, medianas


def _refrescar_foto(foto_id: int) -> None:
    """Prepara la foto nueva sin bloquear peticiones. Si sale una foto mas nueva mientras
    tanto, el resultado viejo nunca pisa la cache; si falla, se reintenta a los 5 minutos."""
    global _cache_foto, _foto_en_curso, _foto_reintentar_tras
    try:
        datos = _preparar_foto(foto_id)
    except Exception:
        with _candado_foto:
            _foto_reintentar_tras = rs._ahora_ny() + timedelta(minutes=5)
            _foto_en_curso = None
        return
    with _candado_foto:
        if _cache_foto is None or foto_id >= _cache_foto[0]:
            _cache_foto = datos
        _foto_en_curso = None
        _foto_reintentar_tras = None


def _lanzar_refresco_foto(foto_id: int) -> None:
    global _foto_en_curso
    with _candado_foto:
        if _foto_en_curso is not None:
            return
        if _foto_reintentar_tras is not None and rs._ahora_ny() < _foto_reintentar_tras:
            return
        if _cache_foto is not None and _cache_foto[0] == foto_id:
            return
        _foto_en_curso = foto_id
    try:
        _Thread(target=_refrescar_foto, args=(foto_id,),
                name=f"hoja-empresa-foto-{foto_id}", daemon=True).start()
    except Exception:
        with _candado_foto:
            _foto_en_curso = None


def _foto_completa() -> tuple[int | None, date | None, dict[str, EmpresaFoto],
                              dict[str, dict[str, float | None]]]:
    """La foto cacheada entera (id, dia, empresas y medianas de la misma foto). Si la de la
    BD ya es otra, se sirve la cacheada y se lanza un unico refresco en segundo plano. Sin
    cache (arranque) se prepara una sola vez bajo el candado y las demas peticiones esperan."""
    global _cache_foto
    actual_id, _ = _foto_actual()
    with _candado_foto:
        cache = _cache_foto
    if cache is not None:
        if actual_id is not None and cache[0] != actual_id:
            _lanzar_refresco_foto(actual_id)
        return cache
    if actual_id is None:
        return None, None, {}, {}
    with _candado_foto:
        if _cache_foto is not None:
            return _cache_foto
        datos = _preparar_foto(actual_id)
        _cache_foto = datos
        return datos


def _foto_actual() -> tuple[int | None, date | None]:
    """La última foto completa y su día (el fin de la foto en Nueva York)."""
    sistema = fabrica_sistema()
    try:
        fila = sistema.execute(text(
            "select id, fin from foto where estado = 'completa' "
            "order by fin desc nulls last, id desc limit 1")).one_or_none()
        if fila is None:
            return None, None
        fin = fila.fin
        dia = fin.astimezone(TZ_BOLSA).date() if isinstance(fin, datetime) else fin
        return int(fila.id), dia
    finally:
        sistema.close()


def _fila_cruda(ticker: str, foto_id: int) -> dict[str, Any] | None:
    """La fila del snapshot de la foto: precio y extremos de 52 semanas, PER previsto y el json
    de métricas (del que salen el EPS y la caja libre, que `EmpresaFoto` no guarda)."""
    sistema = fabrica_sistema()
    try:
        fila = sistema.execute(text("""
            select s.name, s.sector, s.price, s.low_52w, s.high_52w, s.pe_trailing, s.pe_forward,
                   s.metricas
            from fundamentals_snapshot s
            where s.foto_id = :f and upper(s.ticker) = any(:ts)
            order by s.id desc limit 1
        """), {"f": foto_id, "ts": rs._variantes_ticker(ticker)}).one_or_none()
        return dict(fila._mapping) if fila is not None else None
    finally:
        sistema.close()


def _cierres(ticker: str) -> list[precios.Cierre]:
    sistema = fabrica_sistema()
    try:
        return precios.serie(sistema, ticker)
    finally:
        sistema.close()


def _ticker_valido(limpio: str) -> str | None:
    sistema = fabrica_sistema()
    try:
        return next((v for v in rs._variantes_ticker(limpio)
                     if rs._es_ticker_valido(sistema, v)), None)
    finally:
        sistema.close()


def _factor_splits_guardados(cierres: list[precios.Cierre], desde: date, hasta: date) -> Decimal:
    factor = Decimal(1)
    for c in cierres:
        if desde < c.dia <= hasta and c.split and c.split != 1.0 and math.isfinite(c.split):
            factor *= rs._decimal_de(c.split)
    return factor


def _mensuales(ticker: str) -> list[tuple[date, Decimal]]:
    # Una descarga por ticker y proceso, en memoria 24 h, sin sesion durante la red.
    with _candado_mensual:
        cacheado = _cache_mensual.get(ticker)
        if cacheado and cacheado[0] > time.monotonic():
            return list(cacheado[1])
        vuelo = _vuelos_mensual.setdefault(ticker, threading.Lock())
    with vuelo:
        with _candado_mensual:
            cacheado = _cache_mensual.get(ticker)
            if cacheado and cacheado[0] > time.monotonic():
                return list(cacheado[1])
        try:
            crudos = precios.descargar_mensual([ticker])
        except Exception:
            crudos = {}
        ajustadas = [(c.dia, rs._decimal_de(c.cierre))
                     for c in sorted(crudos.get(ticker) or [], key=lambda c: c.dia)
                     if math.isfinite(c.cierre) and c.cierre > 0]
        if ajustadas:
            with _candado_mensual:
                _cache_mensual[ticker] = (time.monotonic() + _TTL_MENSUAL, ajustadas)
                while len(_cache_mensual) > _MAX_MENSUAL:
                    _cache_mensual.pop(next(iter(_cache_mensual)))
        return ajustadas


def _mensuales_guardadas(cierres: list[precios.Cierre]) -> list[tuple[date, Decimal]]:
    por_mes: dict[tuple[int, int], tuple[date, Decimal]] = {}
    for dia, valor in _ajustados(cierres):
        por_mes[(dia.year, dia.month)] = (dia, valor)
    return sorted(por_mes.values())


def _previo_y_cierre_proveedor(valida: str, sesion: date) -> tuple[Decimal | None, Decimal | None]:
    # Sin guardado ni vivo util: previo y cierre de la sesion del proveedor, en unidades de hoy.
    try:
        crudos = precios.descargar([valida], sesion - timedelta(days=10)).get(valida) or []
    except Exception:
        return None, None
    barras = sorted([c for c in crudos if c.dia <= sesion], key=lambda c: c.dia)
    if not barras:
        return None, None
    barra_sesion = barras[-1] if barras[-1].dia == sesion else None
    cierre_sesion = rs._decimal_de(barra_sesion.cierre) if barra_sesion is not None else None
    previas = barras[:-1] if barra_sesion is not None else barras
    if not previas:
        return None, cierre_sesion
    barra_previa = previas[-1]
    factor = _factor_splits_guardados(
        barras, barra_previa.dia,
        barra_sesion.dia if barra_sesion is not None else barra_previa.dia)
    return rs._decimal_de(barra_previa.cierre) / factor, cierre_sesion


def _serie_dia_empresa(valida: str) -> SerieEmpresaOut:
    ahora = rs._ahora_ny()
    hoy = ahora.date()
    sesion, previa = rs._ultima_sesion(ahora)
    if previa is None:
        return SerieEmpresaOut(sesion=sesion)
    cierres = _cierres(valida)
    por_dia = {c.dia: c for c in cierres}
    vivo, _hora = rs._filas_vivas(None, [valida])
    dato = vivo.get(valida) or {}
    factor = _factor_splits_guardados(cierres, previa, sesion)
    if sesion == hoy and dato.get("split") is not None:
        fila_sesion = por_dia.get(sesion)
        if fila_sesion is None or not fila_sesion.split or fila_sesion.split == 1.0:
            factor *= rs._decimal_de(dato["split"])
    precio_previa = rs._cierre_en_o_antes(cierres, previa)
    previo_dec = precio_previa / factor if precio_previa is not None else None
    if previo_dec is None and sesion == hoy and dato.get("precio") is not None \
            and dato.get("hoy_pct") is not None:
        pct = rs._decimal_de(dato["hoy_pct"])
        if pct > Decimal(-100):
            previo_dec = rs._decimal_de(dato["precio"]) / (Decimal(1) + pct / Decimal(100))
    cierre_proveedor = None
    if previo_dec is None or (sesion < hoy and sesion not in por_dia):
        previo_prov, cierre_proveedor = _previo_y_cierre_proveedor(valida, sesion)
        if previo_dec is None:
            previo_dec = previo_prov
    try:
        barras_raw = rs.diario.intradia([valida], sesion, ahora)
    except Exception:
        barras_raw = {}
    barras = barras_raw.get(valida) or {}
    puntos: list[tuple[str, Decimal]] = []
    if previo_dec is not None:
        puntos.append(("09:30", previo_dec))
    for hora_txt in sorted(barras):
        if previo_dec is not None and hora_txt == "09:30":
            continue
        puntos.append((hora_txt, rs._decimal_de(barras[hora_txt])))
    cierre_hora = rs.diario.cierre_sesion(sesion)
    hora_vivo = ahora.strftime("%H:%M") \
        if sesion == hoy and hora(9, 30) <= ahora.time() < cierre_hora else None
    # El ultimo punto es siempre el mismo precio que ensena la cartera para esta sesion:
    # vivo en mercado, cierre guardado tras cerrar o el de la sesion anterior antes de abrir.
    precio_final = dato.get("precio")
    dia_dato = dato.get("dia")
    if isinstance(dia_dato, datetime):
        dia_dato = dia_dato.date()
    if precio_final is not None and (dia_dato is None or dia_dato == sesion):
        hora_final = hora_vivo or cierre_hora.strftime("%H:%M")
        precio_dec = rs._decimal_de(precio_final)
        if puntos and hora_final == puntos[-1][0]:
            puntos[-1] = (hora_final, precio_dec)
        elif not puntos or hora_final > puntos[-1][0]:
            puntos.append((hora_final, precio_dec))
        elif len(puntos) >= 2:
            puntos[-1] = (puntos[-1][0], precio_dec)
    # Sin precio final de ninguna fuente quedan dos puntos con lo ultimo conocido: el cierre
    # de sesion del proveedor si lo hay, la fila guardada, o el propio previo.
    hora_final_txt = hora_vivo or cierre_hora.strftime("%H:%M")
    if len(puntos) < 2 and cierre_proveedor is not None and previo_dec is not None:
        puntos.append((hora_final_txt, cierre_proveedor))
    if not barras and len(puntos) < 2:
        fila_sesion = por_dia.get(sesion)
        if fila_sesion is not None:
            puntos.append((cierre_hora.strftime("%H:%M"),
                           rs._decimal_de(fila_sesion.cierre)))
    if len(puntos) < 2 and previo_dec is not None:
        puntos.append((hora_final_txt, previo_dec))
    if not puntos and cierre_proveedor is not None:
        # Un solo precio conocido en la vida de la empresa: un solo punto, sin inventar otro.
        puntos.append((cierre_hora.strftime("%H:%M"), cierre_proveedor))
    return SerieEmpresaOut(
        d=[sesion.isoformat()] * len(puntos),
        t=[h for h, _v in puntos],
        p=[rs._fmt_precio(v) for _h, v in puntos],
        previo=rs._fmt_precio(previo_dec) if previo_dec is not None else None,
        sesion=sesion)


def _serie_total_empresa(valida: str) -> SerieEmpresaOut:
    cierres = _cierres(valida)
    puntos = _mensuales(valida)
    if not puntos:
        puntos = _mensuales_guardadas(cierres)
    vivo, _hora = rs._filas_vivas(None, [valida])
    dato = vivo.get(valida) or {}
    candidato: tuple[date, Decimal] | None = None
    if dato.get("precio") is not None and dato.get("dia") is not None:
        dia_dato = dato["dia"].date() if isinstance(dato["dia"], datetime) else dato["dia"]
        candidato = (dia_dato, rs._decimal_de(dato["precio"]))
    elif cierres:
        ultimo = cierres[-1]
        candidato = (ultimo.dia, rs._decimal_de(ultimo.cierre))
    if candidato is not None and puntos:
        dia_c, precio_c = candidato
        if dia_c == puntos[-1][0]:
            puntos[-1] = (puntos[-1][0], precio_c)
        elif (dia_c.year, dia_c.month) == (
                puntos[-1][0].year, puntos[-1][0].month) and dia_c > puntos[-1][0]:
            # El ultimo punto lleva la fecha real de su precio, no el dia primero del mes.
            puntos[-1] = (dia_c, precio_c)
        elif dia_c > puntos[-1][0]:
            puntos.append(candidato)
    elif candidato is not None:
        puntos.append(candidato)
    return SerieEmpresaOut(
        d=[d.isoformat() for d, _v in puntos],
        t=[],
        p=[rs._fmt_precio(v) for _d, v in puntos],
        previo=None,
        sesion=puntos[-1][0] if puntos else None)


def _ultima_sesion_cerrada() -> date:
    """El último día de bolsa ya cerrado en Nueva York (hoy solo cuenta tras el cierre)."""
    ahora = rs._ahora_ny()
    hoy = ahora.date()
    dias = dias_de_bolsa(hoy - timedelta(days=14), hoy)
    from app.liga.procesos.diario import cierre_sesion

    cerradas = [d for d in dias if d < hoy or ahora.time() >= cierre_sesion(d)]
    return cerradas[-1] if cerradas else hoy


def _menos_anos(dia: date, anos: int) -> date:
    try:
        return dia.replace(year=dia.year - anos)
    except ValueError:
        return dia.replace(year=dia.year - anos, day=28)


def _ajustados(cierres: list[precios.Cierre]) -> list[tuple[date, Decimal]]:
    """Cierres ajustados por splits (sin dividendos): cada split divide los cierres anteriores
    a su día; el del propio día ya cotiza tras el split."""
    salida: list[tuple[date, Decimal]] = []
    factor = 1.0
    for c in sorted(cierres, key=lambda x: x.dia, reverse=True):
        if math.isfinite(c.cierre) and c.cierre > 0:
            salida.append((c.dia, rs._decimal_de(c.cierre / factor)))
        if c.split and c.split != 1.0 and math.isfinite(c.split) and c.split > 0:
            factor *= c.split
    return sorted(salida)


def _serie_publica(ajustados: list[tuple[date, Decimal]]) -> list[tuple[date, Decimal]]:
    """Hasta 5 años: diario el último año y semanal (último cierre de cada semana) antes."""
    if not ajustados:
        return []
    ultima = ajustados[-1][0]
    desde = _menos_anos(ultima, 5)
    corte = _menos_anos(ultima, 1)
    por_semana: dict[tuple[int, int], tuple[date, Decimal]] = {}
    diario: list[tuple[date, Decimal]] = []
    for dia, valor in ajustados:
        if dia < desde:
            continue
        if dia < corte:
            por_semana[dia.isocalendar()[:2]] = (dia, valor)
        else:
            diario.append((dia, valor))
    return sorted([*por_semana.values(), *diario])


def _rango(ajustados: list[tuple[date, Decimal]], cruda: dict[str, Any] | None) -> RangoOut:
    if ajustados:
        ultima = ajustados[-1][0]
        desde = ultima - timedelta(weeks=52)
        ventana = [v for d, v in ajustados if d >= desde]
        minimo, maximo = min(ventana), max(ventana)
        ultimo = ajustados[-1][1]
    elif cruda is not None:
        minimo_f, maximo_f = _positivo(cruda.get("low_52w")), _positivo(cruda.get("high_52w"))
        minimo = rs._decimal_de(minimo_f) if minimo_f is not None else None
        maximo = rs._decimal_de(maximo_f) if maximo_f is not None else None
        precio_f = _positivo(cruda.get("price"))
        ultimo = rs._decimal_de(precio_f) if precio_f is not None else None
    else:
        return RangoOut()
    posicion = None
    if minimo is not None and maximo is not None and maximo > minimo and ultimo is not None:
        posicion = rs._fmt_pct((ultimo - minimo) / (maximo - minimo) * 100)
    return RangoOut(
        minimo=None if minimo is None else rs._fmt_precio(minimo),
        maximo=None if maximo is None else rs._fmt_precio(maximo),
        posicion_pct=posicion)


def _medias(ajustados: list[tuple[date, Decimal]]) -> MediasOut:
    salida = MediasOut()
    if not ajustados:
        return salida
    valores = [v for _, v in ajustados]
    ultimo = valores[-1]

    def media(n: int) -> tuple[Decimal, Decimal | None] | None:
        if len(valores) < n:
            return None
        m = sum(valores[-n:]) / n
        return m, (ultimo / m - 1) * 100 if m else (m, None)

    for n, campo_media, campo_dif in ((50, "media_50", "dif_50_pct"),
                                      (200, "media_200", "dif_200_pct")):
        par = media(n)
        if par is not None and par[1] is not None:
            setattr(salida, campo_media, rs._fmt_precio(par[0]))
            setattr(salida, campo_dif, rs._fmt_pct(par[1]))
    return salida


def _escaneo_en_juego() -> tuple[int, date | None] | None:
    """El escaneo de la jornada en juego (`formada`); si no hay ninguna, el de la última
    cerrada. Las `programada` ya apuntan al escaneo más nuevo y no se miran: eso filtraría
    unas notas que la ronda en curso no usa. El día es el de la foto de ese escaneo."""
    sistema = fabrica_sistema()
    try:
        fila = None
        for estado in ("formada", "cerrada"):
            fila = sistema.execute(text(f"""
                select scan_run_id from liga.jornadas where estado = '{estado}'
                  and scan_run_id is not null
                order by dia_base desc, id desc limit 1
            """)).one_or_none()
            if fila is not None and fila.scan_run_id is not None:
                break
        if fila is None or fila.scan_run_id is None:
            return None
        scan_id = int(fila.scan_run_id)
        escaneo = sistema.execute(text(
            "select foto_id, scan_at from scan_runs where id = :s"), {"s": scan_id}).one_or_none()
        if escaneo is None:
            return scan_id, None
        dia = None
        if escaneo.foto_id is not None:
            fin = sistema.execute(text(
                "select fin from foto where id = :f"), {"f": escaneo.foto_id}).scalar()
            if isinstance(fin, datetime):
                dia = fin.astimezone(TZ_BOLSA).date()
            elif isinstance(fin, date):
                dia = fin
        if dia is None and isinstance(escaneo.scan_at, datetime):
            dia = escaneo.scan_at.astimezone(TZ_BOLSA).date()
        return scan_id, dia
    finally:
        sistema.close()


def _cupo_agotado() -> bool:
    dia, n = _descargas_nuevas_dia
    return dia == rs._hoy_ny() and n >= _MAX_NUEVAS_DESCARGAS_DIA


def _descargar_historia(ticker: str, esperada: date, liberar_semaforo: bool = False) -> None:
    """Trae lo que falta y guarda solo dias nuevos hasta la ultima sesion cerrada: nunca la
    barra en curso ni reescribe cierre o dividendo de un dia ya guardado, para que abrir una
    ficha no cambie los numeros de la Liga. De un dia ya guardado solo se corrige el split si
    el guardado no traia uno real y la fuente si. Los 5 anos se piden una vez por proceso (y
    quedan marcados solo si la fuente dio filas); despues, desde 45 dias antes del ultimo
    cierre, para rellenar huecos recientes."""
    sistema = None
    pidio_5a = False
    con_filas = False
    fallo = False
    try:
        guardados = _cierres(ticker)
        por_dia = {c.dia: c for c in guardados}
        with _candado_historia:
            ya_pedida = ticker in _historia_5a_pedidas
        if ya_pedida and guardados:
            desde = max(por_dia) - timedelta(days=45)
        else:
            desde = _menos_anos(rs._hoy_ny(), 5)
            pidio_5a = not ya_pedida
        crudos = precios.descargar([ticker], desde)
        fuente = [c for c in (crudos.get(ticker) or [])
                  if math.isfinite(c.cierre) and c.cierre > 0]
        con_filas = bool(fuente)
        validas = [c for c in fuente if c.dia <= esperada]
        nuevos = [c for c in validas if c.dia not in por_dia]
        arreglos = [(c.dia, float(c.split)) for c in validas
                    if c.dia in por_dia
                    and (not por_dia[c.dia].split or por_dia[c.dia].split == 1.0)
                    and c.split and c.split != 1.0 and math.isfinite(c.split)]
        if nuevos or arreglos:
            sistema = fabrica_sistema()
            if nuevos:
                precios.guardar(sistema, ticker, nuevos)
            if arreglos:
                precios.corregir_splits(sistema, ticker, arreglos)
    except Exception:
        fallo = True
        if sistema is not None:
            try:
                sistema.rollback()
            except Exception:
                pass
    finally:
        # El intento queda recordado por sesion cerrada. La marca de 5 anos pedida solo se
        # pone si la fuente dio filas; si no, se reintenta a la hora o en la sesion siguiente.
        with _candado_historia:
            _historia_intento_en[ticker] = esperada
            if pidio_5a and con_filas:
                _historia_5a_pedidas.add(ticker)
                _historia_fallo_hasta.pop(ticker, None)
            elif pidio_5a or fallo:
                _historia_fallo_hasta[ticker] = rs._ahora_ny() + timedelta(hours=1)
            _historia_en_vuelo.discard(ticker)
        if liberar_semaforo:
            _semaforo_historia.release()
        if sistema is not None:
            sistema.close()


def _devolver_cupo() -> None:
    """Con el candado cogido: deshace el incremento si la descarga no llego a arrancar."""
    global _descargas_nuevas_dia
    dia, n = _descargas_nuevas_dia
    if dia == rs._hoy_ny() and n > 0:
        _descargas_nuevas_dia = (dia, n - 1)


def _lanzar_historia(ticker: str, esperada: date, cuenta_tope: bool) -> bool:
    """Lanza la descarga en segundo plano. `cuenta_tope` es True en las descargas de 5 anos:
    el chequeo del tope diario y el incremento van bajo el mismo candado."""
    if not _HISTORIA_DESCARGA_FONDO:
        return False
    global _descargas_nuevas_dia
    with _candado_historia:
        if ticker in _historia_en_vuelo:
            return True
        if _historia_intento_en.get(ticker) == esperada and (
                ticker in _historia_5a_pedidas
                or _historia_fallo_hasta.get(ticker, rs._ahora_ny()) > rs._ahora_ny()):
            return False
        if cuenta_tope and _cupo_agotado():
            return False
        if cuenta_tope:
            dia, n = _descargas_nuevas_dia
            hoy = rs._hoy_ny()
            _descargas_nuevas_dia = (hoy, n + 1) if dia == hoy else (hoy, 1)
        _historia_en_vuelo.add(ticker)
    if not _semaforo_historia.acquire(blocking=False):
        with _candado_historia:
            _historia_en_vuelo.discard(ticker)
            if cuenta_tope:
                _devolver_cupo()
        return False
    try:
        _Thread(target=_descargar_historia, args=(ticker, esperada, True),
                name=f"hoja-empresa-{ticker}", daemon=True).start()
    except Exception:
        with _candado_historia:
            _historia_en_vuelo.discard(ticker)
            if cuenta_tope:
                _devolver_cupo()
        _semaforo_historia.release()
        return False
    return True


@router.get("/empresas/{ticker}", response_model=EmpresaHojaOut)
def empresa_hoja(ticker: str,
                 ident: Identidad = Depends(require_usuario),
                 db: Session = Depends(db_usuario)) -> EmpresaHojaOut:
    """La hoja de una empresa: con historia al día hasta 5 años; si falta o está vieja, lo que
    haya con `historia: cargando` y la descarga lanzada en segundo plano."""
    del ident
    # La puerta ya corrio en la dependencia: la sesion de usuario se suelta antes del sistema.
    rs._liberar_conexion(db)
    valida = _ticker_valido(ticker.strip().upper())
    if valida is None:
        raise HTTPException(404, "Not Found")

    foto_id, fundamentales_dia, empresas, medianas = _foto_completa()
    empresa = empresas.get(valida)
    cruda = _fila_cruda(valida, foto_id) if foto_id is not None else None

    cierres = _cierres(valida)
    ajustados = _ajustados(cierres)
    ultima_dia = max((c.dia for c in cierres), default=None)
    esperada = _ultima_sesion_cerrada()
    with _candado_historia:
        pedida_5a = valida in _historia_5a_pedidas
        intento_sesion = _historia_intento_en.get(valida) == esperada
        fallo_hasta = _historia_fallo_hasta.get(valida)
    fallo_vigente = fallo_hasta is not None and rs._ahora_ny() < fallo_hasta
    # Con 5 anos ya en BD (del cargador global) el refresco no es descarga de 5 anos.
    cargada_5a = bool(cierres) and min(c.dia for c in cierres) \
        <= _menos_anos(rs._hoy_ny(), 5) + timedelta(days=10)
    completa = (ultima_dia is not None and ultima_dia >= esperada
                and (pedida_5a or cargada_5a))
    if completa:
        historia: Literal["lista", "cargando", "no_disponible"] = "lista"
    elif intento_sesion and (pedida_5a or fallo_vigente):
        historia = "lista" if cierres else "no_disponible"
    elif not pedida_5a and not cargada_5a and _cupo_agotado():
        historia = "no_disponible"
    else:
        historia = "cargando"
        _lanzar_historia(valida, esperada, cuenta_tope=not pedida_5a and not cargada_5a)

    escaneo = _escaneo_en_juego()
    notas: NotasOut | None = None
    if escaneo is not None:
        scan_id, dia_scan = escaneo
        crudas = estrategias.notas_de_empresa(scan_id, valida)
        if crudas is not None:
            notas = NotasOut(**notas_en_cien(crudas), dia=dia_scan)

    si_no_hay = empresa if empresa is not None else EmpresaFoto(ticker=valida)
    sector = si_no_hay.sector or (cruda.get("sector") if cruda else None)
    sector = sector.strip() if isinstance(sector, str) and sector.strip() else None
    nombre = si_no_hay.nombre or (cruda.get("name") if cruda else None) \
        or (rs._NOMBRE_SPY if valida == "SPY" else None)
    de_sector = medianas.get(sector) if sector else None
    metricas = {}
    for clave in CLAVES_METRICAS:
        metricas[clave] = MetricaOut(
            valor=_fmt_valor(_valor_metrica(clave, si_no_hay, cruda)),
            sector=_fmt_valor(de_sector.get(clave)) if de_sector else None)

    precio_foto = _positivo(cruda.get("price")) if cruda else None
    if cierres:
        ultimo_cierre = max(cierres, key=lambda c: c.dia)
        precio, precio_dia = rs._fmt_precio(rs._decimal_de(ultimo_cierre.cierre)), ultima_dia
    elif precio_foto is not None:
        precio, precio_dia = rs._fmt_precio(rs._decimal_de(precio_foto)), fundamentales_dia
    else:
        precio, precio_dia = None, None

    return EmpresaHojaOut(
        ticker=valida,
        nombre=nombre,
        corto=corto(valida, nombre),
        sector=sector,
        precio=precio,
        precio_dia=precio_dia,
        historia=historia,
        serie=[PuntoSerieOut(dia=d, cierre=rs._fmt_precio(v))
               for d, v in _serie_publica(ajustados)],
        rango=_rango(ajustados, cruda),
        medias=_medias(ajustados),
        notas=notas,
        fundamentales_dia=fundamentales_dia,
        metricas=metricas)


@router.get("/empresas/{ticker}/serie", response_model=SerieEmpresaOut)
def empresa_serie(ticker: str,
                  per: Literal["dia", "total"] = "dia",
                  ident: Identidad = Depends(require_usuario),
                  db: Session = Depends(db_usuario)) -> SerieEmpresaOut:
    """Serie para el grafico de la empresa: intradia de la sesion o mensual completa."""
    del ident
    rs._liberar_conexion(db)
    valida = _ticker_valido(ticker.strip().upper())
    if valida is None:
        raise HTTPException(404, "Not Found")
    if per == "total":
        return _serie_total_empresa(valida)
    return _serie_dia_empresa(valida)
