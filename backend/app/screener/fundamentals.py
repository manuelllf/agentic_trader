"""Datos por nombre para el scorer (método whitepaper DeepSeek).

Junta lo que el paper mete en el prompt de puntuación: los fundamentales de yfinance `.info`
(las ~97 variables SON este dict: valoración, márgenes, crecimiento, balance, short interest,
propiedad; sin targets de analistas ni gobernanza de ISS), técnicos SOLO como contexto
(52 semanas y beta; el RSI no está en el paper y las medias móviles del Exhibit 2B se
retiraron por penalizar asimétrico, ver `_technical_text`), la próxima fecha de
resultados (dato, no regla) y titulares con su resumen. Todo gratis (yfinance).

Tolerante a huecos: como el paper, "usamos la información más reciente disponible" — lo que
falte va como `n/d` y el LLM lo maneja (nada de excluir por dato incompleto).
"""

from __future__ import annotations

import logging
import math
import threading
import time
from dataclasses import dataclass, field
from datetime import UTC, datetime

import yfinance as yf

from app.screener import noticias, yahoo_scraper

logger = logging.getLogger(__name__)


def categoria_fallo(motivo: str | None) -> str:
    """Agrupa un motivo de gather fallido para el resumen agregado del caller -- un 404 esperado
    y un 429/401 de verdad no pueden mezclarse en el mismo número."""
    if not motivo:
        return "sin motivo"
    for clave, etiqueta in (("HTTP 404", "404"), ("HTTP 429", "429"), ("HTTP 401", "401"),
                            ("vacío o deslistado", "sin datos")):
        if clave in motivo:
            return etiqueta
    return "otro"

# Ventana de reutilización de la foto: dentro de ella el escaneo NO vuelve a pedirle nada a
# Yahoo (protección contra el 401 masivo que motivó el cache; ver `FundamentalsSnapshot`).
# 24h -> 12h: para una decisión real queremos dato fresco o casi (medio día, no un día entero);
# quien quiera evitar la espera de un gather completo (pruebas a mitad de mes) pide
# explícitamente `ttl_h=inf` vía `reutilizar_ultima_foto`, no un default silenciosamente largo.
_FOTO_TTL_H = 12.0

# Pausa tras cada petición Yahoo (módulo, no parámetro gather): scan_service fija antes gather.
# 0.0 defecto (sin pausa) para tests; no es kwarg para mantener firma estable ante stubs.
_GATHER_PACE_S = 0.0

# _FOTO_LOCK serializa TODO acceso a `db` desde `gather()` (lectura y escritura): la Session de
# SQLAlchemy no es thread-safe, ni siquiera para un `SELECT` concurrente con otro hilo.
# _SCRAPER_LOCK: consentimiento/crumb una sola vez/proceso; si falla, todo a yfinance puro.
_FOTO_LOCK = threading.Lock()
_SCRAPER_LOCK = threading.Lock()
_SCRAPER_CACHE: dict[str, object] = {}


def _scraper_session() -> tuple[yahoo_scraper.creq.Session, str] | None:
    """(sesión, crumb) del scraper, o None (todo cae a yfinance puro).
    Doble-check bajo lock: primer hilo paga consentimiento, resto lee caché."""
    if not _SCRAPER_CACHE:
        with _SCRAPER_LOCK:
            if not _SCRAPER_CACHE:
                try:
                    _SCRAPER_CACHE["ok"] = yahoo_scraper.consentir_y_crumb()
                except Exception as exc:
                    logger.warning("Scraper de Yahoo no disponible (%s): el escaneo entero cae "
                                   "a yfinance puro.", exc)
                    _SCRAPER_CACHE["ok"] = None
    return _SCRAPER_CACHE.get("ok")  # type: ignore[return-value]


def foto_reciente(db, ticker: str, ttl_h: float = _FOTO_TTL_H,
                  foto_id: int | None = None) -> NameData | None:  # noqa: ANN001
    """Última foto de este ticker si cae dentro de la ventana. Sustituye la lectura del cache."""
    from app.models import FundamentalsSnapshot

    # `_FOTO_LOCK` cubre TODO acceso a `db` (lectura y escritura):
    # `gather()` llama a `foto_reciente`/`foto_guardar` con el MISMO `db` desde
    # `_GATHER_WORKERS` hilos a la vez, y una `Session` de SQLAlchemy no es thread-safe ni para
    # LEER — sin el lock, "This session is provisioning a new connection; concurrent operations
    # are not permitted" (visto en producción, 23-ago).
    with _FOTO_LOCK:
        consulta = db.query(FundamentalsSnapshot).filter(FundamentalsSnapshot.ticker == ticker)
        if foto_id is not None:
            consulta = consulta.filter(FundamentalsSnapshot.foto_id == foto_id)
        row = consulta.order_by(FundamentalsSnapshot.captured_at.desc()).first()
        if not row:
            return None
        # SQLite devuelve el datetime naive pese a DateTime(timezone=True) — mismo patrón que
        # watchlist.py::_aware().
        at = row.captured_at
        at = at if at.tzinfo is not None else at.replace(tzinfo=UTC)
        if foto_id is None and (datetime.now(UTC) - at).total_seconds() / 3600 >= ttl_h:
            return None
        noticias = list(row.titulares or [])
        # jsonb devuelve int para los enteros exactos: se vuelve a float para que el texto
        # reconstruido sea idéntico al de la lectura relacional de antes.
        metricas_crudas = {
            clave: float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else v
            for clave, v in (row.metricas or {}).items()}
    # `foto_guardar` no escribe las 11 claves repetidas (B6): se reponen aquí desde su
    # duplicado (todavía en `metricas_crudas`) o su columna, así el texto reconstruido y el
    # `fundamentales_crudos` que devuelve esta función no cambian.
    metricas_crudas = _reponer_claves_repetidas(metricas_crudas, row)
    # Reconstruye el prompt con la MISMA función que lo monta en vivo (`_fundamentals_text`):
    # nunca se reimplementa el formateo, así que el texto reconstruido es idéntico al original.
    # `currentPrice` no es uno de los ~85 (viaja aparte, ya materializado en `row.price`) — se
    # inyecta solo para esta llamada, no contamina `fundamentales_crudos` del resultado.
    texto = _fundamentals_text({**metricas_crudas, "currentPrice": row.price}, db=db)
    # `technical_text` igual: reconstruido con la MISMA función, no leído de la columna (ya no
    # se escribe -- ver `_technical_text`). 52w viene de la foto, beta ya está en `metricas_crudas`.
    tecnico = _technical_text(
        {**metricas_crudas, "fiftyTwoWeekLow": row.low_52w, "fiftyTwoWeekHigh": row.high_52w},
        row.price,
    )
    return NameData(
        ticker=row.ticker, sector=row.sector or "n/d", industry=row.industry or "n/d",
        price=row.price, fundamentals_text=texto,
        technical_text=tecnico, market_cap=row.market_cap,
        news=noticias, earnings_text=row.earnings_text or "", name=row.name or "",
        pe_trailing=row.pe_trailing, pe_forward=row.pe_forward,
        high_52w=row.high_52w, low_52w=row.low_52w, currency=row.currency,
        fundamentales_crudos=metricas_crudas, foto_id=row.foto_id,
    )


def _a_usd(db, valor: float | None, moneda: str | None) -> float | None:  # noqa: ANN001
    """Cualquier cifra a USD con la tasa vigente de `FxRate` (como mucho 7 dias; ver
    `fx.tasa_vigente`) -- USD/sin divisa es la unidad (tasa 1.0). Sin tasa vigente se pide
    una vez por divisa y proceso (`fx.pedir_tasa`); si Yahoo no la da, `None` sin bloquear
    el gather ni el prompt."""
    if valor is None:
        return None
    if not moneda or moneda == "USD":
        return valor
    from app.screener import fx as fx_mod

    tasa = fx_mod.tasa_vigente(db, moneda)
    if tasa is None:
        tasa = fx_mod.pedir_tasa(db, moneda)
    return valor * tasa if tasa is not None else None


def _market_cap_usd(db, market_cap: float | None, currency: str | None) -> float | None:  # noqa: ANN001
    return _a_usd(db, market_cap, currency)


# Los 8 campos de ESTADOS FINANCIEROS del Exhibit 2B que yfinance da en `financialCurrency`
# (la divisa de los informes de la empresa), NUNCA en `currency` (la de cotización) -- para
# extranjeras son divisas distintas. `marketCap` no está aquí: ese sí viene en `currency`, ya
# correcto. Bug real encontrado auditando el escaneo 54: TSM enseñaba "Revenue: $4.44T" con el
# "$" de `_fmt` puesto a ciegas, cuando en realidad son 4,44 billones de NTD (~$140B) -- el
# modelo veía ratios "imposibles" porque de verdad lo eran, mezclando dos divisas como si fueran
# la misma.
_CAMPOS_MONEDA_FINANCIERA = (
    "enterpriseValue", "totalRevenue", "ebitda", "totalCash", "totalDebt",
    "freeCashflow", "operatingCashflow", "netIncomeToCommon",
)

# Con divisas distintas Yahoo mezcla: el P/S sale dividido por la tasa entera (TSM 0,38 en
# vez de 12,46, medido el 26-dic-2026) y los por-accion llegan en la divisa de los estados
# con una base por accion que no se puede verificar (ADR y clases de acciones rompen el
# P/B: el mismo factor corrige BABA y deja TSM en 2,2 en vez de ~11). Esos se omiten.
_CAMPOS_DIVISAS_DISTINTAS = (
    "priceToBook", "bookValue", "revenuePerShare", "totalCashPerShare",
    "trailingAnnualDividendRate", "trailingAnnualDividendYield",
)
_TOLERANCIA_MEZCLA_PS = 0.05


def _corregir_ev_mezclado(out: dict, mcap_usd: float | None) -> None:
    """El EV de Yahoo suma la capitalizacion en una divisa con deuda y caja en otra: con
    mezcla se recompone desde las piezas ya en USD (cap USD + deuda USD - caja USD) y los
    ratios desde los totales en USD. Sin EV de Yahoo no se inventa ninguno (bancos)."""
    if "enterpriseValue" not in out:
        # Sin EV (Yahoo no lo dio, o la falta de tasa lo omitio arriba) sus ratios tampoco
        # pueden quedar: se omiten juntos, nunca uno si y otro no.
        out.pop("enterpriseToRevenue", None)
        out.pop("enterpriseToEbitda", None)
        return
    deuda = numero_finito(out.get("totalDebt"))
    caja = numero_finito(out.get("totalCash"))
    if mcap_usd is None or deuda is None or caja is None:
        for campo in ("enterpriseValue", "enterpriseToRevenue", "enterpriseToEbitda"):
            out.pop(campo, None)
        return
    ev = mcap_usd + deuda - caja
    if ev <= 0:
        for campo in ("enterpriseValue", "enterpriseToRevenue", "enterpriseToEbitda"):
            out.pop(campo, None)
        return
    out["enterpriseValue"] = ev
    for campo, total in (("enterpriseToRevenue", numero_finito(out.get("totalRevenue"))),
                         ("enterpriseToEbitda", numero_finito(out.get("ebitda")))):
        if total is not None and total > 0:
            out[campo] = ev / total
        else:
            out.pop(campo, None)


def corregir_mezcla_divisas(metricas: dict, cap_usd: float | None, mezcla: bool) -> dict:
    """La correccion unica: con mezcla probada, P/S desde los totales en USD (o fuera si
    no se puede recalcular), EV recompuesto y fuera los campos sin base fiable. Sin
    mezcla devuelve las metricas tal cual. No muta el diccionario recibido."""
    if not mezcla:
        return metricas
    out = dict(metricas)
    rev_usd = numero_finito(out.get("totalRevenue"))
    ps_true = (cap_usd / rev_usd
               if cap_usd is not None and cap_usd > 0 and rev_usd is not None and rev_usd > 0
               else None)
    ps_stored = numero_finito(out.get("priceToSalesTrailing12Months"))
    if ps_true is not None and ps_stored is not None:
        out["priceToSalesTrailing12Months"] = ps_true
    elif ps_stored is not None:
        out.pop("priceToSalesTrailing12Months", None)
    for campo in _CAMPOS_DIVISAS_DISTINTAS:
        out.pop(campo, None)
    _corregir_ev_mezclado(out, cap_usd)
    return out


def mezcla_de_foto(metricas: dict, cap_usd: float | None, cotizacion: str | None) -> bool:
    """¿Mezcla en una foto guardada? Solo si cotiza en USD y reporta en otra divisa: una
    empresa que cotiza y reporta en la misma divisa local no mezcla nunca. Manda el
    codigo original guardado (`metricas`); solo las fotos viejas sin el se juzgan por el
    factor del P/S (`mezcla_por_factor`)."""
    if cotizacion != "USD":
        return False
    original = metricas.get("financialCurrencyOriginal")
    if original is not None:
        return original != "USD"
    return mezcla_por_factor(metricas, cap_usd)


def mezcla_por_factor(metricas: dict, cap_usd: float | None) -> bool:
    """Evidencia en lo guardado: el P/S almacenado frente al que sale de los totales en
    USD (`cap_usd`/`totalRevenue`). Sin P/S o sin totales no hay prueba de mezcla."""
    rev_usd = numero_finito(metricas.get("totalRevenue"))
    ps_stored = numero_finito(metricas.get("priceToSalesTrailing12Months"))
    if (cap_usd is None or cap_usd <= 0 or rev_usd is None or rev_usd <= 0
            or ps_stored is None or ps_stored <= 0):
        return False
    return abs(cap_usd / rev_usd / ps_stored - 1) > _TOLERANCIA_MEZCLA_PS


def _corregir_ratios_mezclados(out: dict, db, financ_original: str) -> dict:  # noqa: ANN001
    """Captura: mezcla solo si la cotizacion es USD y los estados van en otra divisa
    (los codigos mandan; otra cotizacion se comporta como en main). Debe llamarse con
    `_FOTO_LOCK` tomado (lee `FxRate` por `db`)."""
    if out.get("currency") != "USD" or not financ_original or financ_original == "USD":
        return out
    mcap_usd = _a_usd(db, numero_finito(out.get("marketCap")), "USD")
    return corregir_mezcla_divisas(out, mcap_usd, mezcla=True)


def _convertir_financieros_a_usd(info: dict, db) -> dict:  # noqa: ANN001
    """Copia de `info` con los 8 campos de `_CAMPOS_MONEDA_FINANCIERA` convertidos a USD desde
    `financialCurrency`. Sin `db` (scripts sueltos de reconstrucción, sin sesión real) o sin
    divisa financiera declarada, se devuelve `info` tal cual -- mismo comportamiento que antes
    de este arreglo, nunca peor. Si `financialCurrency` es extranjera pero `FxRate` todavía no
    tiene su tasa sincronizada (hueco real solo el primer día tras desplegar esto, ver
    `fx._divisas_activas`), el campo se OMITE en vez de mostrarse con el "$" equivocado -- mismo
    criterio que ya usa `_fmt` para cualquier dato ausente: mentir es peor que no decir nada.

    Todo el acceso a `db` va dentro de `_FOTO_LOCK`: esta función corre en los mismos
    `_GATHER_WORKERS` hilos que comparten la sesión de `foto_guardar`/`foto_reciente`, y una
    `Session` de SQLAlchemy no es thread-safe ni para leer -- sin el lock aquí también, la
    sesión compartida queda expuesta al mismo fallo de concurrencia que ya protege el resto del
    módulo (visto en producción, 23-ago, y de nuevo el 01-sept por este hueco concreto)."""
    moneda = info.get("financialCurrency")
    if db is None or not moneda:
        return info
    out = dict(info)
    financ_marcada = moneda
    with _FOTO_LOCK:
        if moneda != "USD":
            # Tasas frescas antes de convertir (sincroniza si la mas reciente pasa de 24 h;
            # si Yahoo falla, se sigue con lo que haya en `fx_rate`).
            from app.screener import fx as fx_mod

            fx_mod.asegurar_tasas(db)
            for campo in _CAMPOS_MONEDA_FINANCIERA:
                v = numero_finito(out.get(campo))
                if v is None:
                    continue
                usd = _a_usd(db, v, moneda)
                if usd is None:
                    out.pop(campo, None)
                else:
                    out[campo] = usd
            # Los 8 campos ya están en USD -- si `financialCurrency` se queda en "KRW", una
            # relectura posterior (`foto_reciente`, que reconstruye desde lo YA convertido y
            # persistido) volvería a aplicar la tasa una segunda vez sobre un valor que ya no
            # la necesita. Marcar USD aquí hace que esa relectura vea `moneda == "USD"` y no
            # toque nada -- doble conversión real, encontrada arreglando el guardarraíl de
            # abajo, no solo hipotética.
            out["financialCurrency"] = "USD"
            # El hecho (estados en `moneda`) y la marca (ya en USD) son dos datos: la
            # original se guarda aparte en `metricas` para que la lista diaria de divisas
            # no dependa de la columna marcada (por eso paro el 19-oct-2026). No llega al
            # prompt: `_fundamentals_text` solo lee `_FUNDAMENTAL_FIELDS`.
            out["financialCurrencyOriginal"] = moneda
        out = _corregir_ratios_mezclados(out, db, financ_marcada)
    # Guardarraíl: EV ya convertido que sigue sin cuadrar con market cap + deuda - caja (los
    # tres en USD) es dato roto AGUAS ARRIBA en yfinance, no un problema de escala de divisa --
    # verificado con SK hynix (17-sep-2026): con la tasa de cambio correcta el EV seguía
    # negativo y no cuadraba. Mejor omitirlo (y sus dos ratios derivados, que heredan el mismo
    # dato roto) que enseñar un número que ya no grita "divisa sin convertir" pero sigue mal.
    ev = out.get("enterpriseValue")
    # Contra la capitalizacion EN USD solo en cotizadas en USD (el alcance del arreglo);
    # otra cotizacion compara como en main, contra su marketCap crudo.
    if info.get("currency") == "USD":
        with _FOTO_LOCK:
            mcap_usd = _a_usd(db, numero_finito(info.get("marketCap")), "USD")
    else:
        mcap_usd = numero_finito(info.get("marketCap"))
    if ev is not None and mcap_usd is not None:
        esperado = mcap_usd + (out.get("totalDebt") or 0) - (out.get("totalCash") or 0)
        # Margen generoso (mitad/doble): esto no es para pillar diferencias normales de
        # metodología (minoritarios, preferentes...), es para el caso "signo o magnitud distintos".
        if esperado > 0 and (ev < 0 or ev > esperado * 1.5 or ev < esperado * 0.5):
            out.pop("enterpriseValue", None)
            out.pop("enterpriseToRevenue", None)
            out.pop("enterpriseToEbitda", None)
    return out


# B6 (docs/liguilla/cambios-bbdd.md): 11 de las ~85 claves de `_valores_crudos` repiten, al
# 100 %, otra clave de la propia foto o una columna ya existente de `FundamentalsSnapshot` --
# comprobado en la foto del 23-sep. `foto_guardar` deja de escribirlas (fila de métrica y
# `metricas` jsonb); `_reponer_claves_repetidas` las repone al leer, así el prompt no cambia.
_CLAVES_REPETIDAS_B6 = frozenset({
    # Duplican otra clave de la misma foto (la que se queda, entre paréntesis):
    "regularMarketPreviousClose",   # = previousClose
    "regularMarketOpen",            # = open
    "regularMarketDayLow",          # = dayLow
    "regularMarketDayHigh",         # = dayHigh
    "regularMarketVolume",          # = volume
    "averageDailyVolume10Day",      # = averageVolume10days
    # Ya son columna propia de FundamentalsSnapshot:
    "marketCap", "trailingPE", "forwardPE", "currency", "financialCurrency",
})

# Duplicado (regularMarket*/alt) -> clave que SÍ se guarda, para reponerlo al leer.
_ALIAS_REPETIDOS_B6 = {
    "regularMarketPreviousClose": "previousClose",
    "regularMarketOpen": "open",
    "regularMarketDayLow": "dayLow",
    "regularMarketDayHigh": "dayHigh",
    "regularMarketVolume": "volume",
    "averageDailyVolume10Day": "averageVolume10days",
}


def _reponer_claves_repetidas(crudas: dict, row) -> dict:  # noqa: ANN001
    """Copia de `crudas` con las 11 claves de `_CLAVES_REPETIDAS_B6` repuestas -- 5 desde su
    duplicado (todavía en `crudas`) y 6 desde la columna de `row` (`FundamentalsSnapshot`).
    Mismo valor que se guardaba antes de B6: el texto reconstruido no cambia."""
    out = dict(crudas)
    for repetida, original in _ALIAS_REPETIDOS_B6.items():
        if original in out:
            out[repetida] = out[original]
    for repetida, valor in (
        ("marketCap", row.market_cap), ("trailingPE", row.pe_trailing),
        ("forwardPE", row.pe_forward), ("currency", row.currency),
        ("financialCurrency", row.financial_currency),
    ):
        if valor is not None:
            out[repetida] = valor
    # Foto guardada ANTES del arreglo de divisas: la mezcla se corrige al vuelo desde los
    # totales ya en USD (market_cap_usd es columna), sin escribir nada.
    cap_usd = numero_finito(getattr(row, "market_cap_usd", None))
    cotizacion = getattr(row, "currency", None)
    return corregir_mezcla_divisas(out, cap_usd, mezcla_de_foto(out, cap_usd, cotizacion))


def foto_guardar(db, ticker: str, data: NameData, es_dataset: bool = False,  # noqa: ANN001
                 foto_id: int | None = None) -> None:
    """Añade una foto NUEVA (nunca pisa la anterior): es el histórico, no un cache. Columnas
    propias, nunca un blob — ver `app.models.FundamentalsSnapshot`. Los ~85 campos de
    `fundamentals_text` se guardan en crudo (`metricas`) y los titulares en `titulares`, NUNCA
    el texto ya formateado: es lo que se le mandó al LLM, no un dato — se reconstruye al leer.
    11 de esas claves no se guardan (repiten otra clave o una columna, ver
    `_CLAVES_REPETIDAS_B6`).

    `es_dataset`: de qué universo vino ESTA captura (global/HuggingFace o NASDAQ/escaneo)
    — no cambia la identidad (`ticker`), solo la etiqueta de origen de la fila.
    `foto_id`: la foto de Alpha que está capturando (None = captura suelta de un escaneo)."""
    from app.models import FundamentalsSnapshot

    data.foto_id = foto_id
    # jsonb rechaza NaN/Infinity: aunque `_valores_crudos` ya filtra, un valor no finito no
    # puede tumbar el INSERT.
    crudas_a_guardar = {
        clave: valor for clave, valor in data.fundamentales_crudos.items()
        if clave not in _CLAVES_REPETIDAS_B6
        and not (isinstance(valor, float) and not math.isfinite(valor))}
    with _FOTO_LOCK:
        # La columna es `varchar(128)`: un `longName` más largo no debe tumbar la foto.
        fila = FundamentalsSnapshot(
            ticker=ticker, sector=data.sector, industry=data.industry, name=data.name[:128],
            price=data.price, market_cap=data.market_cap,
            pe_trailing=data.pe_trailing, pe_forward=data.pe_forward,
            high_52w=data.high_52w, low_52w=data.low_52w,
            earnings_text=data.earnings_text,
            es_dataset=es_dataset, currency=data.currency,
            financial_currency=data.fundamentales_crudos.get("financialCurrency"),
            market_cap_usd=_market_cap_usd(db, data.market_cap, data.currency),
            foto_id=foto_id,
            metricas=crudas_a_guardar or None,
            titulares=list(data.news) or None,
        )
        db.add(fila)
        db.commit()

# Variables fundamentales relevantes de .info (mapean a la lista del Exhibit 2B del paper).
# (info_key, etiqueta, tipo) — tipo: pct (ratio 0-1→%), cur (grande→$B), num (tal cual).
_FUNDAMENTAL_FIELDS: list[tuple[str, str, str]] = [
    ("marketCap", "Market cap", "cur"),
    ("enterpriseValue", "Enterprise value", "cur"),
    ("trailingPE", "P/E (trailing)", "num"),
    ("forwardPE", "P/E (forward)", "num"),
    ("priceToSalesTrailing12Months", "P/S", "num"),
    ("priceToBook", "P/B", "num"),
    ("enterpriseToRevenue", "EV/Revenue", "num"),
    ("enterpriseToEbitda", "EV/EBITDA", "num"),
    ("pegRatio", "PEG", "num"),
    ("profitMargins", "Profit margin", "pct"),
    ("grossMargins", "Gross margin", "pct"),
    ("operatingMargins", "Operating margin", "pct"),
    ("ebitdaMargins", "EBITDA margin", "pct"),
    ("returnOnAssets", "ROA", "pct"),
    ("returnOnEquity", "ROE", "pct"),
    ("revenueGrowth", "Revenue growth (YoY)", "pct"),
    ("earningsGrowth", "Earnings growth", "pct"),
    ("earningsQuarterlyGrowth", "Earnings growth (Q)", "pct"),
    ("totalRevenue", "Revenue", "cur"),
    ("ebitda", "EBITDA", "cur"),
    ("totalCash", "Total cash", "cur"),
    ("totalDebt", "Total debt", "cur"),
    ("freeCashflow", "Free cash flow", "cur"),
    ("operatingCashflow", "Operating cash flow", "cur"),   # + Exhibit 2B (paper)
    ("netIncomeToCommon", "Net income", "cur"),
    ("trailingEps", "EPS (trailing)", "num"),
    ("forwardEps", "EPS (forward)", "num"),
    ("bookValue", "Book value/share", "num"),
    ("revenuePerShare", "Revenue/share", "num"),
    ("totalCashPerShare", "Cash/share", "num"),
    ("52WeekChange", "52w price change", "pct"),
    ("SandP52WeekChange", "S&P 500 52w change", "pct"),    # fuerza relativa vs índice
    ("fiveYearAvgDividendYield", "Div yield (5y avg)", "yld"),
    ("sharesOutstanding", "Shares outstanding", "cnt"),
    # Volumen medio y float: campos 18-19 y 36 del Exhibit 2B, y eran los ÚNICOS de los 97 que
    # miden LIQUIDEZ. Faltaban los cuatro. Se vio en un test real: el constructor descartó el
    # nombre de mayor nota de los 49 (HAPN, 84,61) alegando "preferí nombres con mayor liquidez"
    # y fondeó otro con la misma liquidez exacta (HAPN $38M/día vs VIPS $40M/día) — no por mal
    # juicio, sino porque no tenía ni un dato de volumen delante y la objeción era incomprobable. El
    # prompt del scorer ya dice que el tamaño y la liquidez son riesgos legítimos; ahora se pueden
    # medir. (El campo 19 del paper es `averageVolume10days`; el 20, "Avg daily volume 10d, alt"
    # más abajo -- añadido después al completar el resto del Exhibit 2B -- es un campo DISTINTO
    # en yfinance, `averageDailyVolume10Day`, aunque casi siempre coincida en valor.)
    ("floatShares", "Float shares", "cnt"),
    ("averageVolume", "Avg volume (shares/day)", "cnt"),
    ("averageVolume10days", "Avg volume 10d (shares/day)", "cnt"),
    ("sharesShort", "Shares short", "cnt"),
    ("sharesShortPriorMonth", "Shares short (prev month)", "cnt"),
    # yfinance da debtToEquity YA en porcentaje (991.21 = 991% = 9,9 veces). Sin la unidad en la
    # etiqueta, un 991 pelado se puede leer como 991 VECES deuda sobre fondos propios, que sería
    # una empresa quebrada en vez de una apalancada. Misma familia de bug de escala que el
    # dividendYield y el ^TNX.
    ("debtToEquity", "Debt/Equity (%)", "num"),
    ("currentRatio", "Current ratio", "num"),
    ("quickRatio", "Quick ratio", "num"),
    ("dividendYield", "Dividend yield", "yld"),
    ("payoutRatio", "Payout ratio", "pct"),
    ("beta", "Beta", "num"),
    ("heldPercentInsiders", "Insider ownership", "pct"),
    ("heldPercentInstitutions", "Institutional ownership", "pct"),
    ("shortPercentOfFloat", "Short % of float", "pct"),
    ("shortRatio", "Short ratio (days to cover)", "num"),
    # Fuera del Exhibit 2B a propósito: los 5 riesgos de gobernanza (campos 93-97) son la nota de
    # ISS, opinión de un tercero que el modelo leía como dato; y los targets de analistas (66-72).
    # Completa el Exhibit 2B: lo que faltaba no era un hueco de código, era ausencia real de dato
    # en yfinance para nombres pequeños/extranjeros. Estos 20 se verificaron fiables.
    ("previousClose", "Previous close", "num"),
    ("open", "Today's open", "num"),
    ("dayLow", "Today's low", "num"),
    ("dayHigh", "Today's high", "num"),
    ("bid", "Bid", "num"),
    ("ask", "Ask", "num"),
    ("bidSize", "Bid size (shares)", "cnt"),
    ("askSize", "Ask size (shares)", "cnt"),
    ("dividendRate", "Annual dividend rate", "num"),
    ("lastDividendValue", "Last dividend value", "num"),
    ("lastDividendDate", "Last dividend date", "date"),
    ("impliedSharesOutstanding", "Implied shares outstanding", "cnt"),
    ("currency", "Trading currency", "str"),
    ("financialCurrency", "Financial currency", "str"),
    ("lastFiscalYearEnd", "Last fiscal year end", "date"),
    ("nextFiscalYearEnd", "Next fiscal year end", "date"),
    ("mostRecentQuarter", "Most recent quarter", "date"),
    ("lastSplitFactor", "Last stock split factor", "str"),
    ("lastSplitDate", "Last stock split date", "date"),
    ("volume", "Today's volume (shares)", "cnt"),
    # Últimos 12 del Exhibit 2B, verificados fiables contra tickers reales (`_fmt` omite el
    # campo si no hay dato). Las variantes "Regular Market" se listan por fidelidad literal.
    ("regularMarketPreviousClose", "Previous close (regular mkt)", "num"),
    ("regularMarketOpen", "Today's open (regular mkt)", "num"),
    ("regularMarketDayLow", "Today's low (regular mkt)", "num"),
    ("regularMarketDayHigh", "Today's high (regular mkt)", "num"),
    ("regularMarketVolume", "Today's volume, regular mkt (shares)", "cnt"),
    ("averageDailyVolume10Day", "Avg daily volume 10d, alt (shares/day)", "cnt"),
    ("trailingAnnualDividendRate", "Annual dividend rate (TTM)", "num"),
    ("trailingAnnualDividendYield", "Dividend yield (TTM)", "yld"),
    ("sharesShortPreviousMonthDate", "Short interest date (prev month)", "date"),
    ("dateShortInterest", "Short interest date (most recent)", "date"),
    ("trailingPegRatio", "PEG (trailing)", "num"),
]


@dataclass
class NameData:
    ticker: str
    sector: str
    industry: str
    price: float | None
    fundamentals_text: str
    technical_text: str
    market_cap: float | None = None   # para el desempate por market cap (método del paper)
    news: list[str] = field(default_factory=list)
    earnings_text: str = ""           # próxima fecha de resultados — dato para el PROFUNDO
    name: str = ""                      # nombre corto de la empresa
    # Los mismos números que ya van dentro de `fundamentals_text`/`technical_text`, pero como
    # NÚMERO: el texto no se puede agregar (distancia al máximo, comparativas).
    pe_trailing: float | None = None
    pe_forward: float | None = None
    high_52w: float | None = None
    low_52w: float | None = None
    # Divisa nativa (yfinance "currency") -- para convertir `market_cap` a USD (ver `FxRate`).
    currency: str | None = None
    # Los ~85 campos de `fundamentals_text` (Exhibit 2B), EN CRUDO — clave de yfinance → valor
    # sin formatear. Es lo que se persiste (`metricas`, nunca el
    # texto formateado); `fundamentals_text` sigue viajando al prompt tal cual, sin tocar.
    fundamentales_crudos: dict[str, float | str] = field(default_factory=dict)
    # Foto de Alpha de la que sale este dato (None = captura suelta). El escaneo lo usa para
    # apuntar en `ScanRun.foto_id` de qué foto salieron sus datos.
    foto_id: int | None = None


def numero_finito(v: object) -> float | None:
    """Cualquier valor crudo de `.info` a `float`, nunca `inf`/`-inf`/`nan`: yfinance los emite
    cuando el ratio de origen divide por ~0 (ganancias nulas → P/E "infinito"). Sin este
    guardarraíl llegan como número válido hasta la fila entera del ticker — visto en producción
    con `trailingPE` reventando el INSERT (Postgres no acepta `Infinity` en JSON). Compartido
    por `metricas()` aquí y por `yahoo_scraper.gather_scraper()` para price/market_cap/target,
    los mismos campos que antes hacían `float(x) if x else None` sin este filtro."""
    if v in (None, ""):
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def _num(info: dict, key: str) -> float | None:
    return numero_finito(info.get(key))


def metricas(info: dict) -> dict:
    """Campos numéricos de `.info` que la foto materializa (ver `FundamentalsSnapshot`)."""
    return {
        "pe_trailing": _num(info, "trailingPE"),
        "pe_forward": _num(info, "forwardPE"),
        "high_52w": _num(info, "fiftyTwoWeekHigh"),
        "low_52w": _num(info, "fiftyTwoWeekLow"),
        "currency": info.get("currency") or None,
    }


def _fmt(value: object, kind: str) -> str | None:
    # "none" es como yfinance dice "sin datos" en campos de texto, y escrito tal cual se puede
    # leer como un veredicto en vez de una ausencia. Se trata como ausente.
    if value is None or value == "" or (isinstance(value, str) and value.strip().lower() == "none"):
        return None
    try:
        if kind == "str":
            return str(value)
        v = float(value)
    except (TypeError, ValueError):
        return None
    if kind == "pct":
        return f"{v * 100:.1f}%"
    if kind == "yld":
        # yfinance actual devuelve dividendYield YA en % (1.72 = 1.72%); versiones viejas lo daban
        # como ratio (0.0172). Un valor < 0.2 solo es plausible como ratio (un yield del 0.2% es
        # casi inexistente) → re-escalamos; si no, ya está en % y se muestra tal cual. Evita el
        # "172%" (viejo) y el "94%" de MSFT (nuevo) a la vez.
        return f"{(v * 100 if v < 0.2 else v):.2f}%"
    if kind == "cur":
        for unit, size in (("T", 1e12), ("B", 1e9), ("M", 1e6)):
            if abs(v) >= size:
                return f"${v / size:.2f}{unit}"
        return f"${v:.0f}"
    if kind == "cnt":  # conteos (acciones): 274M, sin símbolo de moneda
        for unit, size in (("B", 1e9), ("M", 1e6), ("K", 1e3)):
            if abs(v) >= size:
                return f"{v / size:.2f}{unit}"
        return f"{v:.0f}"
    if kind == "date":  # yfinance da estos campos en unix epoch (segundos)
        try:
            return datetime.fromtimestamp(v, tz=UTC).strftime("%Y-%m-%d")
        except (ValueError, OSError, OverflowError):
            return None
    return f"{v:.2f}"


def _fundamentals_text(info: dict, db=None) -> str:  # noqa: ANN001
    """Omite campos sin dato (no escribe "n/d"): "none" engaña; ausente no. `db`: convierte los
    campos de estados financieros a USD si vienen en otra divisa (ver
    `_convertir_financieros_a_usd`)
    -- opcional, para no romper los scripts de reconstrucción que llaman esto sin sesión real."""
    info = _convertir_financieros_a_usd(info, db)
    lines = []
    for key, label, kind in _FUNDAMENTAL_FIELDS:
        s = _fmt(info.get(key), kind)
        if s is not None:
            lines.append(f"- {label}: {s}")
    return "\n".join(lines)


def _valores_crudos(info: dict, db=None) -> dict[str, float | str]:  # noqa: ANN001
    """Los mismos ~85 campos de `_fundamentals_text`, SIN formatear — lo que se persiste
    en `FundamentalsSnapshot.metricas`. Mismo criterio de "ausente se omite" que
    `_fmt`; los numéricos pasan por `numero_finito` (mismo guardarraíl que evitó el fallo de
    `Infinity`).

    `db`: misma conversión a USD que `_fundamentals_text` — sin esto, lo persistido se quedaba
    en la divisa nativa mientras el texto que vio el LLM ya iba en USD, dos fuentes de verdad
    distintas para el mismo escaneo (bug real, encontrado auditando SKHY el 17-sep-2026)."""
    info = _convertir_financieros_a_usd(info, db)
    out: dict[str, float | str] = {}
    for key, _label, kind in _FUNDAMENTAL_FIELDS:
        v = info.get(key)
        if kind == "str":
            if v not in (None, "") and not (isinstance(v, str) and v.strip().lower() == "none"):
                out[key] = str(v)
            continue
        f = numero_finito(v)
        if f is not None:
            out[key] = f
    # Fuera de la lista blanca a proposito: no es dato para el prompt, es la divisa
    # financiera original para la lista diaria de tasas (ver `_convertir...`).
    if original := info.get("financialCurrencyOriginal"):
        out["financialCurrencyOriginal"] = str(original)
    return out


def _technical_text(info: dict, price: float | None) -> str:
    parts: list[str] = []
    if price is not None:
        parts.append(f"price ${float(price):.2f}")
        # Sin MA50/MA200 (sí en el Exhibit 2B): penalizaban asimétrico — cotizar por debajo
        # restaba, por encima no sumaba. El 52w change va solo en `fundamentals_text` (campo 62).
    lo, hi = info.get("fiftyTwoWeekLow"), info.get("fiftyTwoWeekHigh")
    if lo and hi:
        parts.append(f"52w range ${lo:.2f}-${hi:.2f}")
    beta = info.get("beta")
    if beta is not None:
        parts.append(f"beta {beta:.2f}")
    return " · ".join(parts)


def _earnings_text(info: dict) -> str:
    """Próxima fecha de resultados: dato neutro. "last" si ya pasada (también es dato)."""
    start = info.get("earningsTimestampStart") or info.get("earningsTimestamp")
    if not start:
        return ""
    try:
        d1 = datetime.fromtimestamp(float(start), tz=UTC).date()
        end = info.get("earningsTimestampEnd")
        d2 = datetime.fromtimestamp(float(end), tz=UTC).date() if end else d1
    except (TypeError, ValueError, OSError, OverflowError):
        return ""
    cuando = d1.isoformat() if d2 <= d1 else f"{d1.isoformat()} to {d2.isoformat()}"
    etiqueta = "next" if d2 >= datetime.now(UTC).date() else "last"
    estimado = ", estimated (unconfirmed)" if info.get("isEarningsDateEstimate") else ""
    return f"{etiqueta} earnings report: {cuando}{estimado}"


# Backoff SOLO ante 429 (rate-limit real): un timeout/HTTP 5xx no se beneficia de esperar y ya
# cae a yfinance abajo. Medido en local (24-ago-2026): a partir de 6 hilos el 429 llega en racha
# sostenida, no aislado -- 2 reintentos cortos separan un pico puntual de un bloqueo real (que
# el circuit breaker de `foto_service.capturar` corta más arriba, no aquí).
_429_BACKOFF_S = (3.0, 8.0)


def _gather_scraper_con_backoff(s, crumb: str, ticker: str,  # noqa: ANN001
                                query_symbol: str | None = None, db=None):
    for espera in _429_BACKOFF_S:
        try:
            return yahoo_scraper.gather_scraper(s, crumb, ticker, query_symbol=query_symbol, db=db)
        except yahoo_scraper.TransportError as exc:
            if "HTTP 429" not in str(exc):
                raise
            time.sleep(espera)
    return yahoo_scraper.gather_scraper(s, crumb, ticker, query_symbol=query_symbol, db=db)


def gather(ticker: str, db=None, yahoo_symbol: str | None = None,  # noqa: ANN001
          es_dataset: bool = False, ttl_h: float = _FOTO_TTL_H,
          foto_id: int | None = None) -> tuple[NameData | None, str | None]:
    """Baja .info + histórico + noticias: devuelve (datos, motivo_si_None) o (data, None).
    Motor: yahoo_scraper primario; fallback yfinance. Reutiliza la foto reciente si cae dentro
    de `ttl_h`. PACE_S fijado por scan_service.

    `yahoo_symbol`: símbolo con sufijo de mercado (`000001.SZ`) para tickers del universo global
    que lo necesitan (ver `universe_global.py`) — se usa SOLO para preguntarle a Yahoo; `ticker`
    (el del dataset) sigue siendo la identidad bajo la que se guarda/lee la foto.
    `es_dataset`: solo etiqueta de qué universo vino esta captura (ver `foto_guardar`).
    `ttl_h`: ventana de reutilización — `float("inf")` = usa la última foto que haya, sin
    importar su antigüedad (botón "reutilizar última foto" de Alpha); 0 = siempre fresco.
    `foto_id`: la foto de Alpha a la que pertenece esta captura (ver `foto_guardar`)."""
    if db is not None and ttl_h > 0:
        cached = foto_reciente(db, ticker, ttl_h=ttl_h)
        if cached is not None:
            return cached, None

    scraper = _scraper_session()
    if scraper is not None:
        s, crumb = scraper
        try:
            data, motivo = _gather_scraper_con_backoff(s, crumb, ticker, query_symbol=yahoo_symbol,
                                                       db=db)
        except yahoo_scraper.TransportError as exc:
            if _GATHER_PACE_S:
                time.sleep(_GATHER_PACE_S)
            if "HTTP 404" in str(exc):
                # Símbolo inexistente para Yahoo -- no es un fallo de transporte pasajero, es
                # "no existe". yfinance pega al mismo endpoint y da el mismo 404: reintentar solo
                # duplica el log sin cambiar el resultado (medido con los SZSE sin sufijo, 26-ago).
                motivo = f"{exc} (sin reintento: símbolo no encontrado)"
                logger.debug("Gather sin datos para %s: %s", ticker, motivo)
                return None, motivo
            logger.warning("Scraper de Yahoo: fallo de transporte en %s (%s) — reintento vía "
                           "yfinance.", ticker, exc)
            # No hay `return` aquí a propósito: cae al bloque de yfinance puro de abajo, SIN
            # tocarlo, para reintentar este mismo ticker.
        else:
            if _GATHER_PACE_S:
                time.sleep(_GATHER_PACE_S)
            if data is not None:
                if db is not None:
                    foto_guardar(db, ticker, data, es_dataset=es_dataset, foto_id=foto_id)
                return data, None
            # "sin_datos" genuino (200 OK, ticker vacío/deslistado): NO se reintenta por
            # yfinance — medido que los mismos tickers fallan igual en los dos sitios.
            if motivo:
                logger.debug("Gather sin datos para %s: %s", ticker, motivo)
            return None, motivo
    try:
        yt = yf.Ticker(yahoo_symbol or ticker)
        info = yt.info or {}
        if not (info.get("sector") or info.get("marketCap") or info.get("longName")
                or info.get("shortName")):
            motivo = "sin sector/marketCap/nombre en .info (vacío o deslistado)"
            logger.debug("Gather sin datos para %s: %s", ticker, motivo)
            return None, motivo
        price = info.get("currentPrice") or info.get("regularMarketPrice")
        mcap = info.get("marketCap")
        data = NameData(
            ticker=ticker,
            sector=info.get("sector", "n/d"),
            industry=info.get("industry", "n/d"),
            price=numero_finito(price),
            fundamentals_text=_fundamentals_text(info, db=db),
            technical_text=_technical_text(info, numero_finito(price)),
            market_cap=numero_finito(mcap),
            news=noticias.titulares(ticker, info.get("longName") or info.get("shortName")),
            earnings_text=_earnings_text(info),
            # `shortName` viene cortado a 31 caracteres («… Manufactur»); el completo es `longName`.
            name=info.get("longName") or info.get("shortName", ""),
            fundamentales_crudos=_valores_crudos(info, db),
            **metricas(info),
        )
        if db is not None:
            foto_guardar(db, ticker, data, es_dataset=es_dataset, foto_id=foto_id)
        return data, None
    except Exception as exc:
        # Entero, sin cortar a 300: acaba en `ScanRun.failures` y un 401 de Yahoo trae el cuerpo
        # de la respuesta dentro del mensaje — justo la parte que se perdía al recortar.
        motivo = f"{type(exc).__name__}: {exc}"
        logger.warning("Gather sin datos para %s: %s", ticker, motivo)
        return None, motivo
