"""Archivo incremental de `fundamentals_snapshot_datos` y reemplazo diario sin las columnas pesadas.

Postgres se simula con un segundo fichero DuckDB adjuntado como `pg`: la sintaxis de las fuentes
(`pg.tabla`, subconsulta con alias) es la misma que con la extensión de Postgres."""

from __future__ import annotations

import os

import pytest

from app import analytics_sync as sync_mod

# `duckdb` es un extra (`analytics`), no una dependencia base: sin él, todo el fichero se salta.
duckdb = pytest.importorskip("duckdb")


@pytest.fixture
def con(tmp_path):
    c = duckdb.connect(str(tmp_path / "analytics.duckdb"))
    c.execute(f"attach '{tmp_path / 'pg.duckdb'}' as pg")
    c.execute("create table pg.fundamentals_snapshot (id bigint, ticker varchar, "
              "metricas json, titulares varchar[])")
    yield c
    c.close()


def _insertar(con, filas) -> None:  # noqa: ANN001
    for i, ticker, metricas, titulares in filas:
        con.execute("insert into pg.fundamentals_snapshot values (?, ?, ?, ?)",
                    [i, ticker, metricas, titulares])


def test_no_quedan_las_tablas_viejas_en_la_sincronizacion() -> None:
    assert "fundamentals_snapshot_metric" not in sync_mod._INCREMENTALES
    assert "fundamentals_snapshot_news" not in sync_mod._INCREMENTALES
    # Siguen excluidas del reemplazo diario: sus copias en DuckDB no se pueden pisar nunca.
    assert "fundamentals_snapshot_metric" in sync_mod._EXCLUIDAS
    assert "fundamentals_snapshot_news" in sync_mod._EXCLUIDAS
    assert "fundamentals_snapshot_datos" in sync_mod._INCREMENTALES


def test_precio_cierre_no_se_copia_entera_cada_dia() -> None:
    # 255.000 filas con 10 años del catálogo: copiarla cada día son unos 25 a 34 MB diarios.
    assert "precio_cierre" in sync_mod._SIN_COPIA
    assert sync_mod._SIN_COPIA <= sync_mod._EXCLUIDAS
    assert "precio_cierre" not in sync_mod._INCREMENTALES


def test_la_copia_vieja_de_precio_cierre_se_borra_y_el_resto_se_deja(con) -> None:  # noqa: ANN001
    con.execute("create table precio_cierre (ticker varchar, dia date)")
    con.execute("create table memories (id bigint)")
    sync_mod._quitar_copias_sin_refresco(con)
    sync_mod._quitar_copias_sin_refresco(con)       # sin copia que borrar tampoco falla
    assert sync_mod._tablas_existentes_duckdb(con) == {"memories"}


def test_archivo_incremental_de_metricas_y_titulares(con, monkeypatch) -> None:
    monkeypatch.setattr(sync_mod, "_INCREMENTALES", {
        "fundamentals_snapshot_datos": sync_mod._INCREMENTALES["fundamentals_snapshot_datos"]})
    _insertar(con, [(1, "AAA", '{"beta": 1.1}', ["uno", "dos"]),
                    (2, "BBB", None, None),                 # sin datos: no se archiva
                    (3, "CCC", None, ["solo titulares"])])

    counts = sync_mod._sync_incremental(con, sync_mod._tablas_existentes_duckdb(con))
    assert counts == {"fundamentals_snapshot_datos": 2}
    assert con.execute("select id from fundamentals_snapshot_datos order by id").fetchall() == [
        (1,), (3,)]

    # Segunda pasada: solo entra lo nuevo, y lo ya archivado no se toca aunque Postgres lo pode.
    con.execute("update pg.fundamentals_snapshot set metricas = null, titulares = null "
                "where id = 1")
    _insertar(con, [(4, "DDD", '{"beta": 0.9}', None)])
    counts = sync_mod._sync_incremental(con, sync_mod._tablas_existentes_duckdb(con))
    assert counts == {"fundamentals_snapshot_datos": 3}
    assert con.execute("select id, titulares from fundamentals_snapshot_datos where id = 1"
                       ).fetchone() == (1, ["uno", "dos"])
    assert con.execute("select ultimo_id from _sync_watermark").fetchone() == (4,)


def test_una_columna_nueva_en_postgres_no_rompe_el_archivo_incremental(con, monkeypatch) -> None:
    # Una columna nueva en Postgres no puede romper el `insert` sobre la tabla ya archivada.
    monkeypatch.setattr(sync_mod, "_INCREMENTALES", {"logprob": ("pg.logprob", "id")})
    con.execute("create table pg.logprob (id bigint, token varchar)")
    con.execute("insert into pg.logprob values (1, 'a'), (2, 'b')")
    sync_mod._sync_incremental(con, sync_mod._tablas_existentes_duckdb(con))

    con.execute("alter table pg.logprob add column created_at varchar")
    con.execute("insert into pg.logprob values (3, 'c', '2026-09-29')")
    counts = sync_mod._sync_incremental(con, sync_mod._tablas_existentes_duckdb(con))

    assert counts == {"logprob": 3}
    # Lo archivado antes queda como estaba (columna nueva vacía) y lo nuevo trae su valor.
    assert con.execute("select id, token, created_at from logprob order by id").fetchall() == [
        (1, "a", None), (2, "b", None), (3, "c", "2026-09-29")]


def test_la_huella_usa_id_marca_y_ctid_en_el_servidor() -> None:
    # En el servidor (postgres_query) el ctid SÍ existe y cambia con cada UPDATE en sitio:
    # delata cambios que ni el conteo ni la marca ven (p. ej. momentum_gate_llamadas).
    expr = sync_mod._expresion_huella({"id", "valor"})
    assert "count(*)" in expr and "max(id)" in expr
    assert "min(ctid)" in expr and "max(ctid)" in expr
    expr = sync_mod._expresion_huella({"id", "actualizado_en"})
    assert "max(actualizado_en)" in expr and "max(ctid)" in expr
    # Sin id ni marca (ibkr_exchange): el contenido entero, también en el servidor.
    expr = sync_mod._expresion_huella({"ticker", "valor"}, "ibkr_exchange")
    assert "max(ctid)" in expr and "md5" in expr and "max(id)" not in expr
    # fundamentals_snapshot deja fuera el ctid: su market_cap_usd se reescribe a diario (fx)
    # y refrescarlo va aparte, sin recopiar la tabla entera.
    expr = sync_mod._expresion_huella({"id", "market_cap_usd"}, "fundamentals_snapshot")
    assert "count(*)" in expr and "max(id)" in expr
    assert "ctid" not in expr and "md5" not in expr


def test_el_reemplazo_salta_las_tablas_sin_cambios_y_recopia_si_cambian(con) -> None:  # noqa: ANN001
    con.execute("create table pg.tabla_prueba (id bigint, valor varchar)")
    con.execute("insert into pg.tabla_prueba values (1, 'viejo')")
    counts = sync_mod._sync_reemplazo(con, ["tabla_prueba"])
    assert counts == {"tabla_prueba": 1}
    assert con.execute("select valor from tabla_prueba").fetchone() == ("viejo",)
    # Cambio en sitio sin filas nuevas: la huella no cambia y no se vuelve a descargar.
    con.execute("update pg.tabla_prueba set valor = 'nuevo' where id = 1")
    counts = sync_mod._sync_reemplazo(con, ["tabla_prueba"])
    assert counts == {"tabla_prueba": 1}
    assert con.execute("select valor from tabla_prueba").fetchone() == ("viejo",)
    # Con una fila nueva la huella cambia: se recopia entera y llega el cambio en sitio.
    con.execute("insert into pg.tabla_prueba values (2, 'dos')")
    counts = sync_mod._sync_reemplazo(con, ["tabla_prueba"])
    assert counts == {"tabla_prueba": 2}
    assert con.execute("select id, valor from tabla_prueba order by id").fetchall() == [
        (1, "nuevo"), (2, "dos")]


def test_si_la_huella_falla_se_copia_esa_tabla_y_el_resto_sigue(con, monkeypatch) -> None:  # noqa: ANN001
    con.execute("create table pg.tabla_mala (id bigint, valor varchar)")
    con.execute("create table pg.tabla_buena (id bigint, valor varchar)")
    con.execute("insert into pg.tabla_mala values (1, 'viejo')")
    con.execute("insert into pg.tabla_buena values (1, 'viejo')")
    real = sync_mod._huella

    def huella_que_falla(c, tabla):  # noqa: ANN001, ANN202
        if tabla == "tabla_mala":
            raise RuntimeError("sin huella")
        return real(c, tabla)

    monkeypatch.setattr(sync_mod, "_huella", huella_que_falla)
    counts = sync_mod._sync_reemplazo(con, ["tabla_mala", "tabla_buena"])
    assert counts == {"tabla_mala": 1, "tabla_buena": 1}
    # La mala se vuelve a copiar (ve el cambio) y la buena se salta (conserva lo local).
    con.execute("update pg.tabla_mala set valor = 'nuevo' where id = 1")
    con.execute("update tabla_buena set valor = 'local' where id = 1")
    counts = sync_mod._sync_reemplazo(con, ["tabla_mala", "tabla_buena"])
    assert counts == {"tabla_mala": 1, "tabla_buena": 1}
    assert con.execute("select valor from tabla_mala").fetchone() == ("nuevo",)
    assert con.execute("select valor from tabla_buena").fetchone() == ("local",)


def test_el_refresco_de_capitalizacion_solo_toca_35_dias_y_solo_esa_columna(con) -> None:  # noqa: ANN001
    con.execute("create table pg.foto_cap (id bigint, captured_at timestamptz, "
                "market_cap_usd double, price double)")
    con.execute("insert into pg.foto_cap values (1, now(), 100.0, 10.0), "
                "(2, now() - interval 60 days, 200.0, 20.0)")
    con.execute("create table foto_cap as select * from pg.foto_cap")
    con.execute("update pg.foto_cap set market_cap_usd = 111.0 where id = 1")
    con.execute("update pg.foto_cap set market_cap_usd = 222.0 where id = 2")
    con.execute("update foto_cap set price = -5.0 where id = 1")  # lo local ajeno se conserva
    sync_mod._refrescar_capitalizacion(con, "foto_cap")
    assert con.execute(
        "select id, market_cap_usd, price from foto_cap order by id").fetchall() == [
        (1, 111.0, -5.0), (2, 200.0, 20.0)]


def test_reemplazo_diario_deja_fuera_metricas_y_titulares(con) -> None:
    _insertar(con, [(1, "AAA", '{"beta": 1.1}', ["uno"])])
    columnas = sync_mod._SELECT_REEMPLAZO["fundamentals_snapshot"]
    con.execute(f"create or replace table fundamentals_snapshot as select {columnas} "
                "from pg.fundamentals_snapshot")
    cols = [c for (c,) in con.execute(
        "select column_name from duckdb_columns() where table_name = 'fundamentals_snapshot' "
        "and database_name = current_database() order by column_index").fetchall()]
    assert cols == ["id", "ticker"]


# ---- sync() real contra un Postgres desechable (prelude_ci.sql + esquema_ci.sql) -----------------

_URL_REAL = (os.environ.get("ANALYTICS_TEST_DATABASE_URL")
             or os.environ.get("LIGA_TEST_DATABASE_URL"))
real_pg = pytest.mark.skipif(
    not _URL_REAL,
    reason="sin ANALYTICS_TEST_DATABASE_URL ni LIGA_TEST_DATABASE_URL no hay Postgres desechable")


@real_pg
def test_sync_real_copia_todas_las_tablas_y_la_segunda_salta_sin_cambios(
        tmp_path, monkeypatch) -> None:  # noqa: ANN001
    psycopg = pytest.importorskip("psycopg")
    monkeypatch.setattr(sync_mod.settings, "database_url", _URL_REAL)
    ruta = str(tmp_path / "real.duckdb")
    with psycopg.connect(_URL_REAL, autocommit=True) as cx:
        cx.execute("insert into public.ibkr_exchange values ('FIXX', 'Fix Exchange') "
                   "on conflict do nothing")
        # ibkr_exchange no tiene ni id ni marca: es la tabla que tumbaba el sync con ctid.
        counts = sync_mod.sync(ruta)
        esperado = {r[0] for r in cx.execute(
            "select table_name from information_schema.tables "
            "where table_schema = 'public' and table_type = 'BASE TABLE'").fetchall()}
        assert set(counts) >= esperado - sync_mod._EXCLUIDAS
        for tabla in esperado - sync_mod._EXCLUIDAS:
            real = cx.execute(f'select count(*) from public."{tabla}"').fetchone()[0]
            assert counts[tabla] == real, tabla
        # Segunda pasada sin cambios en Postgres: lo mutado en local se conserva (no recopia).
        con = duckdb.connect(ruta)
        con.execute("update ibkr_exchange set name = 'LOCAL' where exchange = 'FIXX'")
        con.close()
        counts = sync_mod.sync(ruta)
        con = duckdb.connect(ruta)
        assert con.execute(
            "select name from ibkr_exchange where exchange = 'FIXX'").fetchone() == ("LOCAL",)
        # Y con un cambio en Postgres, la tabla sí se recopia entera.
        con.close()
        cx.execute("update public.ibkr_exchange set name = 'Fix 2' where exchange = 'FIXX'")
        sync_mod.sync(ruta)
        con = duckdb.connect(ruta)
        assert con.execute(
            "select name from ibkr_exchange where exchange = 'FIXX'").fetchone() == ("Fix 2",)
        con.close()
        cx.execute("delete from public.ibkr_exchange where exchange = 'FIXX'")


@real_pg
def test_sync_real_refresca_market_cap_usd_reciente_sin_recopiar(tmp_path, monkeypatch) -> None:  # noqa: ANN001
    psycopg = pytest.importorskip("psycopg")
    monkeypatch.setattr(sync_mod.settings, "database_url", _URL_REAL)
    ruta = str(tmp_path / "cap.duckdb")
    with psycopg.connect(_URL_REAL, autocommit=True) as cx:
        cx.execute("delete from public.fundamentals_snapshot where ticker = 'FIXCAP'")
        recientes = cx.execute(
            "insert into public.fundamentals_snapshot (ticker, captured_at, market_cap, "
            "market_cap_usd, price) values ('FIXCAP', now(), 1000, 100, 10) returning id"
        ).fetchone()[0]
        viejos = cx.execute(
            "insert into public.fundamentals_snapshot (ticker, captured_at, market_cap, "
            "market_cap_usd, price) values ('FIXCAP', now() - interval '60 days', 2000, 200, 20) "
            "returning id").fetchone()[0]
        try:
            sync_mod.sync(ruta)
            # El trabajo de fx reescribe market_cap_usd sin filas nuevas: no mueve la huella.
            cx.execute("update public.fundamentals_snapshot set market_cap_usd = 111 "
                       f"where id = {int(recientes)}")
            cx.execute("update public.fundamentals_snapshot set market_cap_usd = 222 "
                       f"where id = {int(viejos)}")
            con = duckdb.connect(ruta)
            con.execute(f"update fundamentals_snapshot set price = -5 where id = {int(recientes)}")
            con.close()
            sync_mod.sync(ruta)
            con = duckdb.connect(ruta)
            # Reciente: capitalización fresca y el precio local intacto (no hubo recopia).
            assert con.execute(
                "select market_cap_usd, price from fundamentals_snapshot "
                f"where id = {int(recientes)}").fetchone() == (111.0, -5.0)
            # Fuera de la ventana de 35 días no se toca.
            assert con.execute(
                "select market_cap_usd from fundamentals_snapshot "
                f"where id = {int(viejos)}").fetchone() == (200.0,)
            con.close()
        finally:
            cx.execute("delete from public.fundamentals_snapshot where ticker = 'FIXCAP'")
