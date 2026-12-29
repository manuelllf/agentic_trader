"""Configuración de la aplicación (pydantic-settings).

Todas las variables se leen de `backend/.env` (ver `.env.example`). Centralizarlas
aquí permite tener un único punto de verdad y validación de tipos al arrancar.
"""

from __future__ import annotations

import os
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # Las pruebas vacían `VENNETT_ENV_FILE` para no depender del `.env` de quien las corre.
    model_config = SettingsConfigDict(
        env_file=os.environ.get("VENNETT_ENV_FILE", ".env") or None, extra="ignore")

    # Base de datos: SQLite en local, Postgres (Supabase) en prod.
    database_url: str = "sqlite:///./agentic_trader.db"

    # Fichero DuckDB persistente con TODAS las tablas de Postgres, sincronizado a diario (ver
    # `app/analytics_sync.py`): columnar de verdad en disco, no una pasarela en memoria que
    # vuelve a pedirle todo a Postgres en cada consulta de `/analytics/*`. En Railway vive en el
    # volumen persistente: `DUCKDB_PATH=/data/analytics.duckdb`.
    duckdb_path: str = "analytics.duckdb"

    # Cron anclado a la hora del MERCADO (no UTC): sobrevive al cambio de horario y cae con la
    # foto ya asentada tras el retraso de 15 min de yfinance. Mensual, último día de bolsa (ver
    # scheduler.py):
    # el semanal (muestra rotatoria, sin capa media, sin decisión) se retiró — el mercado no
    # cambia lo bastante en una semana para justificar 750 llamadas de pago sin conocimiento
    # nuevo (ver docs/plan-datos-observability.md).
    enable_scheduler: bool = True
    # Escaneo mensual con decisión: el último día de bolsa, 16:45 ET (tras el cierre y la foto del
    # universo de las 16:30), para que la jornada siguiente tenga notas oficiales antes del corte.
    scan_cron_hour: int = 16
    scan_cron_minute: int = 45
    # ancla a la bolsa US (sobrevive al horario de verano)
    scan_timezone: str = "America/New_York"

    # CORS: orígenes permitidos del frontend, separados por coma.
    cors_origins: str = "http://localhost:3000"
    # Proxies de confianza delante del backend; el cliente controla el resto de X-Forwarded-For.
    proxies_confiables: int = 1

    # Supabase Auth (https://<proyecto>.supabase.co). Los JWT se verifican con su JWKS público:
    # no hace falta ningún secreto. Vacía = auth desactivada (dev local, sin candado); en Railway
    # el backend no arranca sin ella.
    supabase_url: str = ""
    # Clave publicable (pública por diseño): solo para pedir la sesión al entrar por alias.
    supabase_publishable_key: str = ""
    # Clave secreta (`sb_secret_...`, Railway únicamente): solo para la baja de cuenta (borrar el
    # usuario en Supabase Auth, plan §15/D17). Nunca se registra en logs. Va en la cabecera
    # `apikey`, nunca en `Authorization: Bearer` (esa cabecera espera un JWT con las claves
    # nuevas y la petición cae con «Invalid JWT»); vacía = la baja responde 503.
    supabase_secret_key: str = ""

    # Clave secreta de Cloudflare Turnstile; vacía significa comprobación apagada.
    turnstile_secret_key: str = ""

    # Lemon Squeezy (pagos de la liga). La clave de API y el secreto de firma van solo a Railway.
    # `lemon_variantes` es JSON: {"<id de variante>": "<producto>"}.
    # Modo "test" hasta la aprobación: un evento de otro modo se ignora.
    lemon_api_key: str = ""
    lemon_webhook_secret: str = ""
    lemon_store_id: str = ""
    # Planes de pago ocultos: con False, checkout y suscripción responden 404.
    planes_visibles: bool = False
    lemon_modo: Literal["test", "live"] = "test"
    lemon_variantes: dict[str, str] = {}
    # A dónde vuelve el comprador tras pagar (la web, no Lemon).
    lemon_url_retorno: str = "https://vennett.app/cuenta"

    # LLM. Método = ranker fundamental (whitepaper DeepSeek): V4-Pro razonador en TODO
    # (scorer por nombre + outlook macro + construcción). enable_llm=False → escaneo no falla.
    enable_llm: bool = False
    # "openrouter" solo para pruebas puntuales locales; nunca fallback automático en producción.
    llm_provider: str = "deepseek"
    openrouter_api_key: str = ""
    openrouter_base_url: str = "https://openrouter.ai/api/v1"
    deepseek_api_key: str = ""
    deepseek_base_url: str = "https://api.deepseek.com"
    # Prescore por QwenCloud/DashScope: medido ~4x más barato que DeepSeek con el razonamiento
    # apagado, correlación ~0,75 (`scripts/compara_qwen_flash.py`). Solo esta etapa, no el resto.
    dashscope_api_key: str = ""
    qwen_model: str = "qwen3.7-flash"
    # Jev (TypeSafe AI): decisión tipada con confianza calibrada, no texto -- solo vale para el
    # prescore (evaluado para el resto, descartado: no genera texto, ver docs/jev-typesafe-ai.md).
    # Default de producción desde el 17-sep-2026 (decisión propia de Manuel, con los números de
    # coste/sesgo/estabilidad de esa evaluación ya sobre la mesa) -- `_prescore_llm` cae a Qwen
    # si la key todavía no está puesta en algún entorno, nunca directo a DeepSeek en silencio.
    prescore_provider: str = "jev"       # "deepseek" | "qwen" | "jev"
    typesafe_api_key: str = ""
    # Versión fija y siempre la más nueva: el alias `jev-latest` va por detrás de la última.
    jev_model: str = "jev-1.16.0"
    # Pesos de las 4 preguntas del prescore de Jev. Iguales: sin datos para estimarlos.
    jev_pesos: dict[str, float] = {"fundamentals": 0.25, "valuation": 0.25, "financing": 0.25,
                                   "catalyst": 0.25}
    # Solo /company-news (from/to acotado), para el gate de noticias del momentum -- no sustituye
    # al scraper de Yahoo, que sigue siendo la fuente para el resto (ver yahoo_scraper.py).
    finnhub_api_key: str = ""
    # Tope manual de capital para Omega (momentum) -- sin slots, Manuel reparte a mano
    # por posición (ver docs/momentum-sala-real-x.md §4). Editable por env hasta que haga falta
    # una UI propia; el valor no es una decisión de producto, solo un límite de partida.
    momentum_capital_tope_usd: float = 3000.0
    # Reasoning caro solo donde hay pocas llamadas (constructor=1, profundo≤100). "low" en
    # lotes de 20 degradó la granularidad del prescore (peor correlación con el profundo) y costó
    # 2,6× más — vuelve a "none", que da una nota limpia siempre.
    # "high" y no "max": es el default documentado de DeepSeek (el camino más probado) y la doc
    # no publica qué cambia internamente entre niveles — sin evidencia, el default gana.
    prescore_reasoning_effort: str | None = "none"
    mid_reasoning_effort: str | None = "none"
    deep_reasoning_effort: str | None = "low"
    reasoning_effort: str | None = "low"   # constructor
    # Temperatura PROPIA del prescore (el resto va a `DEFAULT_TEMPERATURE`=0.3, ver
    # scan_service.py). A 1.0 la nota de un mismo ticker salía de un sorteo, pero también
    # discriminaba mucho mejor entre tickers distintos (144/500 valores únicos vs 38 a 0.3) — el
    # colapso de granularidad pesaba más que el ruido intra-ticker. Vuelve a 1.0 para la decisión
    # de mañana, en prueba activa en el observatorio — sin medir el resultado completo todavía.
    prescore_temperature: float = 0.6
    # Temperatura PROPIA de la capa media, mismo motivo que el prescore. En prueba activa junto
    # con `prescore_temperature`, sin medir el resultado completo todavía.
    mid_temperature: float = 0.6
    # Alias ROLLING de la API directa de DeepSeek, sin snapshot fechado invocable: se pierde la
    # garantía de que el modelo no cambie solo entre escaneos (no hay forma de pinnear). Se elige
    # a propósito el alias sin versión (`deepseek-flash`, no `deepseek-v4-flash`): DeepSeek lo
    # reapunta a la última Flash y `deepseek-v4-pro` enruta también a Flash desde el 14-sep-2026,
    # así que el circuito sigue la versión vigente sin tocar código. V4.1 Flash salió el 10-sep.
    llm_model: str = "deepseek-flash"      # profundo + constructor
    prescore_model: str = "deepseek-flash"  # triaje: ranking 1-100 del universo
    # Capa media: repuntúa los mejores de cada sector. Default si el interruptor no se tocó.
    mid_layer: bool = False
    # Macro con contexto (E) en el prescore de Jev. Default si el interruptor no se tocó.
    jev_macro: bool = False
    # Cartera mecánica de Jev (sombra sin dinero): top N por nota, tope por industria.
    jev_portfolio_n: int = 5
    jev_max_por_industria: int = 2
    # Noticias por empresa (Google News): ventana de días, máximo de titulares y ritmo global.
    noticias_ventana_dias: int = 14
    noticias_max: int = 8
    noticias_rps: float = 4.0
    # A.5.4: el prescore explica en 3-8 palabras qué campo pesó más. Medido el 23-ago (flash/none,
    # mismo ticker/macro): pedirlo cambia la nota de forma consistente y sistemática (+4,24 pts en
    # dos tiradas idénticas) pese a ir DESPUÉS del score en el JSON — contamina justo lo que el
    # diseño asumía que no tocaba. Además, hoy el campo `driver` no se persiste en ningún sitio
    # (se calcula y se tira). APAGADO hasta que se resuelva la contaminación y se decida dónde
    # guardarlo.
    prescore_driver: bool = False           # A.5.4
    # Logprobs del prescore y la capa media en Postgres: solo servían para E[score], aparcado.
    # El histórico vive en DuckDB; encenderlo vuelve a llenar `llm_call_logprob`.
    guardar_logprobs: bool = False
    # Sectores grandes (Financial Services, Consumer Cyclical...) mandaban solo 10 a la capa
    # media: un #11-15 genuinamente bueno no tenía oportunidad de competir en el carril global.
    mid_per_sector: int = 16        # cuántos por sector entran a la capa media
    # Tope duro: sin él, el tamaño de la capa media lo decide un dato externo (sectores que trae
    # yfinance ese día) — protege de un fallo de datos. 300→200: el nuevo precio peak/off-peak
    # de DeepSeek dobló el coste de esta etapa, recorte de gasto puro (menos llamadas caras).
    mid_candidates_cap: int = 300
    # Flash para la decisión de mañana (antes Pro) -- en prueba activa en el observatorio junto
    # con `mid_temperature`/`mid_reasoning_effort`, sin medir el resultado completo todavía.
    mid_model: str = "deepseek-flash"
    # Corte de finalistas al profundo: top-`deep_per_sector` (amplitud) ∪ posiciones ∪ garantizados
    # ∪ watchlist ∪ mayores caps ∪ el resto por score, todo truncado a
    # `deep_finalists_cap`.
    # El carril sectorial vale 2 en ambos casos: con 1, el carril "global" sin tope podía
    # repartir casi todo el profundo a un solo sector con tailwind fuerte del momento.
    deep_per_sector: int = 2                             # top-N por sector (recall de amplitud)
    deep_per_sector_mid: int = 2                         # ídem cuando hubo capa media
    deep_watchlist: int = 5                              # + mejores de la watchlist (continuidad)
    deep_top_caps: int = 10                              # las N mayores caps SIEMPRE al profundo
    # Tope pensado para acotar gasto (coste lineal por llamada), no un límite de calidad. 100→70:
    # mismo recorte que `mid_candidates_cap`, por el nuevo precio peak/off-peak de DeepSeek.
    deep_finalists_cap: int = 100                          # tope DURO de finalistas (coste V4-Pro)
    # Paper (Exhibit 1): "Selection of top 10 companies based on the scores" -- 10→15 el 1-sep
    # (se probó subir la cartera a 7 a la vez; se revirtió a 5 el mismo día, pero 15 candidatos
    # para 5 huecos se queda: más margen real de elección para el constructor que los 10 de antes).
    select_count: int = 15                               # nombres al constructor
    # Van al análisis aunque no pasen los filtros técnicos.
    always_deep_tickers: list[str] = ["BTC-USD"]
    # Solo con `llm_provider="openrouter"` (pruebas locales); con "deepseek" el prescore es 1
    # llamada/ticker, fiel al paper — proveedor propio + concurrencia + caché lo hacen asumible.
    prescore_batch_size: int = 20

    # Guardarraíles del sleeve. Cartera de TAMAÑO FIJO (paper 15 assets → aquí 5). Se probó 7
    # el 1-sep un rato; revertido el mismo día, no convenció.
    max_position_pct: float = 35.0  # % máximo por posición
    max_positions: int = 5          # nº de posiciones de la cartera (FIJO: min = max = 5)
    min_positions: int = 5          # = max_positions → cartera de EXACTAMENTE 5 nombres
    fully_invested: bool = True     # True = sin caja: los pesos se normalizan a 100% (método paper)

    # Universo + muestreo del escaneo.
    universe_market_cap_min: float = 0                   # SIN suelo de cap: todo el mercado US
    universe_market_cap_max: float = 10_000_000_000_000
    # Liquidez en DÓLARES negociados/día (no en acciones): contar acciones castiga a los caros.
    universe_min_dollar_volume: float = 6_000_000
    # Tope duro por dinero negociado: sin él, el tamaño del universo (y el coste del pre-score,
    # 1 llamada/nombre) queda al azar de lo movida que estuviera la sesión de la foto.
    universe_max_names: int = 3_000
    # sin suelo real hoy -- liquidez ya filtra lo ilíquido
    universe_min_price: float = 0
    # Universo alternativo del modal de simulación: top N por market cap USD del universo
    # global, filtrado a mercados operables en IBKR (ver `universe_global.top_market_cap_usd`).
    global_topcap_size: int = 3_000
    # mensual: pre-score TODO el universo (cobertura total, ~15 min)
    scan_full_universe: bool = True
    # semanal: ventana rotatoria (teje el universo en varias semanas)
    scan_sample_size: int = 750
    leaderboard_size: int = 20      # cuántos muestra el panel además de la cartera
    # 0 = SIN suelo (fiel al paper: entra por score, sin nota mínima)
    min_buy_score: int = 0

    # Watchlist relacional — memoria de scores altos: entran siempre al escaneo y sus mejores
    # pasan al análisis profundo (continuidad entre escaneos).
    watchlist_entry_score: int = 80  # entra si score PROFUNDO >= (solo guarda scores profundos)
    watchlist_evict_score: int = 70  # sale si al re-analizar cae por debajo de
    watchlist_max: int = 50          # tope de nombres (protege la exploración random)
    watchlist_stale_days: int = 28   # caduca si no vuelve a puntuar alto en N días

    # Retención de EE. UU. sobre dividendos con el W-8BEN: el dinero real (libro real, posiciones
    # de Omega) los cobra netos; el sombra, la liga y el S&P de referencia, brutos.
    retencion_dividendos: float = 0.15

    # Comisión SIMULADA (tarifa IBKR): solo la cobran sombra y real-en-dry-run — con bróker en
    # vivo se apunta la de IBKR real. Sin ella la curva mediría rentabilidad bruta inobtenible.
    commission_per_share: float = 0.005   # $/acción
    commission_min: float = 1.0           # suelo por orden
    commission_max_pct: float = 1.0       # techo: % del importe de la orden

    # Ejecución en la cuenta REAL. DRY_RUN por defecto: simula el fill, no envía órdenes.
    # NADA se ejecuta sin la aprobación explícita del usuario (Sí/No) — ni en dry-run.
    dry_run: bool = True
    approval_expiry_days: int = 3   # una propuesta sin decidir caduca (datos rancios)
    # "Límite ejecutable": entra ya al precio actual pero nunca peor que ref±buffer (protege de
    # huecos/malos prints). 0.0 = límite estricto al ref.
    limit_buffer_pct: float = 0.2
    # Al aprobar en vivo, cuánto se sondea el estado de la orden límite en IBKR esperando el fill
    # antes de dejarla como 'working' (se reconcilia después al refrescar Alpha).
    order_poll_seconds: int = 12

    # IBKR Web API OAuth 1.0a headless vía ibind (self-service portal, cuenta individual Pro).
    # Hasta que estén todas rellenas, el broker es DryRunBroker (simulación).
    ibkr_account_id: str = ""
    ibkr_oauth_consumer_key: str = ""              # 9 caracteres A-Z del portal
    ibkr_oauth_access_token: str = ""
    ibkr_oauth_access_token_secret: str = ""
    ibkr_oauth_signature_key_path: str = ""        # private_signature.pem
    ibkr_oauth_encryption_key_path: str = ""       # private_encryption.pem
    ibkr_oauth_dh_prime: str = ""                  # hex del dhparam.pem
    # Cloud (Railway): los .pem no viajan por git — van en BASE64 como env vars y
    # `materialize_pems()` los vuelca a ficheros temporales al arrancar.
    ibkr_pem_signature_b64: str = ""
    ibkr_pem_encryption_b64: str = ""

    # Web Push (VAPID) — notificaciones gratis, sin Firebase ni terceros.
    vapid_public_key: str = ""
    vapid_private_key: str = ""
    vapid_subject: str = "mailto:admin@example.com"  # sobrescribe con tu email vía .env

    # Correo de los avisos por Resend. Sin clave no sale ninguno; el destino lo pone cada cuenta.
    resend_api_key: str = ""
    # Destino de la API de Resend; solo se cambia en un ensayo local con un servidor falso.
    resend_url: str = "https://api.resend.com/emails"
    correo_remitente: str = "Vennett <info@vennett.app>"
    url_publica: str = "https://vennett.app"
    # Clave de IndexNow, pública (se sirve como fichero en frontend/public).
    # Vacía apaga los avisos.
    indexnow_clave: str = "9a99ebf1dbda43628328bdb9e66d32bb"
    # Clave con la que el servicio del agente deja avisos del admin; vacía apaga la ruta.
    agente_clave_servicio: str = ""
    # Conexión de solo lectura a la base del agente (rol `vennett_lectura`): de ella sale la cartera
    # con la que juega la casa Alpha. Vacía, Alpha juega en caja y la jornada lo avisa.
    agente_lectura_url: str = ""

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def llm_api_key_present(self) -> bool:
        """La key del proveedor CONFIGURADO, no ambas — evita exigir OPENROUTER_API_KEY cuando
        el circuito real es DeepSeek directo."""
        if self.llm_provider == "openrouter":
            return bool(self.openrouter_api_key)
        return bool(self.deepseek_api_key)


settings = Settings()
