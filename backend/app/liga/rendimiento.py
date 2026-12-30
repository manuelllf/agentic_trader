"""Curva y riesgo a partir de posiciones y cierres guardados, sin precios nuevos ni modelos."""

from __future__ import annotations

import copy
import math
import threading
import time
from collections import OrderedDict
from collections.abc import Sequence
from datetime import UTC, date, datetime
from decimal import Decimal

from sqlalchemy import text
from sqlalchemy.orm import Session

from app import precios
from app.i18n import current_locale, translate
from app.liga.motor import rentabilidad
from app.liga.motor.catalogo import CATALOGO_VERSION, regla_de, validar_reglas
from app.liga.motor.mensajes import Regla, presentar
from app.liga.procesos.comun import fabrica_sistema

MIN_OBSERVACIONES = 60
SESIONES_ANUALES = 252


def metricas_diarias(retornos: Sequence[float], niveles: Sequence[float],
                     minimo: int = MIN_OBSERVACIONES) -> dict:
    """Anualiza con rf y MAR cero, desviación muestral y downside RMS; exige `minimo` retornos."""
    n = len(retornos)
    if any(not math.isfinite(r) for r in retornos) or any(
        not math.isfinite(nivel) for nivel in niveles
    ):
        return {"sharpe": None, "sortino": None, "volatilidad": None,
                "max_drawdown": None, "observaciones": 0}
    if n < minimo:
        return {"sharpe": None, "sortino": None, "volatilidad": None,
                "max_drawdown": _drawdown(niveles), "observaciones": n}
    media = sum(retornos) / n
    if not math.isfinite(media):
        return {"sharpe": None, "sortino": None, "volatilidad": None,
                "max_drawdown": _drawdown(niveles), "observaciones": n}
    var = sum((r - media) ** 2 for r in retornos) / (n - 1)
    vol_diaria = math.sqrt(var)
    downside = math.sqrt(sum(min(r, 0.0) ** 2 for r in retornos) / n)
    if not math.isfinite(vol_diaria) or not math.isfinite(downside):
        return {"sharpe": None, "sortino": None, "volatilidad": None,
                "max_drawdown": _drawdown(niveles), "observaciones": n}
    if math.isclose(vol_diaria, 0.0, rel_tol=0.0, abs_tol=1e-12):
        vol_diaria = 0.0
    if math.isclose(downside, 0.0, rel_tol=0.0, abs_tol=1e-12):
        downside = 0.0
    sharpe = (media / vol_diaria * math.sqrt(SESIONES_ANUALES)
              if vol_diaria and math.isfinite(vol_diaria) else None)
    sortino = (media / downside * math.sqrt(SESIONES_ANUALES)
               if downside and math.isfinite(downside) else None)
    volatilidad = (vol_diaria * math.sqrt(SESIONES_ANUALES)
                   if math.isfinite(vol_diaria) else None)
    if sharpe is not None and not math.isfinite(sharpe):
        sharpe = None
    if sortino is not None and not math.isfinite(sortino):
        sortino = None
    if not math.isfinite(volatilidad):
        volatilidad = None
    return {
        "sharpe": sharpe,
        "sortino": sortino,
        "volatilidad": volatilidad,
        "max_drawdown": _drawdown(niveles),
        "observaciones": n,
    }


def _drawdown(niveles: Sequence[float]) -> float | None:
    if not niveles or any(not math.isfinite(nivel) for nivel in niveles):
        return None
    pico = niveles[0]
    peor = 0.0
    for nivel in niveles:
        pico = max(pico, nivel)
        if pico > 0:
            peor = min(peor, nivel / pico - 1)
    return peor


def _compras(by_round: Sequence[tuple[date, date, bool, list[tuple[str, Decimal]]]],
             series: dict) -> dict[str, float]:
    """Precio medio de compra de cada empresa de la cartera actual, en dólares de hoy: al cambiar
    de jornada se compra o se vende lo justo para volver al peso, y solo comprar mueve la media."""
    niveles = {t: precios.indice(cierres, dividendos=0.0) for t, cierres in series.items()}
    lotes: dict[str, tuple[float, float]] = {}
    valor, caja = 1.0, 0.0
    for base, _, _, cartera in by_round:
        if lotes:
            if any(base not in niveles[t] for t in lotes):
                lotes, valor = {}, 1.0   # falta un cierre: la media empieza de nuevo
            else:
                valor = caja + sum(n * niveles[t][base] for t, (n, _) in lotes.items())
        nuevos = {}
        for ticker, peso in cartera:
            precio = niveles.get(ticker, {}).get(base)
            if not precio:
                continue
            quiere = valor * float(peso) / 100 / precio
            tiene, media = lotes.get(ticker, (0.0, 0.0))
            if quiere > tiene:
                media = (tiene * media + (quiere - tiene) * precio) / quiere
            nuevos[ticker] = (quiere, media)
        caja = valor - sum(n * niveles[t][base] for t, (n, _) in nuevos.items())
        lotes = nuevos
    ultimos = {t: series[t][-1] for t in lotes}
    return {t: media / niveles[t][ultimos[t].dia] * ultimos[t].cierre
            for t, (_, media) in lotes.items()}


def _versiones_quitadas(db: Session, estrategia_id: str, usuario_id: str) -> list:
    """Las versiones de receta del dueño, leídas con su sesión antes de soltar la conexión."""
    return db.execute(text("""
        select r.excluidas, r.creada from liga.recetas r
        join liga.estrategias e on e.id = r.estrategia_id
        where r.estrategia_id = :e and e.dueno_id = :u and r.id <= e.receta_id
        order by r.id
    """), {"e": estrategia_id, "u": usuario_id}).all()


def _quitadas_desde(versiones: list, jornadas: Sequence, by_round: Sequence,
                    serie: list[dict]) -> list[dict]:
    """Empresas que quitó quien lleva la estrategia: desde qué jornada faltan, qué hicieron desde
    entonces y, si estaban en cartera, cuántos puntos te ha dado quitarlas."""
    if not versiones or not versiones[-1].excluidas:
        return []
    fuera: dict[str, date] = {}
    for ticker in versiones[-1].excluidas:
        desde = versiones[-1].creada
        for v in reversed(versiones[:-1]):
            if ticker not in (v.excluidas or []):
                break
            desde = v.creada
        fuera[ticker] = precios.fecha_mercado(desde)
    # Quitar una empresa cuenta desde la primera cartera formada después.
    primera = {t: next((j for j in jornadas if j["dia_base"] > d), None) for t, d in fuera.items()}
    bases = [j["dia_base"] for j in primera.values() if j is not None]
    series = _cierres(sorted(fuera), min(bases)) if bases else {}
    nivel_e = {p["dia"]: 1 + p["estrategia"] / 100 for p in serie}
    out = []
    for ticker, j in primera.items():
        fila: dict = {"ticker": ticker, "jornada": j["jornada_numero"] if j else None,
                      "rentabilidad": None, "estrategia": None, "puntos": None}
        base = j["dia_base"] if j else None
        cierres = [c for c in series.get(ticker) or [] if base and c.dia >= base]
        comunes = [c.dia for c in cierres if c.dia.isoformat() in nivel_e]
        if cierres and cierres[0].dia == base and len(comunes) > 1:
            nivel, fin = precios.indice(cierres), comunes[-1]
            fila["rentabilidad"] = (nivel[fin] - 1) * 100
            e0, e1 = nivel_e.get(base.isoformat()), nivel_e[fin.isoformat()]
            if e0:
                fila["estrategia"] = (e1 / e0 - 1) * 100
                antes = [c for b, _, _, c in by_round if b < base]
                peso = dict(antes[-1]).get(ticker) if antes else None
                if peso:
                    fila["puntos"] = float(peso) / 100 * (fila["estrategia"] - fila["rentabilidad"])
        out.append(fila)
    return out


def _quitadas(db: Session, estrategia_id: str, usuario_id: str,
              jornadas: Sequence, by_round: Sequence, serie: list[dict]) -> list[dict]:
    return _quitadas_desde(_versiones_quitadas(db, estrategia_id, usuario_id),
                           jornadas, by_round, serie)


_CACHE_CIERRES_TTL = 60.0
_CACHE_CIERRES_MAX = 32
_cache_cierres: OrderedDict[tuple, tuple[float, dict]] = OrderedDict()
_cache_cierres_lock = threading.Lock()
_cache_cierres_version = 0


def _cierres(tickers: list[str], desde: date) -> dict:
    """Los cierres guardados, leídos como sistema: RLS se los cierra a quien no es admin. Qué
    posiciones puede ver cada cual ya lo decidió RLS al leer `liga.posiciones`.
    La serie por ticker es igual para todo el mundo: se comparte 60 s entre visitantes."""
    with _cache_cierres_lock:
        version_cierres = _cache_cierres_version
    clave = (tuple(sorted(tickers)), desde, version_cierres)
    with _cache_cierres_lock:
        hit = _cache_cierres.get(clave)
        if hit is not None and time.monotonic() - hit[0] < _CACHE_CIERRES_TTL:
            _cache_cierres.move_to_end(clave)
            return copy.deepcopy(hit[1])
    db = fabrica_sistema()
    try:
        salida = precios.series(db, tickers, desde=desde)
    finally:
        db.close()
    with _cache_cierres_lock:
        if version_cierres == _cache_cierres_version:
            _cache_cierres[clave] = (time.monotonic(), copy.deepcopy(salida))
            _cache_cierres.move_to_end(clave)
            while len(_cache_cierres) > _CACHE_CIERRES_MAX:
                _cache_cierres.popitem(last=False)
    return salida


def _ficha_base(db: Session, estrategia_id: str, solo_cerradas: bool = False):
    """Jornadas, rondas y tickers de la hoja: solo SQL del usuario, sin red ni sistema."""
    jornadas = db.execute(text("""
        select j.id as jornada_id, j.numero as jornada_numero, j.dia_base, j.dia_fin,
               j.estado as estado_jornada, j.foto_id, j.scan_run_id,
               t.n_jornadas as jornada_total,
               i.id as inscripcion_id, i.receta_id, i.n_pasan
        from liga.inscripciones i join liga.jornadas j on j.id = i.jornada_id
        join liga.temporadas t on t.id = j.temporada_id
        join liga.estrategias e on e.id = i.estrategia_id
        where i.estrategia_id = :e and j.estado = any(:estados)
          and (e.historial_desde is null or j.dia_base >= e.historial_desde)
        order by j.dia_base, j.id
    """), {"e": estrategia_id,
           "estados": ["cerrada"] if solo_cerradas else ["formada", "cerrada"]}).mappings().all()
    return _base_desde(db, jornadas)


def _base_desde(db: Session, jornadas: list):
    """Rondas y tickers desde unas jornadas ya leídas: una sola consulta de posiciones."""
    # Una sola consulta para todas las jornadas: antes era N+1, una por ronda de la estrategia.
    por_inscripcion: dict[int, list[tuple[str, Decimal]]] = {
        j["inscripcion_id"]: [] for j in jornadas}
    if por_inscripcion:
        for f in db.execute(text("""
            select inscripcion_id, ticker, peso from liga.posiciones
            where inscripcion_id = any(:ids) order by inscripcion_id, ticker
        """), {"ids": list(por_inscripcion)}).all():
            por_inscripcion[f.inscripcion_id].append((f.ticker, Decimal(str(f.peso))))
    by_round: list[tuple[date, date, bool, list[tuple[str, Decimal]]]] = []
    tickers: set[str] = {precios.REFERENCIA}
    for j in jornadas:
        holdings = por_inscripcion[j["inscripcion_id"]]
        tickers.update(t for t, _ in holdings)
        by_round.append((j["dia_base"], j["dia_fin"], j["estado_jornada"] == "cerrada", holdings))
    return jornadas, by_round, tickers


def tickers_ficha(db: Session, estrategia_id: str, solo_cerradas: bool = False):
    """Tickers, primer dia base y base de la hoja, para cerrarla tras soltar la conexion."""
    base = _ficha_base(db, estrategia_id, solo_cerradas)
    if not base[1]:
        return None
    return sorted(base[2]), min(r[0] for r in base[1]), base


# La ficha hereda RLS (posición visible según dueño, Pro, admin y ocultación): la caché va por
# usuario y por idioma, y solo se activa cuando quien llama identifica a quien mira.
_CACHE_FICHA_TTL = 60.0
_CACHE_FICHA_OBSOLETA = 300.0
_CACHE_FICHA_MAX = 128
_cache_ficha: OrderedDict[tuple, tuple[float, dict]] = OrderedDict()
_cache_ficha_lock = threading.Lock()
_cache_ficha_en_vuelo: set[tuple] = set()
_cache_ficha_version = 0


def olvidar_ficha() -> None:
    """Vacía la caché de fichas y descarta lo que se esté calculando ahora mismo."""
    global _cache_ficha_version, _cache_cierres_version
    with _cache_ficha_lock:
        _cache_ficha.clear()
        _cache_ficha_version += 1
    with _cache_cierres_lock:
        _cache_cierres.clear()
        _cache_cierres_version += 1


def expirar_fichas() -> None:
    """Marca vencidas las copias sin borrarlas: se sirven hasta 5 min mientras se recalculan."""
    global _cache_ficha_version, _cache_cierres_version
    with _cache_ficha_lock:
        ahora = time.monotonic()
        for clave, (ts, valor) in list(_cache_ficha.items()):
            _cache_ficha[clave] = (ts - (_CACHE_FICHA_TTL + 1) if ts > _CACHE_FICHA_TTL + 1
                                   else ahora - _CACHE_FICHA_TTL - 1, valor)
        _cache_ficha_version += 1
    with _cache_cierres_lock:
        _cache_cierres_version += 1


def clave_ficha_actual(estrategia_id: str, solo_cerradas: bool, usuario_id: str) -> tuple:
    """La clave con el idioma de AHORA: quien recalcula en un hilo la pasa explícita, porque el
    hilo no hereda el idioma de la petición y guardaría la copia bajo la clave equivocada."""
    return (estrategia_id, solo_cerradas, usuario_id, current_locale.get())


def ficha_obsoleta(clave: tuple) -> dict | None:
    """La copia vencida pero reciente (menos de 5 min) de esa clave, para servirla al recalcular."""
    with _cache_ficha_lock:
        hit = _cache_ficha.get(clave)
        if hit is None or time.monotonic() - hit[0] >= _CACHE_FICHA_OBSOLETA:
            return None
        return copy.deepcopy(hit[1])


def ficha_reservar_recalculo(clave: tuple) -> bool:
    """True si quien llama es el único que debe lanzar el recálculo en segundo plano."""
    with _cache_ficha_lock:
        if clave in _cache_ficha_en_vuelo:
            return False
        _cache_ficha_en_vuelo.add(clave)
        return True


def ficha_liberar_recalculo(clave: tuple) -> None:
    with _cache_ficha_lock:
        _cache_ficha_en_vuelo.discard(clave)


def ficha_en_cache(estrategia_id: str, solo_cerradas: bool, usuario_id: str) -> dict | None:
    """La ficha ya calculada para este usuario, o None: quien llama decide si precarga."""
    clave = (estrategia_id, solo_cerradas, usuario_id, current_locale.get())
    with _cache_ficha_lock:
        hit = _cache_ficha.get(clave)
        if hit is None or time.monotonic() - hit[0] >= _CACHE_FICHA_TTL:
            return None
        _cache_ficha.move_to_end(clave)
        return copy.deepcopy(hit[1])


def datos_ficha(db: Session, estrategia_id: str, usuario_id: str | None = None,
                solo_cerradas: bool = False, series_precargadas: dict | None = None,
                base_precargada=None, versiones_quitadas: list | None = None,
                clave_cache_forzada: tuple | None = None,
                forms_precargadas: list | None = None,
                recetas_precargadas: dict | None = None) -> dict:  # noqa: ANN001
    """Serie pública según jornadas guardadas, con jornada abierta marcada como provisional.
    `solo_cerradas`: lo que ve quien aún no puede seguir la cartera en directo.
    `clave_cache_forzada`: la clave ya construida en la petición, para hilos sin su idioma."""
    clave_cache = (clave_cache_forzada
                   or ((estrategia_id, solo_cerradas, usuario_id, current_locale.get())
                       if usuario_id is not None and series_precargadas is None else None))
    if clave_cache is not None:
        with _cache_ficha_lock:
            hit = _cache_ficha.get(clave_cache)
            if hit is not None and time.monotonic() - hit[0] < _CACHE_FICHA_TTL:
                _cache_ficha.move_to_end(clave_cache)
                return copy.deepcopy(hit[1])
    with _cache_ficha_lock:
        version_cache = _cache_ficha_version
    jornadas, by_round, tickers = (base_precargada if base_precargada is not None
                                   else _ficha_base(db, estrategia_id, solo_cerradas))
    if not jornadas:
        return _sin_datos()
    series = series_precargadas if series_precargadas is not None else _cierres(
        sorted(tickers), min(r[0] for r in by_round))
    as_of = precios.fecha_mercado(datetime.now(UTC))
    market_end = max(fin if oficial else min(fin, as_of)
                     for _, fin, oficial, _ in by_round)
    from app.liga.motor.calendario import dias_de_bolsa

    sessions = dias_de_bolsa(min(base for base, _, _, _ in by_round), market_end)
    out = _serie_guardada(by_round, series, as_of, sessions,
                          numeros=[j["jornada_numero"] for j in jornadas],
                          totales=[j["jornada_total"] for j in jornadas])
    out["compras"] = _compras(by_round, series)
    out["aportes"] = _aportes_ultima(by_round, series, as_of, jornadas[-1])
    out["evidencia"] = None
    out["quitadas"] = []
    if usuario_id is not None and out.get("serie"):
        if versiones_quitadas is not None:
            out["quitadas"] = _quitadas_desde(versiones_quitadas, jornadas, by_round, out["serie"])
        else:
            out["quitadas"] = _quitadas(db, estrategia_id, usuario_id, jornadas, by_round,
                                        out["serie"])
    if usuario_id is not None:
        from app.liga import estrategias

        # Las posiciones ya leídas para la serie: la evidencia no las vuelve a pedir.
        precargadas = {j["inscripcion_id"]: [{"ticker": t, "peso": w} for t, w in ronda[3]]
                       for j, ronda in zip(jornadas, by_round, strict=True)
                       if j.get("inscripcion_id") is not None}
        contexto = estrategias.evidencia_formacion_ficha(
            usuario_id, estrategia_id, posiciones_precargadas=precargadas,
            forms_precargadas=forms_precargadas, recetas_precargadas=recetas_precargadas)
        if contexto is not None:
            out["evidencia"] = _evidencia_formacion(contexto, series, as_of, sessions)
    if clave_cache is not None:
        with _cache_ficha_lock:
            # Si alguien olvidó la caché mientras calculábamos, este resultado ya es viejo.
            if version_cache == _cache_ficha_version:
                _cache_ficha[clave_cache] = (time.monotonic(), copy.deepcopy(out))
                _cache_ficha.move_to_end(clave_cache)
                while len(_cache_ficha) > _CACHE_FICHA_MAX:
                    _cache_ficha.popitem(last=False)
    return out


def _resultado_reglas(receta, empresa) -> tuple[list[dict], str]:  # noqa: ANN001
    """Evaluate a ticker only with the recipe and fundamentals captured for its formation."""
    if receta is None:
        return [], "sin_receta"
    reglas = receta.reglas or []
    if receta.catalogo_version != CATALOGO_VERSION:
        return _reglas_no_disponibles(reglas), "version_no_soportada"
    if validar_reglas(reglas):
        return _reglas_no_disponibles(reglas), "receta_no_evaluable"
    salida = []
    for item in reglas:
        clave = item["clave"]
        regla = regla_de(clave)
        params = item.get("params") or {}
        idioma = current_locale.get()
        detalle = presentar(regla.detalle(params), idioma)
        titulo = Regla(clave).redactar(idioma)
        if empresa is None:
            salida.append({"clave": clave, "titulo": titulo, "detalle": detalle,
                           "cumple": None, "motivo": translate("liga_rend_no_figura")})
            continue
        motivo = regla.evaluar(empresa, params)
        if motivo is None:
            cumple = True
        elif motivo.sin_dato:
            cumple = None
        else:
            cumple = False
        salida.append({"clave": clave, "titulo": titulo, "detalle": detalle,
                       "cumple": cumple, "motivo": presentar(motivo, idioma)})
    return _sin_las_que_sobran(salida), "disponible"


def _sin_las_que_sobran(reglas: list[dict]) -> list[dict]:
    """De las que suman basta con una: si cumple alguna, las demás no son un fallo y no salen."""
    suman = [r for r in reglas if regla_de(r["clave"]).suma]
    if not any(r["cumple"] for r in suman):
        return reglas
    return [r for r in reglas if r["cumple"] or r not in suman]


def _reglas_no_disponibles(reglas: list) -> list[dict]:
    salida = []
    for item in reglas:
        clave = item.get("clave") if isinstance(item, dict) else None
        valida = isinstance(clave, str)
        salida.append({
            "clave": clave if valida else "desconocida",
            "titulo": clave if valida else translate("liga_rend_regla_historica"),
            "detalle": translate("liga_rend_no_reproducible"), "cumple": None,
            "motivo": translate("liga_rend_version_no_evaluable")})
    return salida


def _rendimiento_por_posicion(tickers: Sequence[str], base: date, limite: date,
                              series: dict, market_sessions: Sequence[date]) -> dict[str, dict]:
    """Same exact base/end for each holding and SPY; no stale endpoint substitution."""
    def cierres_unicos(ticker: str) -> dict[date, object]:
        por_dia: dict[date, list] = {}
        for cierre in series.get(ticker, []):
            por_dia.setdefault(cierre.dia, []).append(cierre)
        return {dia: filas[0] for dia, filas in por_dia.items() if len(filas) == 1}

    nombres = sorted(set(tickers))
    claves = [*nombres, precios.REFERENCIA]
    cierres = {ticker: cierres_unicos(ticker) for ticker in claves}
    fechas_comunes = set(cierres[precios.REFERENCIA])
    for ticker in nombres:
        fechas_comunes &= set(cierres[ticker])
    fin = max((d for d in fechas_comunes if base < d <= limite), default=None)
    if fin is None or base not in fechas_comunes:
        return {ticker: {"estado": "sin_datos", "desde": base.isoformat(), "hasta": None,
                         "rentabilidad_pct": None, "sp500_pct": None, "diferencia_pp": None,
                         "incompleta": True}
                for ticker in nombres}

    sesiones = [d for d in market_sessions if base <= d <= fin]
    incompleta = any(d not in cierres[t] for t in claves for d in sesiones)
    niveles = {
        ticker: precios.indice(
            sorted((c for d, c in cierres[ticker].items() if base <= d <= fin),
                   key=lambda c: c.dia), dividendos=1.0)
        for ticker in claves
    }
    sp = (niveles[precios.REFERENCIA][fin] / niveles[precios.REFERENCIA][base] - 1) * 100
    salida: dict[str, dict] = {}
    for ticker in nombres:
        retorno = (niveles[ticker][fin] / niveles[ticker][base] - 1) * 100
        salida[ticker] = {"estado": "disponible", "desde": base.isoformat(),
                          "hasta": fin.isoformat(), "rentabilidad_pct": retorno,
                          "sp500_pct": sp, "diferencia_pp": retorno - sp,
                          "incompleta": incompleta}
    return salida


def _evidencia_formacion(contexto: dict, series: dict, as_of: date,
                         market_sessions: Sequence[date]) -> dict:
    actual = contexto["actual"]
    receta = contexto["receta"]
    positions = []
    # Positions and weights come from the exact pinned formation; the helper exposes no
    # caller-selected tickers or photos.
    for pos in contexto["posiciones_actuales"]:
        positions.append({"ticker": pos["ticker"], "peso": pos["peso"]})

    version_ok = bool(receta and receta.catalogo_version == CATALOGO_VERSION)
    estado_reglas = "sin_datos" if not contexto["foto_disponible"] else (
        "disponible" if version_ok else "version_no_soportada")
    regla_meta = []
    if receta is not None and version_ok and not validar_reglas(receta.reglas or []):
        for item in receta.reglas or []:
            regla = regla_de(item["clave"])
            regla_meta.append({
                "clave": item["clave"], "titulo": Regla(item["clave"]).redactar(
                    current_locale.get()),
                "detalle": presentar(regla.detalle(item.get("params") or {}),
                                     current_locale.get())})

    limite = actual["dia_fin"] if actual["estado_jornada"] == "cerrada" else min(
        actual["dia_fin"], as_of)
    retornos = _rendimiento_por_posicion(
        [p["ticker"] for p in positions], actual["dia_base"], limite, series, market_sessions)
    empresas = contexto["empresas"] if contexto["foto_disponible"] else {}
    for pos in positions:
        ticker = pos["ticker"]
        reglas, _estado = _resultado_reglas(receta, empresas.get(ticker))
        pos["origen"] = "mantenida" if actual["n_pasan"] is None else "seleccion"
        pos["reglas"] = reglas if contexto["foto_disponible"] else _reglas_no_disponibles(
            receta.reglas or [] if receta is not None else [])
        if not contexto["foto_disponible"]:
            pos["reglas"] = [dict(r, motivo=translate("liga_rend_sin_foto_exacta"))
                             for r in pos["reglas"]]
        pos["rendimiento"] = retornos[ticker]

    salida = {
        "formacion": {
            "inscripcion_id": actual["inscripcion_id"], "jornada_id": actual["jornada_id"],
            "jornada_numero": actual["numero"], "jornada_total": actual["jornada_total"],
            "desde": actual["dia_base"].isoformat(),
            "hasta": actual["dia_fin"].isoformat(),
            "metodo": "mantenida" if actual["n_pasan"] is None else "seleccion",
            "receta_id": actual["receta_id"],
            "receta_vigente": actual["receta_vigente_id"] == actual["receta_id"],
            "estado_foto": "disponible" if contexto["foto_disponible"] else "sin_datos",
            "estado_reglas": estado_reglas, "idea": receta.idea if receta else None,
            "pregunta": receta.pregunta if receta else None,
            "reglas": regla_meta, "pesos": _pesos_receta(receta),
            "n_empresas": receta.n_empresas if receta else None,
            "reparto": receta.reparto if receta else None,
            "max_por_sector": receta.max_por_sector if receta else None,
        },
        "posiciones": positions,
    }

    anterior = contexto["anterior"]
    if anterior is None:
        salida["cambios"] = None
        return salida
    current_tickers = set(contexto["tickers_actuales"])
    previous_tickers = set(contexto["tickers_anteriores"])
    entradas, salidas = sorted(current_tickers - previous_tickers), sorted(
        previous_tickers - current_tickers)
    receta_anterior = contexto["receta_anterior"]
    metodologia_cambio = bool(
        receta is not None and receta_anterior is not None
        and receta.id != receta_anterior.id)
    cambios_salida = []
    for ticker in salidas:
        reglas, estado = _resultado_reglas(receta, empresas.get(ticker))
        incumplidas = [r for r in reglas if r["cumple"] is False]
        unknown = estado != "disponible" or any(r["cumple"] is None for r in reglas)
        if metodologia_cambio:
            causa = "metodologia_cambiada"
        elif receta is not None and ticker in (receta.excluidas or []):
            causa = "excluida_manual"
        elif actual["n_pasan"] is None or unknown:
            causa = "no_disponible"
        elif incumplidas:
            causa = "regla_no_cumplida"
        else:
            causa = "sigue_elegible_sin_entrar"
        cambios_salida.append({"ticker": ticker, "causa": causa, "reglas": reglas})
    salida["cambios"] = {
        "desde_inscripcion_id": anterior["inscripcion_id"],
        "metodologia_cambio": metodologia_cambio,
        "entradas": entradas,
        "salidas": cambios_salida,
    }
    return salida


def _pesos_receta(receta) -> dict | None:  # noqa: ANN001
    if receta is None:
        return None
    return {"negocio": receta.peso_negocio, "precio": receta.peso_precio,
            "deuda": receta.peso_deuda, "pronto": receta.peso_pronto,
            "pregunta": receta.peso_pregunta}


def _serie_guardada(by_round: Sequence[tuple[date, date, bool, list[tuple[str, Decimal]]]],
                    series: dict, as_of: date, market_sessions: Sequence[date],
                    numeros: Sequence[int] | None = None,
                    totales: Sequence[int] | None = None) -> dict:
    """Curva pura a partir de posiciones y cierres precargados; no accede a la BD.
    Con `numeros` (uno por jornada), cada punto lleva su jornada; el día base, la que abre."""
    def cierres_unicos(ticker: str) -> dict[date, object]:
        """Drop ambiguous duplicate dates rather than letting input order choose a close."""
        por_dia: dict[date, list] = {}
        for cierre in series.get(ticker, []):
            por_dia.setdefault(cierre.dia, []).append(cierre)
        return {dia: filas[0] for dia, filas in por_dia.items() if len(filas) == 1}

    spy_by_day = cierres_unicos(precios.REFERENCIA)
    if not spy_by_day:
        return _sin_datos()

    # Cada jornada rebalancea al peso registrado. Se mantiene el nivel acumulado desde el
    # primer periodo; cada jornada posterior parte del valor de la anterior en su día base.
    puntos: list[dict] = []
    retornos_validos: list[float] = []
    niveles_estrategia: list[float] = []
    round_factor = 1.0
    official_until: date | None = None
    provisional_until: date | None = None
    sp_levels = precios.indice(sorted(spy_by_day.values(), key=lambda c: c.dia), dividendos=1.0)
    base_global: date | None = None
    calendar_position = {d: i for i, d in enumerate(market_sessions)}
    incomplete = False
    previous_round_end: date | None = None
    previous_round_complete = True

    for orden, (base, fin, oficial, holdings) in enumerate(by_round):
        numero = numeros[orden] if numeros is not None else None
        total = totales[orden] if totales is not None else None
        # Only chain a round at the exact close where the preceding round ended. A missing base
        # or a skipped month has no defensible portfolio level to inherit.
        if puntos and (not previous_round_complete or previous_round_end != base):
            incomplete = True
            break
        if not puntos and base_global is not None:
            incomplete = True
            break
        if base not in sp_levels or base not in spy_by_day:
            incomplete = True
            break
        if not math.isfinite(sp_levels[base]) or sp_levels[base] <= 0:
            incomplete = True
            break
        stock_levels: dict[str, dict[date, float]] = {}
        stock_closes: dict[str, dict[date, object]] = {}
        for ticker, _ in holdings:
            stock_closes[ticker] = cierres_unicos(ticker)
            stock_levels[ticker] = precios.indice(
                sorted((c for d, c in stock_closes[ticker].items() if d >= base),
                       key=lambda c: c.dia), dividendos=1.0)
        if any(base not in levels or not math.isfinite(levels[base])
               or base not in stock_closes[ticker]
               for ticker, levels in stock_levels.items()):
            incomplete = True
            break
        round_complete = (oficial and fin in calendar_position and fin in sp_levels
                          and fin in spy_by_day and all(
                              fin in stock_closes[t] for t, _ in holdings))
        first_round_point = len(puntos)
        if puntos:
            round_factor = puntos[-1]["_estrategia_nivel"]
            puntos[-1]["_jornada"] = numero
            puntos[-1]["_jornada_total"] = total
        else:
            # La base de la primera jornada fija el 0 % de ambas curvas y permite medir el
            # retorno de la primera sesión como una observación diaria real.
            puntos.append({"_dia": base, "_estrategia_nivel": round_factor,
                           "_sp_nivel": 1.0, "provisional": not round_complete,
                           "salto": False, "_jornada": numero, "_jornada_total": total})
            niveles_estrategia.append(round_factor)
            base_global = base
        assert base_global is not None
        stop = fin if oficial else min(fin, as_of)
        sessions = [d for d in market_sessions if base < d <= stop]
        points_before_round = len(puntos)
        previous_available_session = base
        for d in sessions:
            if d not in spy_by_day or d not in sp_levels or any(
                d not in stock_closes[ticker] or d not in levels
                for ticker, levels in stock_levels.items()
            ):
                incomplete = True
                continue
            rel = sum(
                float(weight / Decimal(100)) * (levels[d] - 1.0)
                for (_, weight), levels in zip(holdings, stock_levels.values(), strict=True)
            )
            strategy_level = round_factor * (1 + rel)
            benchmark_level = sp_levels[d] / sp_levels[base_global]
            if not math.isfinite(strategy_level) or not math.isfinite(benchmark_level):
                incomplete = True
                continue
            prior_index = calendar_position.get(previous_available_session)
            current_index = calendar_position.get(d)
            contiguous = (prior_index is not None and current_index == prior_index + 1)
            # Keep valid total-return levels on either side of a missing close, while making the
            # gap visible in the chart and excluding the multi-session move from daily ratios.
            puntos.append({"_dia": d, "_estrategia_nivel": strategy_level,
                           "_sp_nivel": benchmark_level, "provisional": not round_complete,
                           "salto": not contiguous, "_jornada": numero,
                           "_jornada_total": total})
            if contiguous:
                daily = strategy_level / puntos[-2]["_estrategia_nivel"] - 1
                retornos_validos.append(daily)
            niveles_estrategia.append(strategy_level)
            previous_available_session = d
        round_complete = round_complete and bool(puntos and puntos[-1]["_dia"] == fin)
        if oficial and round_complete:
            official_until = fin
        elif len(puntos) > points_before_round:
            provisional_until = puntos[-1]["_dia"]
        if oficial and not round_complete:
            for punto in puntos[first_round_point:]:
                punto["provisional"] = True
        previous_round_end = fin
        previous_round_complete = bool(round_complete or not oficial)
        if oficial and not round_complete:
            previous_round_complete = False
            incomplete = True

    if not puntos:
        return _sin_datos()
    # Rebase displayed percentages to the first day with valid portfolio and SPY data.
    first_e, first_sp = puntos[0]["_estrategia_nivel"], puntos[0]["_sp_nivel"]
    chart = [{"dia": p["_dia"].isoformat(),
              "estrategia": (p["_estrategia_nivel"] / first_e - 1) * 100,
              "sp500": (p["_sp_nivel"] / first_sp - 1) * 100,
              "provisional": p["provisional"], "salto": p["salto"],
              **({"jornada": p["_jornada"]} if numeros is not None else {}),
              **({"jornada_total": p["_jornada_total"]} if totales is not None else {})}
             for p in puntos]
    metrics = metricas_diarias(retornos_validos, niveles_estrategia)
    return {
        "estado": "disponible",
        "metodologia": translate("liga_rend_metodologia"),
        "oficial_hasta": official_until.isoformat() if official_until else None,
        "provisional_hasta": provisional_until.isoformat() if provisional_until else None,
        "incompleta": incomplete,
        "serie": chart,
        "metricas": metrics,
    }


def _aportes_ultima(by_round: Sequence[tuple[date, date, bool, list[tuple[str, Decimal]]]],
                    series: dict, as_of: date, jornada) -> dict | None:  # noqa: ANN001
    """Qué sumó o restó cada empresa en la última jornada guardada, hasta el último cierre que
    hay (el del fin si ya cerró, o el de hoy si sigue en curso). `None` si falta algún precio:
    no se inventa."""
    base, fin, oficial, holdings = by_round[-1]
    if not holdings:
        return None
    tope = fin if oficial else min(fin, as_of)
    dias = [c.dia for c in series.get(precios.REFERENCIA, []) if base <= c.dia <= tope]
    if not dias:
        return None
    dia = max(dias)
    try:
        filas = rentabilidad.aportes(holdings, series, base, dia)
    except ValueError:
        return None
    return {"numero": jornada["jornada_numero"], "total": jornada["jornada_total"],
            "oficial": oficial, "dia": dia,
            "rentabilidad": float(sum((f[3] for f in filas), Decimal(0))),
            "filas": [{"ticker": t, "peso": float(w), "rentabilidad": float(r), "aporte": float(a)}
                      for t, w, r, a in filas]}


def _sin_datos() -> dict:
    return {"estado": "sin_datos", "metodologia": translate("liga_rend_sin_cierres"),
            "oficial_hasta": None, "provisional_hasta": None, "incompleta": False,
            "serie": [], "metricas": None, "evidencia": None, "aportes": None}
