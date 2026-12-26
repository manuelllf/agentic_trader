"""Tasas de cambio a USD -- solo las divisas que de verdad aparecen en el universo capturado.

Job de las 5:00 Europa/Madrid (antes del de analítica DuckDB de las 6:00, ver `scheduler.py`):
sincroniza `FxRate` y RECALCULA `market_cap_usd` en `fundamentals_snapshot` con la tasa del día,
para que un movimiento de divisa se note sin re-capturar fundamentales (ver `models.FxRate`).
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, text

logger = logging.getLogger(__name__)

_EDAD_MAX_TASA_DIAS = 7
_REVISION_CAPTURA_HORAS = 24
_ATRASO_AVISO_HORAS = 48
_FRENO_SYNC_HORAS = 6
_EDAD_REQUERIDA_DIAS = 120
_TIPO_AVISO = "fx_tasas_atrasadas"
_ULTIMO_INTENTO: datetime | None = None
# Una peticion por divisa y captura tambien cuando Yahoo no responde nada: sin esto,
# cada empresa de esa divisa reintentaria la peticion en la misma captura. El intento
# caduca a la hora: un fallo de Yahoo no bloquea la divisa hasta el reinicio.
_intentadas: dict[str, datetime] = {}
_INTENTO_TTL_HORAS = 1
_REVISADO_EN: datetime | None = None

# Ventana de recálculo: solo las fotos recientes importan para rankear un scan -- una fila de
# hace medio año no va a entrar en ningún "top market cap" y recorrer TODA la tabla cada noche
# crecería sin límite según se acumulan capturas.
_VENTANA_RECALCULO_DIAS = 35


def _divisas_activas(db) -> list[str]:  # noqa: ANN001
    """Divisas distintas (no-USD) presentes en fotos recientes -- no un catálogo mundial.

    Unión de `currency` (cotización, para `market_cap_usd`) y `financial_currency` (estados
    financieros, para los 8 campos de `fundamentals._CAMPOS_MONEDA_FINANCIERA`) -- son divisas
    DISTINTAS para extranjeras (TSM cotiza en USD, reporta en NTD) y hasta este arreglo solo se
    sincronizaba la primera, así que nunca hubo tasa de NTD/JPY/KRW aunque se pidiera todos los
    días."""
    from app.models import FundamentalsSnapshot, FxRate

    desde = datetime.now(UTC) - timedelta(days=_VENTANA_RECALCULO_DIAS)
    activas: set[str] = set()
    for columna in (FundamentalsSnapshot.currency, FundamentalsSnapshot.financial_currency):
        filas = (db.query(columna).distinct()
                .filter(FundamentalsSnapshot.captured_at >= desde,
                       columna.isnot(None), columna != "USD")
                .all())
        activas.update(c for (c,) in filas)
    # La divisa financiera ORIGINAL vive en `metricas` (la columna guarda la marca USD
    # tras convertir): sin leerla aqui, la lista se vacio el 19-oct-2026 y el job paro.
    activas.update(_originales_en_metricas(db, desde))
    # Y todo codigo que ya esta en `fx_rate`: la lista nunca puede vaciarse a si misma.
    activas.update(c for (c,) in db.query(FxRate.currency_code).distinct().all()
                   if c and c != "USD")
    return sorted(activas)


def _originales_en_metricas(db, desde: datetime) -> set[str]:  # noqa: ANN001
    """Divisas originales (`financialCurrencyOriginal`) de las fotos recientes."""
    try:
        # Savepoint: si el operador no existe (SQLite de tests), solo se deshace esta
        # lectura -- jamas un rollback de la sesion compartida de la captura.
        with db.begin_nested():
            filas = db.execute(text(
                "select distinct metricas->>'financialCurrencyOriginal' "
                "from fundamentals_snapshot "
                "where captured_at >= :desde and metricas is not None"),
                {"desde": desde}).all()
        return {c for (c,) in filas if c and c != "USD"}
    except Exception:  # SQLite de tests: sin operador ->>; se extrae en Python.
        from app.models import FundamentalsSnapshot

        filas = (db.query(FundamentalsSnapshot.metricas)
                 .filter(FundamentalsSnapshot.captured_at >= desde,
                         FundamentalsSnapshot.metricas.isnot(None)).all())
        return {m["financialCurrencyOriginal"] for (m,) in filas
                if isinstance(m, dict) and m.get("financialCurrencyOriginal")
                and m["financialCurrencyOriginal"] != "USD"}


def sincronizar(db) -> dict:  # noqa: ANN001
    """Pide a Yahoo la tasa de hoy de cada divisa activa (una sola petición, ver
    `yahoo_scraper.tasas_de_cambio`) y recalcula `market_cap_usd` de las fotos recientes."""
    from app.models import FundamentalsSnapshot, FxRate
    from app.screener import fundamentals as fund_mod
    from app.screener import yahoo_scraper

    divisas = _divisas_activas(db)
    if not divisas:
        # Antes era silencioso: "0 divisas" sin motivo es indistinguible de un fallo real.
        motivo = "Ninguna foto reciente trae divisa registrada todavía."
        logger.info("FX: nada que sincronizar (%s)", motivo)
        return {"divisas": 0, "recalculadas": 0, "motivo": motivo}

    scraper = fund_mod._scraper_session()
    if scraper is None:
        raise RuntimeError("Scraper de Yahoo no disponible: sin sesión no hay tasas de cambio.")
    s, crumb = scraper
    tasas = yahoo_scraper.tasas_de_cambio(s, crumb, divisas)
    sin_cotizacion = set(divisas) - set(tasas)
    if sin_cotizacion:
        logger.warning("FX: sin cotización para %s (se deja su market_cap_usd como estaba).",
                       ", ".join(sorted(sin_cotizacion)))

    sync_at = datetime.now(UTC)
    db.bulk_save_objects([
        FxRate(synced_at=sync_at, currency_code=ccy, usd_per_unit=tasa)
        for ccy, tasa in tasas.items()
    ])
    db.commit()

    from datetime import timedelta
    desde = sync_at - timedelta(days=_VENTANA_RECALCULO_DIAS)
    recalculadas = 0
    for ccy, tasa in tasas.items():
        recalculadas += (
            db.query(FundamentalsSnapshot)
            .filter(FundamentalsSnapshot.captured_at >= desde,
                   FundamentalsSnapshot.currency == ccy,
                   FundamentalsSnapshot.market_cap.isnot(None))
            .update({FundamentalsSnapshot.market_cap_usd: FundamentalsSnapshot.market_cap * tasa},
                    synchronize_session=False)
        )
    db.commit()
    logger.info("FX: %d divisas sincronizadas, %d fotos recalculadas a USD.",
               len(tasas), recalculadas)
    return {"divisas": len(tasas), "recalculadas": recalculadas}


def _aware(fecha: datetime | None) -> datetime | None:
    if fecha is None:
        return None
    return fecha if fecha.tzinfo is not None else fecha.replace(tzinfo=UTC)


def _newest(db) -> datetime | None:  # noqa: ANN001
    """La tasa mas reciente de cualquier divisa (None si `fx_rate` esta vacia)."""
    from app.models import FxRate

    return _aware(db.query(func.max(FxRate.synced_at)).scalar())


def tasa_vigente(db, moneda: str) -> float | None:  # noqa: ANN001
    """USD por unidad de `moneda` si su tasa mas reciente tiene como mucho 7 dias; si no,
    None: una tasa vieja no convierte nada (el campo se omite, como sin tasa)."""
    from app.models import FxRate

    fila = (db.query(FxRate)
            .filter(FxRate.currency_code == moneda)
            .order_by(FxRate.synced_at.desc()).first())
    if fila is None:
        return None
    if datetime.now(UTC) - _aware(fila.synced_at) > timedelta(days=_EDAD_MAX_TASA_DIAS):
        return None
    return float(fila.usd_per_unit)


def pedir_tasa(db, moneda: str) -> float | None:  # noqa: ANN001
    """Tasa de una divisa vista por primera vez en esta captura: una sola peticion por
    divisa y proceso (tambien si Yahoo no la cotiza o explota) y queda escrita en
    `fx_rate`. Sin sesion de Yahoo ni se marca el intento. Llamar bajo el lock de fotos."""
    if not moneda or moneda == "USD":
        return None
    hecho = _intentadas.get(moneda)
    if hecho is not None and datetime.now(UTC) - hecho < timedelta(hours=_INTENTO_TTL_HORAS):
        return None
    from app.screener import fundamentals as fund_mod
    from app.screener import yahoo_scraper

    sesion = fund_mod._scraper_session()
    if sesion is None:
        return None
    _intentadas[moneda] = datetime.now(UTC)
    try:
        s, crumb = sesion
        tasas = yahoo_scraper.tasas_de_cambio(s, crumb, [moneda])
    except Exception:
        logger.warning("FX: Yahoo no dio la tasa de %s; la captura sigue sin ella.", moneda)
        return None
    tasa = tasas.get(moneda)
    if tasa is None:
        return None
    # Sesion propia y corta sobre el mismo motor: la compartida de la captura no se
    # toca (ni commit ni flush de lo pendiente de otro hilo) y la tasa queda escrita.
    from sqlalchemy.orm import Session as SesionOrm

    from app.models import FxRate

    propia = SesionOrm(db.get_bind())
    try:
        propia.add(FxRate(synced_at=datetime.now(UTC), currency_code=moneda,
                          usd_per_unit=float(tasa)))
        propia.commit()
    finally:
        propia.close()
    return float(tasa)


def _newest_por_codigo(db) -> dict[str, datetime]:  # noqa: ANN001
    from app.models import FxRate

    filas = (db.query(FxRate.currency_code, func.max(FxRate.synced_at))
             .group_by(FxRate.currency_code).all())
    return {codigo: _aware(fecha) for codigo, fecha in filas if fecha is not None}


def _requeridas(db) -> list[str]:  # noqa: ANN001
    """Divisas que hacen falta, siempre la union de tres grupos sin condicion: las de
    cotizacion y las originales de las fotos de los ultimos 35 dias, mas todo codigo de
    `fx_rate` con tasa de menos de 120 dias. Una que Yahoo deje de cotizar avisa una vez
    al dia hasta cumplir los 120 dias y salir sola."""
    from app.models import FundamentalsSnapshot

    desde = datetime.now(UTC) - timedelta(days=_VENTANA_RECALCULO_DIAS)
    filas = (db.query(FundamentalsSnapshot.currency).distinct()
             .filter(FundamentalsSnapshot.captured_at >= desde,
                     FundamentalsSnapshot.currency.isnot(None),
                     FundamentalsSnapshot.currency != "USD").all())
    cotizacion = {c for (c,) in filas if c}
    ahora = datetime.now(UTC)
    recientes_fx = {c for c, fecha in _newest_por_codigo(db).items()
                    if ahora - fecha < timedelta(days=_EDAD_REQUERIDA_DIAS)}
    return sorted(cotizacion | _originales_en_metricas(db, desde) | recientes_fx)


def _vencidas(db, horas: float) -> list[str]:  # noqa: ANN001
    """Requeridas sin tasa mas reciente en `horas` (sin ninguna tasa escrita cuentan)."""
    newest = _newest_por_codigo(db)
    ahora = datetime.now(UTC)
    return [c for c in _requeridas(db)
            if c not in newest or ahora - newest[c] > timedelta(hours=horas)]


def asegurar_tasas(db) -> None:  # noqa: ANN001
    """Al capturar: como mucho una sincronizacion general por captura, y solo si alguna
    requerida pasa de 24 h. Tras cualquier intento (acierte Yahoo o no) no hay otro en
    6 horas de proceso: una respuesta parcial no repite peticiones en una captura larga.
    Si Yahoo falla, la captura sigue con lo que haya en `fx_rate`."""
    global _REVISADO_EN, _ULTIMO_INTENTO
    ahora = datetime.now(UTC)
    if _ULTIMO_INTENTO is not None and ahora - _ULTIMO_INTENTO < timedelta(hours=_FRENO_SYNC_HORAS):
        return
    if _REVISADO_EN is not None and (ahora - _REVISADO_EN).total_seconds() < 300:
        return
    _REVISADO_EN = ahora
    try:
        if _vencidas(db, _REVISION_CAPTURA_HORAS):
            _ULTIMO_INTENTO = ahora
            sincronizar(db)
    except Exception:
        logger.warning("FX: no se pudieron refrescar las tasas al capturar; se sigue.",
                       exc_info=True)


def _ya_avisado_hoy() -> bool:
    """True si hoy (Europe/Madrid) ya hay un aviso de tasas atrasadas en la campana."""
    try:
        from app.liga.procesos.comun import fabrica_sistema, sesion

        with sesion(fabrica_sistema) as db:
            return bool(db.execute(text(
                "select exists(select 1 from liga.avisos_admin where tipo = :t "
                "and creado >= date_trunc('day', now() at time zone 'Europe/Madrid') "
                "at time zone 'Europe/Madrid')"), {"t": _TIPO_AVISO}).scalar())
    except Exception:
        logger.exception("FX: no se pudo comprobar el aviso de tasas de hoy")
        return False


def avisar_tasas_atrasadas(db) -> bool:  # noqa: ANN001
    """Si alguna divisa activa pasa de 48 h sin tasa nueva, un aviso en `avisos_admin`
    (la campana del panel) con los codigos atrasados, como mucho uno al dia. Devuelve
    si aviso."""
    atrasadas = _vencidas(db, _ATRASO_AVISO_HORAS)
    if not atrasadas:
        return False
    if _ya_avisado_hoy():
        return False
    from app import avisos_admin

    newest = _newest(db)
    avisos_admin.guardar(_TIPO_AVISO,
                         {"divisas": sorted(atrasadas),
                          "ultima_tasa": newest.isoformat() if newest else None})
    return True
