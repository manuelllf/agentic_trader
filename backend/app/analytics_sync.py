"""Sincroniza TODAS las tablas de Postgres a un fichero DuckDB persistente — columnar de
verdad (datos en disco en formato propio, comprimidos por columna), no una pasarela en memoria
que vuelve a pedirle todo a Postgres en cada consulta.

La lista de tablas se descubre en caliente contra `information_schema.tables` (esquema
`public`) en vez de mantenerse a mano — cualquier tabla nueva del esquema aparece sola en la
siguiente sincronización, sin tocar este fichero. `CREATE OR REPLACE TABLE ... AS SELECT * FROM
pg....` es un reemplazo atómico por tabla: si el proceso muere a mitad, la tabla vieja se queda
tal cual, nunca a medias.

El fichero vive en `settings.duckdb_path` — en Railway, el mismo volumen `/data` que ya usaba
el SQLite de la memoria vectorial (variable `DUCKDB_PATH=/data/analytics.duckdb`, mismo patrón
que `MEMORY_DB_PATH`).
"""

from __future__ import annotations

import logging
import os

from app.config import settings
from app.recursos import hilos_calculo

logger = logging.getLogger(__name__)

# Sin copia en DuckDB. `precio_cierre` pasa de unos 6.000 a unos 255.000 filas (10 años de 100
# empresas, SPY y EUR/USD para la calculadora de activos): copiarla entera cada día serían unos
# 25 a 34 MB diarios (0,75 a 1 GB al mes) de un plan con 5,5 GB. Nada de `/analytics/*` la lee y
# no tiene `id` para un delta; quien la necesite la consulta en Postgres. La copia vieja se borra
# para que nadie lea una tabla que ya no se refresca.
_SIN_COPIA = frozenset({"precio_cierre"})

# Tablas de esquema 'public' que se saltan del reemplazo diario genérico (`CREATE OR REPLACE
# TABLE ... SELECT *`), no por accidente:
_EXCLUIDAS = {
    *_SIN_COPIA,
    # `memories.text` ya no lleva vector propio (se movió a `memory_chunks`, ver
    # `memory/store.py`) — se queda excluida igual: sin ANN aquí, nada la consulta en DuckDB.
    "memories",
    # `embedding` (pgvector) llega como VARCHAR con el texto crudo del vector — no hay ANN
    # aquí, la búsqueda real sigue viviendo en Postgres. Mismo motivo que `memories`: duplicar
    # miles de vectores de texto cada día es peso sin ningún consultante real hoy.
    "memory_chunks",
    # Append-only, grandes y NUNCA leídas por `/analytics/*` (comprobado en
    # `analytics_explorer.py`) -- el reemplazo diario las retransmitía ENTERAS cada día:
    # detectado 5-sep-2026 tras un aviso de Supabase por bandwidth, ~710 MB/día (~21 GB/mes)
    # contra un free tier de 5.5 GB. Del 9-sep-2026 en adelante se sincronizan por delta
    # (`_INCREMENTALES` de abajo) en vez de excluirse del todo.
    "llm_call_logprob",
    "llm_call",
    # Las copias de DuckDB son ya el único sitio con el histórico podado: si la tabla siguiera en
    # Postgres, el reemplazo diario las pisaría con menos filas.
    "fundamentals_snapshot_metric",
    "fundamentals_snapshot_news",
}

# Columnas que el reemplazo diario NO trae de Postgres (pesan y crecen sin parar): su histórico
# se archiva por delta en `fundamentals_snapshot_datos` (`_INCREMENTALES`).
_SELECT_REEMPLAZO = {
    "fundamentals_snapshot": "* exclude (metricas, titulares)",
}

# Tablas que se archivan por DELTA (nunca `CREATE OR REPLACE`, eso fue el bug de bandwidth del
# 5-sep) -- se acumulan en DuckDB para siempre aunque Postgres las pode o las borre. Primera
# vez que corre (tabla aún no existe en este fichero DuckDB): pull completo, fija la marca de
# agua en el `id` máximo. Siguientes veces: solo `id > marca_de_agua`, insertado sin más.
#
# Formato: {nombre_en_duckdb: (fuente_en_postgres, columna_id)}. La fuente es una tabla o una
# subconsulta entre paréntesis con alias (`(select ...) as d`).
#
# La poda del 9-sep-2026 (ver docs/momentum-sala-real-x.md -- no, esto es del ranker:
# `fundamentals_snapshot` guardaba el dataset global/HuggingFace entero sin que `foto_reciente`
# (TTL=12h) ni el escaneo real -- solo mira las ~3.310 de NASDAQ -- lo consultasen nunca; y
# `scan_audit`/`scan_runs` guardaban cada escaneo de PRUEBA (`decide=false`) igual que uno real)
# pasó primero por un esquema `archivo` en Postgres como copia de seguridad puente, y una vez
# este mismo sync confirmó el pull 1:1 a DuckDB (mismos conteos), ese esquema se borró del todo
# -- las 5 entradas `..._archivo` ya no existen como fuente y se retiraron de aquí. DuckDB es
# ahora el único sitio donde vive ese histórico.
_INCREMENTALES: dict[str, tuple[str, str]] = {
    "fundamentals_snapshot_datos": (
        "(select id, metricas, titulares from pg.fundamentals_snapshot "
        "where metricas is not null or titulares is not null) as d", "id"),
    "llm_call": ("pg.llm_call", "id"),
    "llm_call_logprob": ("pg.llm_call_logprob", "id"),
}


def _pg_dsn(database_url: str) -> str:
    return database_url.replace("postgresql+psycopg://", "postgresql://")


def default_path() -> str:
    return settings.duckdb_path


def _tablas_publicas(con, url: str) -> list[str]:  # noqa: ANN001
    con.execute(f"attach '{_pg_dsn(url)}' as pg_meta (type postgres, read_only)")
    try:
        filas = con.execute(
            "select table_name from pg_meta.information_schema.tables "
            "where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name"
        ).fetchall()
    finally:
        con.execute("detach pg_meta")
    return [t for (t,) in filas if t not in _EXCLUIDAS]


def _tablas_existentes_duckdb(con) -> set[str]:  # noqa: ANN001
    """Tablas que YA existen en el fichero DuckDB local -- filtra por `current_database()`
    (el catálogo local, no el `pg` adjuntado) para no confundirse si algo dentro de Postgres
    tuviera un esquema también llamado 'main' (los adjuntados por `TYPE postgres` no lo tienen
    -- exponen los esquemas reales de Postgres -- pero un mock/test con `ATTACH ':memory:'`
    sí, y es gratis blindarse)."""
    filas = con.execute(
        "select table_name from duckdb_tables() where database_name = current_database()"
    ).fetchall()
    return {t for (t,) in filas}


def _quitar_copias_sin_refresco(con) -> None:  # noqa: ANN001
    for tabla in sorted(_SIN_COPIA):
        con.execute(f"drop table if exists {tabla}")


def _alinear_columnas(con, tabla: str, fuente: str) -> list[str]:  # noqa: ANN001
    """Las columnas de `fuente`, añadiendo a la tabla archivada las que le falten. Las filas ya
    archivadas quedan con esa columna vacía."""
    fuente_cols = con.execute(f"describe select * from {fuente}").fetchall()
    destino = {c for (c,) in con.execute(
        "select column_name from duckdb_columns() "
        "where table_name = ? and database_name = current_database()", [tabla]).fetchall()}
    for nombre, tipo, *_ in fuente_cols:
        if nombre not in destino:
            con.execute(f'alter table {tabla} add column "{nombre}" {tipo}')
    return [f'"{nombre}"' for nombre, *_ in fuente_cols]


# Marcas de auditoría que delatan un cambio en sitio (preferidas en este orden para la huella).
_MARCAS_HUELLA = ("actualizado_en", "actualizado_at", "updated_at", "modificado_en")

# `fundamentals_snapshot.market_cap_usd` la reescribe cada noche el trabajo fx sin filas nuevas:
# su huella no mira el contenido (eso recopiaría la tabla entera a diario) y la columna se
# refresca aparte solo para los últimos 35 días, la misma ventana que recalcula fx.
_TABLA_CAPITALIZACION = "fundamentals_snapshot"
_VENTANA_CAPITALIZACION_DIAS = 35


def _expresion_huella(columnas, tabla: str = "", *, servidor: bool = True) -> str:  # noqa: ANN001
    """Huella SQL de una sola fila: conteo, altas, marca y, en el servidor, el ctid."""
    partes = ["count(*)::varchar"]
    if "id" in columnas:
        partes.append("coalesce(max(id), 0)::varchar")
    marca = next((c for c in _MARCAS_HUELLA if c in columnas), None)
    if marca:
        partes.append(f"coalesce(max({marca})::varchar, '')")
    if servidor and tabla != _TABLA_CAPITALIZACION:
        # El ctid solo existe dentro de Postgres (DuckDB no lo ve en tablas adjuntas): por eso
        # la huella corre allí, vía postgres_query, y viaja una fila en vez de una columna.
        # Delata cualquier UPDATE en sitio aunque el escritor olvide la marca de auditoría.
        partes.append("coalesce(min(ctid)::text, '')")
        partes.append("coalesce(max(ctid)::text, '')")
        if tabla and "id" not in columnas and marca is None:
            # Sin id ni marca el delete+insert puede dejar conteo y ctid iguales: al contenido.
            partes.append(
                f"(select coalesce(md5(string_agg(t::text, ',' order by t::text)), '') "
                f'from public."{tabla}" t)')
    return " || '/' || ".join(partes)


def _columnas_postgres(con, tabla: str) -> list[str] | None:  # noqa: ANN001
    """Columnas según Postgres, en el servidor. None si el alias pg no es Postgres."""
    segura = tabla.replace("'", "''")
    try:
        filas = con.execute(
            "select * from postgres_query('pg', 'select column_name from "
            "information_schema.columns where table_schema = ''public'' "
            f"and table_name = ''{segura}'' order by ordinal_position')").fetchall()
    except Exception:  # noqa: BLE001 -- el alias de las pruebas locales no es Postgres
        return None
    return [f[0] for f in filas] or None


def _huella(con, tabla: str) -> str:  # noqa: ANN001
    """Huella calculada en Postgres; con un DuckDB local como pg (pruebas), en local sin ctid."""
    columnas = _columnas_postgres(con, tabla)
    if columnas is not None:
        expr = _expresion_huella(set(columnas), tabla)
        consulta = f'select {expr} from public."{tabla}"'
        segura = consulta.replace("'", "''")
        valor = con.execute(f"select * from postgres_query('pg', '{segura}')").fetchone()[0]
        return f"{valor}|{','.join(columnas)}"
    columnas = [c[0] for c in con.execute(f"describe select * from pg.{tabla}").fetchall()]
    expr = _expresion_huella(set(columnas), tabla, servidor=False)
    valor = con.execute(f"select {expr} from pg.{tabla}").fetchone()[0]
    return f"{valor}|{','.join(columnas)}"


def _refrescar_capitalizacion(con, tabla: str = _TABLA_CAPITALIZACION) -> None:  # noqa: ANN001
    """Solo (id, market_cap_usd) de los últimos 35 días: la columna que fx reescribe a diario."""
    try:
        con.execute(
            f"create or replace table _cap_refresh as select id, market_cap_usd from pg.{tabla} "
            f"where captured_at >= current_timestamp - interval "
            f"{_VENTANA_CAPITALIZACION_DIAS} days")
        con.execute(
            f"update {tabla} f set market_cap_usd = r.market_cap_usd from _cap_refresh r "
            "where f.id = r.id and f.market_cap_usd is distinct from r.market_cap_usd")
    finally:
        con.execute("drop table if exists _cap_refresh")


def _sync_reemplazo(con, tablas: list[str]) -> dict[str, int]:  # noqa: ANN001
    """Reemplazo diario saltando las tablas cuya huella no cambió desde la última copia.

    Una tabla cuya huella no se puede calcular se copia entera y no tumba al resto."""
    con.execute(
        "create table if not exists _sync_huella (tabla varchar primary key, huella varchar)")
    existentes = _tablas_existentes_duckdb(con)
    guardadas = {t: h for t, h in con.execute("select tabla, huella from _sync_huella").fetchall()}
    counts: dict[str, int] = {}
    for tabla in tablas:
        try:
            huella = _huella(con, tabla)
        except Exception:  # noqa: BLE001 -- sin huella se copia la tabla, no se aborta el sync
            logger.warning("Huella de %s falló: se copia la tabla entera", tabla, exc_info=True)
            huella = None
        if huella is not None and tabla in existentes and guardadas.get(tabla) == huella:
            counts[tabla] = con.execute(f"select count(*) from {tabla}").fetchone()[0]
            if tabla == _TABLA_CAPITALIZACION:
                _refrescar_capitalizacion(con)
            continue
        columnas = _SELECT_REEMPLAZO.get(tabla, "*")
        con.execute(f"create or replace table {tabla} as select {columnas} from pg.{tabla}")
        counts[tabla] = con.execute(f"select count(*) from {tabla}").fetchone()[0]
        if huella is None:
            con.execute("delete from _sync_huella where tabla = ?", [tabla])
        else:
            con.execute(
                "insert into _sync_huella (tabla, huella) values (?, ?) "
                "on conflict (tabla) do update set huella = excluded.huella", [tabla, huella])
    return counts


def _sync_incremental(con, existentes: set[str]) -> dict[str, int]:  # noqa: ANN001
    """Archiva por delta las tablas de `_INCREMENTALES`. Ver docstring del diccionario."""
    con.execute(
        "create table if not exists _sync_watermark (tabla varchar primary key, ultimo_id bigint)"
    )
    counts: dict[str, int] = {}
    for tabla, (fuente, columna_id) in _INCREMENTALES.items():
        if tabla not in existentes:
            con.execute(f"create table {tabla} as select * from {fuente}")
        else:
            fila = con.execute(
                "select ultimo_id from _sync_watermark where tabla = ?", [tabla]
            ).fetchone()
            ultimo_id = fila[0] if fila else 0
            columnas = ", ".join(_alinear_columnas(con, tabla, fuente))
            con.execute(
                f"insert into {tabla} ({columnas}) select {columnas} from {fuente} "
                f"where {columna_id} > {ultimo_id}"
            )
        nuevo_max = con.execute(
            f"select coalesce(max({columna_id}), 0) from {tabla}"
        ).fetchone()[0]
        con.execute(
            "insert into _sync_watermark (tabla, ultimo_id) values (?, ?) "
            "on conflict (tabla) do update set ultimo_id = excluded.ultimo_id",
            [tabla, nuevo_max],
        )
        counts[tabla] = con.execute(f"select count(*) from {tabla}").fetchone()[0]
    return counts


def sync(path: str | None = None) -> dict[str, int]:
    """Reconstruye las tablas normales que cambiaron (huella) y sincroniza por delta las de
    `_INCREMENTALES`. Devuelve nº de filas por tabla (en las incrementales, el total
    acumulado, no el delta)."""
    import duckdb

    url = settings.database_url
    if not url.startswith(("postgresql", "postgres")):
        raise RuntimeError("La sincronización requiere DATABASE_URL de Postgres (no SQLite).")
    db_path = path or default_path()
    os.makedirs(os.path.dirname(db_path) or ".", exist_ok=True)

    con = duckdb.connect(db_path)
    try:
        con.execute(f"set threads = {hilos_calculo()}")
        _quitar_copias_sin_refresco(con)
        con.execute("install postgres; load postgres;")
        tablas = _tablas_publicas(con, url)
        con.execute(f"attach '{_pg_dsn(url)}' as pg (type postgres, read_only)")
        counts = _sync_reemplazo(con, tablas)
        existentes = _tablas_existentes_duckdb(con)
        counts.update(_sync_incremental(con, existentes))
        con.execute("detach pg")
        logger.info("Analítica DuckDB sincronizada (%s, %d + %d tablas): %s",
                    db_path, len(tablas), len(_INCREMENTALES), counts)
        return counts
    finally:
        con.close()
