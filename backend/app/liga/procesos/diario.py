"""Cierres diarios de la liga (plan §8): los precios de lo que está en cartera y del S&P (más el
catálogo de la calculadora de activos), y la tabla provisional del mes, que se calcula al pedirla
y no se guarda (sería una copia).

El horario vive en código (`app.scheduler`, 17:15 de Nueva York los días de bolsa) y se enciende
con el ajuste `procesos.diario.activo` de `liga.ajustes` (apagado si no existe).
"""

from __future__ import annotations

import logging
import threading
import time
from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
from datetime import time as hora_del_dia
from decimal import Decimal

from sqlalchemy import bindparam, select, text
from sqlalchemy.orm import Session

from app import precios
from app.liga import activos_catalogo
from app.liga.models import Jornada
from app.liga.motor import calendario
from app.liga.motor.formato import redondear
from app.liga.motor.rentabilidad import rentabilidad_cartera, rentabilidad_sp
from app.liga.procesos import datos, omega
from app.liga.procesos.comun import (
    ErrorProceso,
    Fabrica,
    auditar,
    auditar_fallo,
    candado,
    fabrica_sistema,
    hoy_bolsa,
    jornada,
    para_json,
    sesion,
)

logger = logging.getLogger(__name__)

SPY = precios.REFERENCIA
AJUSTE_ACTIVO = "procesos.diario.activo"


# --- Rentabilidades del mes (compartido con el cierre) -------------------------------------------


def ultimo_dia(db: Session, j: Jornada, hasta: date | None = None) -> date | None:
    """El último día con cierre del S&P dentro de la jornada (hasta `hasta`, si se da)."""
    tope = min(hasta, j.dia_fin) if hasta else j.dia_fin
    return db.execute(text(
        "select max(dia) from precio_cierre where ticker = :t and dia between :a and :b"),
        {"t": SPY, "a": j.dia_base, "b": tope}).scalar()


def con_dividendos(cierres: dict[str, list[precios.Cierre]],
                   forzar: dict[tuple[str, date], float]) -> dict[str, list[precios.Cierre]]:
    """Las mismas series con los dividendos de la tabla en los importes dados, para rehacer
    una cifra con otros dividendos (corrección del último día)."""
    return {t: [replace(c, dividendo=forzar[(t, c.dia)]) if (t, c.dia) in forzar else c
                for c in serie]
            for t, serie in cierres.items()}


def calcular(db: Session, j: Jornada, dia: date,
             cotizaciones: dict[str, list[precios.Cierre]] | None = None,
             forzar_dividendos: dict[tuple[str, date], float] | None = None) -> dict:
    """Rentabilidad de cada inscripción y del S&P desde el cierre del día base hasta `dia`, con
    el motor (`rentabilidad`) y su diferencia frente al S&P. `forzar_dividendos` rehace la
    cuenta con esos importes (corrección del último día)."""
    filas = db.execute(text("""
        select i.id, i.estrategia_id, i.estado, e.nombre, e.tipo, e.casa_clave
        from liga.inscripciones i join liga.estrategias e on e.id = i.estrategia_id
        where i.jornada_id = :j order by i.id
    """), {"j": j.id}).all()
    pos = datos.posiciones(db, [f.id for f in filas])
    tickers = {t for ps in pos.values() for t, _ in ps} | {SPY}
    # Los huecos de Omega no están en liga.posiciones, pero también necesitan precio en la ficha.
    ops_omega = omega.operaciones(db, j)
    tickers.update(o.ticker for o in ops_omega)
    cierres = precios.series(db, sorted(tickers), j.dia_base, dia)
    if cotizaciones:
        cierres = superponer(cierres, cotizaciones, j.dia_base, dia)
    if forzar_dividendos:
        cierres = con_dividendos(cierres, forzar_dividendos)
    # Los dividendos que esta misma cuenta ha sumado: mismas series, sin releer la BD.
    en_cartera = {t for ps in pos.values() for t, _ in ps} | {SPY}
    tenia_omega = {(o.ticker, c.dia) for o in ops_omega for c in cierres.get(o.ticker, [])
                   if c.dividendo > 0 and o.entrada_dia < c.dia <= (o.salida_dia or dia)}
    dividendos = [{"ticker": t, "dia": c.dia, "dividendo": Decimal(str(c.dividendo))}
                  for t, serie in sorted(cierres.items()) for c in serie
                  if c.dividendo > 0 and j.dia_base < c.dia <= dia
                  and (t in en_cartera or (t, c.dia) in tenia_omega)]
    try:
        sp = rentabilidad_sp(cierres.get(SPY, []), j.dia_base, dia)
    except ValueError as e:
        raise ErrorProceso(f"Sin cierre del S&P del día base ({j.dia_base}).") from e
    sesiones = calendario.dias_de_bolsa(j.dia_base, dia)
    salida = []
    for f in filas:
        fila = {"inscripcion_id": f.id, "estrategia_id": f.estrategia_id, "nombre": f.nombre,
                "tipo": f.tipo, "casa_clave": f.casa_clave, "estado": f.estado}
        try:
            if f.casa_clave == "omega":
                r, sin_cierre = omega.rentabilidad(
                    db, j, dia, cotizaciones=cotizaciones,
                    forzar_dividendos=forzar_dividendos)
            else:
                r = rentabilidad_cartera(pos[f.id], cierres, j.dia_base, dia) if pos[f.id] \
                    else Decimal("0.0000")
                sin_cierre = sorted(t for t, _ in pos[f.id]
                                    if not any(c.dia == dia for c in cierres.get(t, [])))
        except ValueError as e:
            salida.append({**fila, "rentabilidad": None, "error": str(e)})
            continue
        dif = redondear(r - sp, 1)
        if dif == 0:
            dif = abs(dif)  # nunca «−0,0»
        salida.append({**fila, "rentabilidad": r, "dif": dif,
                       "sin_cierre": sin_cierre,
                       "serie": _serie(db, j, f, pos[f.id], cierres, sesiones, cotizaciones,
                                       forzar_dividendos)})
    salida.sort(key=lambda x: (x["rentabilidad"] is None, -(x["rentabilidad"] or 0)))
    return {"dia": dia, "sp_rentabilidad": sp, "filas": salida, "dividendos": dividendos,
            "por_ticker": cotizaciones_posiciones(cierres, j.dia_base, dia)}


def _serie(db: Session, j: Jornada, f, posiciones: list, cierres: dict[str, list[precios.Cierre]],
           sesiones: list[date], cotizaciones: dict | None,
           forzar_dividendos: dict[tuple[str, date], float] | None = None) -> list[Decimal]:
    """Rentabilidad de la inscripción en cada sesión desde el día base: la serie de la tabla viva.
    Se saca de los mismos precios que el cálculo del día, sin releerlos."""
    salida = []
    for dia_sesion in sesiones:
        try:
            if f.casa_clave == "omega":
                salida.append(omega.rentabilidad(
                    db, j, dia_sesion, cotizaciones=cotizaciones,
                    forzar_dividendos=forzar_dividendos)[0])
            else:
                salida.append(rentabilidad_cartera(posiciones, cierres, j.dia_base, dia_sesion)
                              if posiciones else Decimal("0.0000"))
        except ValueError:
            continue
    return salida


def cotizaciones_posiciones(cierres: dict[str, list[precios.Cierre]],
                            desde: date, hasta: date) -> dict:
    """Precio bruto y retorno total; no presenta un precio anterior como cotización actual."""
    salida = {}
    for ticker, serie in cierres.items():
        cierre = next((c for c in serie if c.dia == hasta), None)
        retorno = None
        if cierre:
            try:
                retorno = rentabilidad_sp(serie, desde, hasta)
            except ValueError:
                pass
        salida[ticker] = {"precio": cierre.cierre if cierre else None,
                          "rentabilidad": retorno, "dia": hasta if cierre else None}
    return salida


def tabla_provisional(jornada_id: int, fabrica: Fabrica = fabrica_sistema,
                      hasta: date | None = None) -> dict:
    """La tabla del mes en curso, calculada con los cierres guardados."""
    with sesion(fabrica) as db:
        j = jornada(db, jornada_id)
        if j.estado == "programada":
            raise ErrorProceso("La jornada aún no está formada.")
        dia = ultimo_dia(db, j, hasta)
        if dia is None:
            raise ErrorProceso(f"Sin cierre del S&P del día base ({j.dia_base}).")
        return para_json({"jornada_id": j.id, "estado": j.estado, **calcular(db, j, dia)})


# --- La tabla viva de la jornada en juego (pública) ---------------------------------------------

_VIVO_TTL = 120.0   # segundos: la tabla pública no recalcula en cada visita
_vivo_cache: dict[int, tuple[float, dict | None]] = {}
_cache_tickers: dict[str, tuple[float, list[precios.Cierre]]] = {}
_vivo_candado = threading.Lock()
_vivo_listo = threading.Condition(_vivo_candado)
_ESPERA_VUELO = 15.0   # segundos: tope para esperar la descarga que ya hizo otra visita
_vivo_en_vuelo: set[int] = set()
_tickers_en_vuelo: set[str] = set()
_vivo_generacion = 0
_serie_cerrada_cache: dict[int, tuple[float, dict[int, list[Decimal]]]] = {}


def cotizaciones_recientes(tickers: list[str]) -> dict[str, list[precios.Cierre]]:
    """Cotizaciones de los últimos días por ticker, en caché compartida durante `_VIVO_TTL`.
    Los tickers que faltan se piden todos juntos en una sola descarga; nunca lanza."""
    unicos = sorted({t for t in tickers if t})
    if not unicos:
        return {}
    hoy = datetime.now(UTC).astimezone(calendario.TZ_NUEVA_YORK).date()
    # La red va sin candado: con el cerrojo puesto, una descarga lenta paraba a todos.
    # Lo ya en vuelo no se descarga otra vez: sin dato fresco se espera a esa descarga.
    with _vivo_candado:
        ahora = time.monotonic()
        faltan = [t for t in unicos
                  if (t not in _cache_tickers or ahora - _cache_tickers[t][0] >= _VIVO_TTL)
                  and t not in _tickers_en_vuelo]
        _tickers_en_vuelo.update(faltan)
    if faltan:
        nuevas: dict[str, list[precios.Cierre]] = {}
        try:
            nuevas = precios.descargar(faltan, hoy - timedelta(days=7))
        except Exception:
            logger.exception("No se pudieron descargar cotizaciones recientes")
        with _vivo_candado:
            marca = time.monotonic()
            for t in faltan:
                _cache_tickers[t] = (marca, nuevas.get(t, []))
                _tickers_en_vuelo.discard(t)
            _vivo_listo.notify_all()
    with _vivo_candado:
        _vivo_listo.wait_for(lambda: not any(
            t in _tickers_en_vuelo and (
                t not in _cache_tickers or ahora - _cache_tickers[t][0] >= 2 * _VIVO_TTL)
            for t in unicos), timeout=_ESPERA_VUELO)
        return {t: _cache_tickers[t][1] for t in unicos if t in _cache_tickers}


def esperar_cotizaciones(tickers: list[str], segundos: float) -> bool:
    """Espera acotada a la descarga ya en vuelo de esos tickers; True si terminó a tiempo."""
    unicos = [t for t in tickers if t]
    with _vivo_listo:
        return bool(_vivo_listo.wait_for(
            lambda: not any(t in _tickers_en_vuelo for t in unicos), timeout=segundos))


def cotizaciones_en_cache(tickers: list[str]) -> dict[str, list[precios.Cierre]]:
    """Lo ya guardado y aún reciente (menos de dos TTL), sin descargar nada."""
    unicos = sorted({t for t in tickers if t})
    with _vivo_candado:
        ahora = time.monotonic()
        return {t: _cache_tickers[t][1] for t in unicos
                if t in _cache_tickers and ahora - _cache_tickers[t][0] < 2 * _VIVO_TTL}


def lanzar_cotizaciones(tickers: list[str]) -> None:
    """Refresca en segundo plano lo que falta o caducó, una descarga por ticker en vuelo.
    Quien llama no espera: sirve lo guardado y la siguiente visita ya trae el precio nuevo."""
    unicos = sorted({t for t in tickers if t})
    with _vivo_candado:
        ahora = time.monotonic()
        faltan = [t for t in unicos
                  if (t not in _cache_tickers or ahora - _cache_tickers[t][0] >= _VIVO_TTL)
                  and t not in _tickers_en_vuelo]
    if faltan:
        threading.Thread(target=cotizaciones_recientes, args=(faltan,), daemon=True,
                         name="liga-cotizaciones-seguimiento").start()


def vivo_desde_cotizaciones(cotizaciones: dict[str, list[precios.Cierre]]) -> dict[str, dict]:
    """Precio y cambio del día desde unas cotizaciones ya leídas, sin tocar la red."""
    salida: dict[str, dict] = {}
    hoy = datetime.now(UTC).astimezone(calendario.TZ_NUEVA_YORK).date()
    for ticker, serie in cotizaciones.items():
        try:
            ordenada = sorted(serie, key=lambda c: c.dia)
            validos = [c for c in ordenada if c.dia <= hoy]
            if not validos:
                continue
            ultimo = validos[-1]
            hoy_pct = Decimal(0)
            if len(validos) >= 2:
                anterior = validos[-2]
                hoy_pct = rentabilidad_sp(ordenada, anterior.dia, ultimo.dia)
            salida[ticker] = {"precio": ultimo.cierre, "hoy_pct": hoy_pct, "dia": ultimo.dia,
                              "dividendo": ultimo.dividendo, "split": ultimo.split}
        except Exception:
            logger.exception("No se pudo calcular el precio de %s", ticker)
    return salida


def vivo_tickers(tickers: list[str]) -> dict[str, dict]:
    """Precio y cambio del día por ticker con las cotizaciones recientes compartidas.
    Omite los tickers sin barra hasta hoy y nunca lanza."""
    try:
        cotizaciones = cotizaciones_recientes(tickers)
    except Exception:
        logger.exception("No se pudieron leer las cotizaciones recientes")
        return {}
    return vivo_desde_cotizaciones(cotizaciones)


# --- Barras intradia de la sesion (seguimiento, periodo dia) -------------------------------------

_INTRA_TTL_ABIERTO = 60.0
_INTRA_MAX = 256
_cache_intradia: dict[str, tuple[float, date, dict[str, float]]] = {}
_intra_en_vuelo: set[str] = set()
_intra_candado = threading.Lock()
_intra_listo = threading.Condition(_intra_candado)


def intradia(tickers: list[str], sesion: date, ahora: datetime | None = None,
             reloj=time.monotonic) -> dict[str, dict[str, float]]:  # noqa: ANN001
    """Barras de 5 minutos de la sesion por ticker, en cache compartida; nunca lanza.
    Con el mercado abierto la cache dura 60 s; cerrado, hasta la sesion siguiente."""
    unicos = sorted({t for t in tickers if t})
    if not unicos:
        return {}
    abierto = _horario_de_mercado(ahora or datetime.now(UTC))
    # La red va sin candado y a lo sumo una descarga por ticker esta en vuelo.
    with _intra_candado:
        marca = reloj()
        faltan = [t for t in unicos
                  if not (_cache_intradia.get(t) and _cache_intradia[t][1] == sesion
                          and marca < _cache_intradia[t][0])
                  and t not in _intra_en_vuelo]
        _intra_en_vuelo.update(faltan)
    if faltan:
        nuevas: dict[str, dict[str, float]] = {}
        try:
            nuevas = precios.descargar_intradia(faltan, sesion)
        except Exception:
            logger.exception("No se pudieron descargar las barras intradia")
        with _intra_candado:
            for t in faltan:
                # Vacia no se guarda para siempre: con el mercado cerrado se reintenta pronto.
                caduca = (reloj() + _INTRA_TTL_ABIERTO if abierto or not nuevas.get(t)
                          else float("inf"))
                _cache_intradia[t] = (caduca, sesion, dict(nuevas.get(t, {})))
                _intra_en_vuelo.discard(t)
            _intra_listo.notify_all()
            while len(_cache_intradia) > _INTRA_MAX:
                _cache_intradia.pop(next(iter(_cache_intradia)))
    with _intra_candado:
        _intra_listo.wait_for(lambda: not any(
            t in _intra_en_vuelo and (
                t not in _cache_intradia or _cache_intradia[t][1] != sesion)
            for t in unicos), timeout=_ESPERA_VUELO)
        return {t: dict(_cache_intradia[t][2]) for t in unicos
                if t in _cache_intradia and _cache_intradia[t][1] == sesion
                and _cache_intradia[t][2]}


def superponer(cierres: dict[str, list[precios.Cierre]],
               cotizaciones: dict[str, list[precios.Cierre]], desde: date,
               hasta: date) -> dict[str, list[precios.Cierre]]:
    """Solo en memoria: precios brutos, dividendos y splits sin modificar cierres oficiales."""
    resultado = {}
    for ticker in cierres.keys() | cotizaciones.keys():
        dias = {c.dia: c for c in cierres.get(ticker, []) if desde <= c.dia <= hasta}
        for c in cotizaciones.get(ticker, []):
            if desde <= c.dia <= hasta:
                anterior = dias.get(c.dia)
                dias[c.dia] = precios.Cierre(c.dia, c.cierre,
                    c.dividendo or (anterior.dividendo if anterior else 0),
                    anterior.split if anterior and c.split == 1 else c.split)
        resultado[ticker] = sorted(dias.values(), key=lambda c: c.dia)
    return resultado


def _lanzar_cotizaciones(jornada_id: int, fabrica: Fabrica) -> None:
    if jornada_id in _vivo_en_vuelo:
        return
    _vivo_en_vuelo.add(jornada_id)
    threading.Thread(target=_actualizar_cotizaciones, args=(jornada_id, fabrica, _vivo_generacion),
                     name=f"liga-cotizaciones-{jornada_id}", daemon=True).start()


def _actualizar_cotizaciones(jornada_id: int, fabrica: Fabrica, generacion: int) -> None:
    try:
        ahora = datetime.now(UTC)
        hoy = ahora.astimezone(calendario.TZ_NUEVA_YORK).date()
        with sesion(fabrica) as db:
            j = jornada(db, jornada_id)
            if j.estado != "formada":
                return
            tickers = set(db.execute(text("""
                select p.ticker from liga.posiciones p
                join liga.inscripciones i on i.id = p.inscripcion_id where i.jornada_id = :j
            """), {"j": jornada_id}).scalars()) | {SPY}
            tickers.update(o.ticker for o in omega.operaciones(db, j)
                           if o.entrada_dia <= hoy and (o.salida_dia is None or o.salida_dia > hoy))
            dia_fin = j.dia_fin
        # Yahoo entrega la barra diaria en curso; descargar conserva dividendos y splits.
        cotizaciones = cotizaciones_recientes(sorted(tickers))
        dias_sp = [c.dia for c in cotizaciones.get(SPY, []) if c.dia <= min(hoy, dia_fin)]
        if not dias_sp:
            return
        with sesion(fabrica) as db:
            j = jornada(db, jornada_id)
            # Yahoo retira a ratos la última barra: nunca se retrocede del cierre ya guardado.
            guardado = ultimo_dia(db, j, hoy)
            dia = max([*dias_sp, guardado] if guardado else dias_sp)
            if j.estado != "formada" or dia < j.dia_base:
                return
            r = calcular(db, j, dia, cotizaciones=cotizaciones)
        pendientes = sum(not any(c.dia == dia for c in cotizaciones.get(t, []))
                         and not r["por_ticker"].get(t, {}).get("dia") for t in tickers)
        valor = {"dia": dia, "sp": r["sp_rentabilidad"], "actualizado": datetime.now(UTC),
                 "en_vivo": dia == hoy, "precios_pendientes": pendientes,
                 "por_inscripcion": {f["inscripcion_id"]: f for f in r["filas"]},
                 "por_ticker": r["por_ticker"]}
        with _vivo_candado:
            if jornada_id in _vivo_cache and generacion == _vivo_generacion:
                _vivo_cache[jornada_id] = (_vivo_cache[jornada_id][0], valor)
    except Exception:
        logger.exception("No se pudieron actualizar las cotizaciones de la jornada %s", jornada_id)
    finally:
        with _vivo_candado:
            _vivo_en_vuelo.discard(jornada_id)


CLAVE_PRECIOS_EN_LOTE = "liga.precios_en_lote"


def cierre_sesion(dia: date) -> hora_del_dia:
    """Cierre real de la sesion en Nueva York: 13:00 en dias cortos y 16:00 el resto."""
    try:
        cierre = calendario.calendario().schedule.loc[str(dia), "close"]
        return cierre.astimezone(calendario.TZ_NUEVA_YORK).time()
    except Exception:
        return hora_del_dia(16, 0)


def _horario_de_mercado(ahora: datetime) -> bool:
    """Dia de bolsa y entre la apertura y el cierre real de Nueva York (hora del mercado)."""
    local = ahora.astimezone(calendario.TZ_NUEVA_YORK)
    return (calendario.es_dia_de_bolsa(local.date())
            and hora_del_dia(9, 30) <= local.time() < cierre_sesion(local.date()))


def _tickers_seguimiento(db: Session) -> list[str]:
    """Tickers de compras y listas de Seguimiento, únicos y ordenados."""
    return sorted(str(t) for t in db.execute(text(
        "select distinct ticker from liga.compras "
        "union select distinct ticker from liga.listas_items"
    )).scalars())


def job_precios_en_lote(fabrica: Fabrica = fabrica_sistema, ahora: datetime | None = None) -> int:
    """Cada 2 minutos en horario de mercado: mantiene fresca la caché de cada jornada formada, sin
    esperar a una visita. Las visitas siguen leyendo esa caché. Apagado por defecto (interruptor en
    liga.ajustes). Devuelve cuántas jornadas refrescó; nunca lanza."""
    from app.liga import gestion

    try:
        ahora = (ahora or datetime.now(UTC)).astimezone(UTC)
        if not gestion._ajuste_booleano(CLAVE_PRECIOS_EN_LOTE, False):
            return 0
        if not _horario_de_mercado(ahora):
            return 0
        with sesion(fabrica) as db:
            ids = list(db.execute(
                text("select id from liga.jornadas where estado = 'formada'"),
            ).scalars())
        for jornada_id in ids:
            vivo(jornada_id, fabrica)
        try:
            with sesion(fabrica) as db:
                tickers_seguimiento = _tickers_seguimiento(db)
            cotizaciones_recientes(tickers_seguimiento)
        except Exception:
            logger.exception("No se pudieron refrescar los precios de Seguimiento en lote")
        return len(ids)
    except Exception:
        logger.exception("No se pudieron refrescar los precios en lote")
        return 0


def vivo(jornada_id: int, fabrica: Fabrica = fabrica_sistema,
         reloj=time.monotonic) -> dict | None:  # noqa: ANN001 — reloj inyectable en pruebas
    """Rentabilidad de cada inscripción de una jornada formada con el último cierre
    guardado, para la clasificación pública del mes. `None` si la jornada no está en juego o no
    se pudo calcular (la web enseña entonces «sin resultados» en vez de fallar). Solo devuelve
    números por inscripción: las carteras no salen de aquí. Se guarda unos minutos en memoria."""
    with _vivo_candado:
        hit = _vivo_cache.get(jornada_id)
        if hit is not None and reloj() - hit[0] < _VIVO_TTL:
            return hit[1]
        if hit is not None and jornada_id in _vivo_en_vuelo:
            return hit[1]
        if hit is not None and hit[1] is not None:
            _vivo_cache[jornada_id] = (reloj(), hit[1])
            _lanzar_cotizaciones(jornada_id, fabrica)
            return hit[1]
        try:
            with sesion(fabrica) as db:
                j = jornada(db, jornada_id)
                dia = ultimo_dia(db, j) if j.estado == "formada" else None
                valor = None
                if dia is not None:
                    r = calcular(db, j, dia)
                    valor = {"dia": dia, "sp": r["sp_rentabilidad"],
                             "por_inscripcion": {f["inscripcion_id"]: f for f in r["filas"]},
                             "por_ticker": r["por_ticker"]}
        except Exception:
            logger.exception("No se pudo calcular la tabla viva de la jornada %s", jornada_id)
            valor = None
        _vivo_cache[jornada_id] = (reloj(), valor)
        if valor is not None:
            _lanzar_cotizaciones(jornada_id, fabrica)
        return valor


def serie_cerrada(jornada_id: int, fabrica: Fabrica = fabrica_sistema,
                  reloj=time.monotonic) -> dict[int, list[Decimal]]:
    """Serie diaria de una jornada cerrada desde los cierres guardados, sin descargar nada."""
    with _vivo_candado:
        hit = _serie_cerrada_cache.get(jornada_id)
        if hit is not None and reloj() - hit[0] < _VIVO_TTL:
            return {k: list(v) for k, v in hit[1].items()}
    with sesion(fabrica) as db:
        j = jornada(db, jornada_id)
        if j.estado != "cerrada":
            return {}
        r = calcular(db, j, j.dia_fin)
    salida = {f["inscripcion_id"]: list(f.get("serie") or []) for f in r["filas"]
              if f.get("rentabilidad") is not None and f.get("serie")}
    with _vivo_candado:
        _serie_cerrada_cache[jornada_id] = (reloj(), {k: list(v) for k, v in salida.items()})
    return salida


def olvidar_vivo() -> None:
    """Vacía la caché (al cerrar la jornada o en pruebas)."""
    global _vivo_generacion
    with _vivo_candado:
        _vivo_generacion += 1
        _vivo_cache.clear()
        _serie_cerrada_cache.clear()
        _cache_tickers.clear()
        _tickers_en_vuelo.clear()
    with _intra_candado:
        _cache_intradia.clear()
        _intra_en_vuelo.clear()


# --- El proceso ----------------------------------------------------------------------------------


def _formadas(db: Session) -> list[Jornada]:
    return list(db.scalars(select(Jornada).where(Jornada.estado == "formada")
                           .order_by(Jornada.dia_base, Jornada.id)))


def _inicios(db: Session) -> dict[str, date]:
    """Cada ticker en cartera de una jornada formada, desde su día base; el S&P; y lo que Omega
    puede comprar o ya tiene abierto."""
    inicio = dict(db.execute(text("""
        select p.ticker, min(j.dia_base) from liga.posiciones p
        join liga.inscripciones i on i.id = p.inscripcion_id
        join liga.jornadas j on j.id = i.jornada_id
        where j.estado = 'formada' group by p.ticker
    """)).all())
    base = db.execute(text("select min(dia_base) from liga.jornadas where estado = 'formada'")
                      ).scalar()
    if base is not None:
        inicio[SPY] = min(inicio.get(SPY, base), base)
    for t, desde in omega.inicios(db, _formadas(db)).items():
        inicio[t] = min(inicio.get(t, desde), desde)
    return inicio


def _inicios_cerrada(db: Session) -> dict[str, date]:
    """Lo de la última ronda cerrada, en lote aparte hasta que cierre la siguiente."""
    ultima = db.scalars(select(Jornada).where(Jornada.estado == "cerrada")
                        .order_by(Jornada.dia_fin.desc(), Jornada.id.desc())).first()
    if ultima is None:
        return {}
    inicio = {SPY: ultima.dia_base}
    for t in db.execute(text("""
        select distinct p.ticker from liga.posiciones p
        join liga.inscripciones i on i.id = p.inscripcion_id where i.jornada_id = :j
    """), {"j": ultima.id}).scalars():
        inicio[t] = ultima.dia_base
    for o in omega.operaciones(db, ultima):
        inicio[o.ticker] = min(inicio.get(o.ticker, o.entrada_dia), o.entrada_dia,
                               ultima.dia_base)
    return inicio


def activo(db: Session) -> bool:
    valor = db.execute(text("select valor from liga.ajustes where clave = :c"),
                       {"c": AJUSTE_ACTIVO}).scalar()
    return valor is True


def _estado_catalogo(db: Session) -> dict:
    """Último cierre de SPY y cuántos tickers del catálogo de activos lo tienen: avisa en el panel
    de una recarga atrasada sin tener que mirar la BD."""
    ultimo = db.execute(text("select max(dia) from precio_cierre where ticker = :t"),
                        {"t": SPY}).scalar()
    if ultimo is None:
        return {"ultimo_cierre_catalogo": None, "tickers_catalogo_al_dia": 0}
    pedidos = activos_catalogo.tickers(db)
    al_dia = db.execute(text(
        "select count(distinct ticker) from precio_cierre where dia = :d and ticker in :t"
    ).bindparams(bindparam("t", expanding=True)), {"d": ultimo, "t": pedidos}).scalar()
    return {"ultimo_cierre_catalogo": ultimo, "tickers_catalogo_al_dia": int(al_dia or 0)}


def estado(fabrica: Fabrica = fabrica_sistema) -> dict:
    with sesion(fabrica) as db:
        jornadas = db.execute(text(
            "select id, dia_base, dia_fin from liga.jornadas where estado = 'formada' order by id"
        )).all()
        ultimos = {j.id: db.execute(text(
            "select max(dia) from precio_cierre where ticker = :t and dia between :a and :b"),
            {"t": SPY, "a": j.dia_base, "b": j.dia_fin}).scalar() for j in jornadas}
        return para_json({"activo": activo(db), "jornadas_formadas": [
            {"jornada_id": j.id, "ultimo_cierre": ultimos[j.id]} for j in jornadas],
            **_estado_catalogo(db)})


def vista_previa(fabrica: Fabrica = fabrica_sistema) -> dict:
    with sesion(fabrica) as db:
        inicio = _inicios(db)
        return para_json({"activo": activo(db), "tickers": sorted(inicio),
                          "n_tickers": len(inicio)})


_TANDA_CATALOGO = 25         # tickers por descarga: `precios.descargar` corta a los 10 s
_DIAS_DE_ALTA_EN_CATALOGO = 7  # lo que se trae de un ticker del catálogo que aún no tiene cierres


def _recargar_catalogo(fabrica: Fabrica, ya_cargados: set[str],
                       hoy: date | None = None) -> dict:
    """Pone al día los cierres del catálogo de la calculadora de activos, cada ticker desde su
    último día guardado. Los que aún no tienen nada traen solo la última semana: su historia llega
    con la carga manual (`app.liga.activos_carga`). Va en su propia sesión y no lanza: un fallo
    aquí no puede tocar el trabajo de la liga ni frenar su cierre."""
    from app.liga import gestion

    try:
        if not gestion._ajuste_booleano(activos_catalogo.AJUSTE, True):
            return {"activo": False, "tickers": 0, "filas": 0}
        alta = (hoy or hoy_bolsa()) - timedelta(days=_DIAS_DE_ALTA_EN_CATALOGO)
        with sesion(fabrica) as db:
            pendientes = [t for t in activos_catalogo.tickers(db) if t not in ya_cargados]
            filas = sum(precios.al_dia(db, dict.fromkeys(pendientes[i:i + _TANDA_CATALOGO], alta))
                        for i in range(0, len(pendientes), _TANDA_CATALOGO))
        return {"activo": True, "tickers": len(pendientes), "filas": filas}
    except Exception:
        logger.exception("No se pudo recargar el catálogo de la calculadora de activos")
        return {"activo": True, "tickers": 0, "filas": 0, "error": True}


def ejecutar(fabrica: Fabrica = fabrica_sistema, actor: str | None = None) -> dict:
    try:
        with candado("diario", fabrica), sesion(fabrica) as db:
            omega.capturar_alertas(db)
            inicio = _inicios(db)
            filas = precios.al_dia(db, inicio) if inicio else 0
            huecos = [omega.sincronizar(db, j, ultimo, actor) for j in _formadas(db)
                      if (ultimo := ultimo_dia(db, j)) is not None]
            db.commit()
        # El catalogo va en su sesion y con la de la liga ya suelta: nunca dos a la vez.
        catalogo = _recargar_catalogo(fabrica, set(inicio))
        with sesion(fabrica) as db:
            auditar(db, "proceso.diario", None,
                    {"tickers": len(inicio), "filas": filas, "catalogo": catalogo}, actor)
            db.commit()
        resultado = {"tickers": len(inicio), "filas": filas, "omega": huecos,
                     "catalogo": catalogo}
        # Lote aparte para la última cerrada: si un ticker suyo murió, el lote normal ya quedó.
        inicio_cerrada: dict[str, date] = {}
        try:
            with sesion(fabrica) as db:
                inicio_cerrada = _inicios_cerrada(db)
                filas_cerrada = precios.al_dia(db, inicio_cerrada) if inicio_cerrada else 0
            resultado["ultima_cerrada"] = {"tickers": len(inicio_cerrada), "filas": filas_cerrada}
        except Exception:
            logger.exception("No se pudieron descargar los tickers de la última ronda cerrada")
            if inicio_cerrada:
                resultado["ultima_cerrada"] = {"error": True}
        # Tras la descarga, el dividendo tardío de la última ronda cerrada.
        from app.liga.procesos import dividendo

        correccion = dividendo.tras_descarga(fabrica, actor)
        if correccion and (correccion.get("corregida")
                           or correccion.get("motivo") in {"no_reproduce",
                                                            "dividendos_cambiados",
                                                            "premio_ya_calculado",
                                                            "error_calculo"}):
            resultado["dividendo"] = correccion
        return resultado
    except Exception as e:
        auditar_fallo(fabrica, "diario", None, e, actor)
        raise


def interruptor(encender: bool, fabrica: Fabrica = fabrica_sistema,
                actor: str | None = None) -> dict:
    from app.liga.procesos.comun import como_uuid

    with sesion(fabrica) as db:
        db.execute(text("""
            insert into liga.ajustes (clave, valor, actualizado_por)
            values (:c, cast(:v as jsonb), :a)
            on conflict (clave) do update
              set valor = excluded.valor, actualizado = now(),
                  actualizado_por = excluded.actualizado_por
        """), {"c": AJUSTE_ACTIVO, "v": "true" if encender else "false", "a": como_uuid(actor)})
        auditar(db, "proceso.diario.interruptor", None, {"activo": encender}, actor)
        db.commit()
        return {"activo": encender}


def job(fabrica: Fabrica = fabrica_sistema, ahora: datetime | None = None) -> dict | None:
    """El del scheduler: solo en día de bolsa y con el interruptor encendido. Un fallo se
    registra y avisa por push; nunca tira el scheduler."""
    if not calendario.es_dia_de_bolsa(hoy_bolsa(ahora)):
        return None
    try:
        with sesion(fabrica) as db:
            if not activo(db):
                return None
        return ejecutar(fabrica)
    except Exception as e:
        logger.exception("Fallo en los cierres diarios de la liga")
        try:
            from app import push

            with sesion(fabrica) as db:
                push.send_to_all(db, title="Vennett: fallaron los cierres diarios",
                                 body=str(e)[:140], url="/admin", tag="agentic-liga")
        except Exception:
            logger.exception("Tampoco se pudo avisar por push")
        return None
