"""La ventana de cambios sin repetir viajes: mismos dicts que antes y conteo de sentencias.

Los valores esperados de `detalles_de` son los que devolvia la version anterior
sobre este mismo mundo (carteras de enero y proxima de febrero ya conocidas).
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import event, text
from sqlalchemy.engine import Engine
from test_entrada_tardia import _formada, _tarde_con_receta
from test_procesos_integracion import (  # noqa: F401
    CORTE_ENERO,
    URL,
    _asegurar_foto_del_dia_base,
    _dueno,
    _receta_con,
    fabrica,
    mercado,
    mundo,
)

from app.liga import cambios, estrategias
from app.liga.models import Jornada
from app.liga.procesos import comun, datos, formar, foto

pytestmark = pytest.mark.skipif(
    not URL, reason="Sin BD de pruebas de la liga (LIGA_TEST_DATABASE_URL)")

VENTANA = datetime(2027, 1, 3, 12, tzinfo=UTC)
ABIERTA = datetime(2027, 1, 4, 14, 5, tzinfo=UTC)


def _contar(fabrica):  # noqa: ANN001, ANN202, F811
    """Envuelve la fabrica contando sesiones; el contador de sentencias va aparte."""
    sesiones = 0

    def fabrica_contada():  # noqa: ANN202
        nonlocal sesiones
        sesiones += 1
        return fabrica()

    return fabrica_contada, lambda: sesiones


class _ConteoSentencias:
    """Cuenta sentencias SQL reales (sin el marco SAVEPOINT de la fabrica de pruebas)."""

    def __init__(self) -> None:
        self.sentencias: list[str] = []

    def __enter__(self):  # noqa: ANN202
        def contar(_conn, _cur, statement, _params, _ctx, _many) -> None:  # noqa: ANN001
            una = statement.strip().upper()
            if not una.startswith(("SAVEPOINT", "RELEASE", "ROLLBACK")):
                self.sentencias.append(statement)

        self._contar = contar
        event.listen(Engine, "before_cursor_execute", contar)
        return self

    def __exit__(self, *_exc) -> None:  # noqa: ANN001
        event.remove(Engine, "before_cursor_execute", self._contar)


def _preparar(fabrica, mercado, mundo):  # noqa: ANN001, ANN202, F811
    """Enero formado, febrero con escaneo nuevo, ZQA quitada en la ventana y su
    nombre de enero sustituido por un codigo sin letras (999)."""
    uid = _dueno(fabrica, mundo["reglas"])
    with comun.sesion(fabrica) as db:
        v_formando = cambios.ventana_de(
            db, mundo["mantener"], CORTE_ENERO + timedelta(minutes=5))
    ene = _formada(fabrica, mercado, mundo)
    _asegurar_foto_del_dia_base(fabrica, mundo["febrero"])
    foto.ejecutar(mundo["febrero"], fabrica=fabrica)
    cambios.aplicar(uid, mundo["reglas"], "ZQA", True, fabrica=fabrica, ahora=VENTANA)
    with comun.sesion(fabrica) as db:
        db.execute(text(
            "insert into fundamentals_snapshot (ticker, captured_at, sector, industry, name, "
            "price, market_cap, market_cap_usd, pe_trailing, high_52w, foto_id, metricas) "
            "values ('ZQA', now(), null, null, '999', 50, 1000000000, 1000000000, 15, 60, "
            ":f, '{}')"), {"f": mundo["foto"]})
        db.commit()
    return uid, ene, v_formando


def _pos(ticker: str, peso: str, nombre, sector) -> dict:  # noqa: ANN001, ANN202
    return {"ticker": ticker, "peso": Decimal(peso), "nombre": nombre, "sector": sector,
            "corto": nombre if nombre and any(c.isalpha() for c in nombre) else ticker}


def test_detalles_equivalencia_rica(fabrica, mercado, mundo) -> None:  # noqa: ANN001, F811
    uid, _ene, v_formando = _preparar(fabrica, mercado, mundo)
    assert uid
    assert v_formando.fase == cambios.FASE_FORMANDO
    with comun.sesion(fabrica) as db:
        v_cambios_r = cambios.ventana_de(db, mundo["reglas"], VENTANA)
        v_cambios_p = cambios.ventana_de(db, mundo["pregunta"], VENTANA)
        v_sig_r = cambios.ventana_de(db, mundo["reglas"], ABIERTA)
        v_sig_p = cambios.ventana_de(db, mundo["pregunta"], ABIERTA)
        v_sig_m = cambios.ventana_de(db, mundo["mantener"], ABIERTA)

    en_ventana = cambios.detalles_de([v_formando, v_cambios_r, v_cambios_p], fabrica)
    assert en_ventana[str(mundo["mantener"])] == {
        "cartera": [], "quitadas": [], "quitadas_formacion": [],
        "proxima": None, "motivos": {}}
    assert en_ventana[str(mundo["reglas"])] == {
        "cartera": [
            _pos("ZQB", "20.0000", "Empresa ZQB", "Technology"),
            _pos("ZQC", "20.0000", "Empresa ZQC", "Technology"),
            _pos("ZQD", "20.0000", "Empresa ZQD", "Energy"),
            _pos("ZQE", "20.0000", "Empresa ZQE", "Energy"),
            _pos("ZQF", "20.0000", "Empresa ZQF", "Healthcare"),
        ],
        "quitadas": [{"ticker": "ZQA", "nombre": None, "corto": "ZQA"}],
        "quitadas_formacion": [], "proxima": None, "motivos": {}}
    assert en_ventana[str(mundo["pregunta"])] == {
        "cartera": [
            _pos("ZQA", "34.1191", None, None),
            _pos("ZQB", "33.2351", "Empresa ZQB", "Technology"),
            _pos("ZQC", "32.6458", "Empresa ZQC", "Technology"),
        ],
        "quitadas": [], "quitadas_formacion": [], "proxima": None, "motivos": {}}

    siguiente = cambios.detalles_de([v_sig_r, v_sig_p, v_sig_m], fabrica)
    assert siguiente[str(mundo["reglas"])] == {
        "cartera": [
            _pos("ZQB", "20.0000", "Empresa ZQB", "Technology"),
            _pos("ZQC", "20.0000", "Empresa ZQC", "Technology"),
            _pos("ZQD", "20.0000", "Empresa ZQD", "Energy"),
            _pos("ZQE", "20.0000", "Empresa ZQE", "Energy"),
            _pos("ZQF", "20.0000", "Empresa ZQF", "Healthcare"),
        ],
        "quitadas": [{"ticker": "ZQA", "nombre": None, "corto": "ZQA"}],
        "quitadas_formacion": ["ZQA"],
        "proxima": [
            _pos("ZQB", "20.0000", "Empresa ZQB", "Technology"),
            _pos("ZQD", "20.0000", "Empresa ZQD", "Energy"),
            _pos("ZQE", "20.0000", "Empresa ZQE", "Energy"),
            _pos("ZQF", "20.0000", "Empresa ZQF", "Healthcare"),
            _pos("ZQL", "20.0000", "Empresa ZQL", "Technology"),
        ],
        "motivos": {}}
    assert siguiente[str(mundo["pregunta"])] == {
        "cartera": [
            _pos("ZQA", "34.1191", None, None),
            _pos("ZQB", "33.2351", "Empresa ZQB", "Technology"),
            _pos("ZQC", "32.6458", "Empresa ZQC", "Technology"),
        ],
        "quitadas": [], "quitadas_formacion": [],
        "proxima": [
            _pos("ZQL", "35.0938", "Empresa ZQL", "Technology"),
            _pos("ZQA", "32.8790", "Empresa ZQA", "Technology"),
            _pos("ZQB", "32.0272", "Empresa ZQB", "Technology"),
        ],
        "motivos": {}}
    assert siguiente[str(mundo["mantener"])] == {
        "cartera": [
            _pos("ZQA", "33.3334", None, None),
            _pos("ZQB", "33.3333", "Empresa ZQB", "Technology"),
            _pos("ZQD", "33.3333", "Empresa ZQD", "Energy"),
        ],
        "quitadas": [], "quitadas_formacion": [],
        "proxima": [
            _pos("ZQA", "33.3334", "Empresa ZQA", "Technology"),
            _pos("ZQB", "33.3333", "Empresa ZQB", "Technology"),
            _pos("ZQD", "33.3333", "Empresa ZQD", "Energy"),
        ],
        "motivos": {}}


def test_detalles_motivos_de_las_que_salen(fabrica, mercado, mundo) -> None:  # noqa: ANN001, F811
    uid = _dueno(fabrica, mundo["reglas"])
    ene = _formada(fabrica, mercado, mundo)
    _asegurar_foto_del_dia_base(fabrica, mundo["febrero"])
    foto.ejecutar(mundo["febrero"], fabrica=fabrica)
    eid, rid = _tarde_con_receta(
        fabrica, uid, "Con motivo", reglas=[{"clave": "sin_tabaco", "params": {}}],
        n_empresas=5, max_por_sector=2, estado="jugando", creada="2026-12-01")
    with comun.sesion(fabrica) as db:
        ins_id = db.execute(text(
            "insert into liga.inscripciones (jornada_id, estrategia_id, receta_id, n_pasan, "
            "estado, optaba_premio) values (:j, :e, :r, 1, 'formada', false) returning id"),
            {"j": ene, "e": eid, "r": rid}).scalar()
        db.execute(text(
            "insert into liga.posiciones (inscripcion_id, ticker, peso) "
            "values (:i, 'ZQK', 100)"), {"i": ins_id})
        db.commit()
        v = cambios.ventana_de(db, eid, ABIERTA)
    assert v.fase == cambios.FASE_SIGUIENTE and v.inscripcion_id == ins_id

    detalle = cambios.detalle(v, fabrica)

    assert [p["ticker"] for p in detalle["cartera"]] == ["ZQK"]
    assert [p["ticker"] for p in detalle["proxima"]] == ["ZQA", "ZQD", "ZQE", "ZQF", "ZQL"]
    assert set(detalle["motivos"]) == {"ZQK"}
    assert all(isinstance(m, str) and m for m in detalle["motivos"].values())


def test_conteo_de_sentencias(fabrica, mercado, mundo) -> None:  # noqa: ANN001, F811
    uid, _ene, _v_formando = _preparar(fabrica, mercado, mundo)
    with comun.sesion(fabrica) as db:
        v_cambios = cambios.ventana_de(db, mundo["reglas"], VENTANA)

    contada, sesiones = _contar(fabrica)
    with _ConteoSentencias() as conteo:
        cambios.detalles_de([v_cambios], contada)
    assert sesiones() == 1
    assert len(conteo.sentencias) <= 4

    with comun.sesion(fabrica) as db:
        with _ConteoSentencias() as conteo:
            ventanas = cambios.ventanas_de(
                db, [mundo["reglas"], mundo["pregunta"], mundo["mantener"]], ABIERTA)
    assert set(ventanas) == {str(mundo[k]) for k in ("reglas", "pregunta", "mantener")}
    assert len(conteo.sentencias) == 1

    with _ConteoSentencias() as conteo:
        cambios.aplicar(uid, mundo["pregunta"], "ZQB", True, fabrica=contada, ahora=VENTANA)
    assert sesiones() == 2
    assert len(conteo.sentencias) <= 16

    # Guardar sin pregunta: preparacion ligera y una sola transaccion bloqueada.
    nueva = _receta_con(fabrica, mundo["reglas"], quitadas=["ZQC"], n_empresas=3)
    with _ConteoSentencias() as conteo:
        cambios.reconstruir(uid, mundo["reglas"], nueva, fabrica=contada, ahora=VENTANA)
    assert sesiones() == 4
    assert len(conteo.sentencias) <= 20


def test_contexto_reusa_la_cache_de_foto_y_notas(
        fabrica, mercado, mundo, monkeypatch) -> None:  # noqa: ANN001, F811
    ene = _formada(fabrica, mercado, mundo)
    with comun.sesion(fabrica) as db:
        j = db.get(Jornada, ene)
        clave = (j.foto_id, j.scan_run_id)
        with estrategias._cache_ctx_lock:  # noqa: SLF001
            estrategias._cache_ctx.pop(clave, None)  # noqa: SLF001
        llamadas = {"empresas": 0}
        original = datos.cargar_empresas

        def contar_empresas(db2, foto_id, tickers=None):  # noqa: ANN001, ANN202
            llamadas["empresas"] += 1
            return original(db2, foto_id, tickers)

        monkeypatch.setattr(datos, "cargar_empresas", contar_empresas)
        ctx1 = formar.contexto(db, j, en_memoria=True)
        ctx2 = formar.contexto(db, j, en_memoria=True)
        assert llamadas["empresas"] == 1
        assert ctx1.empresas is ctx2.empresas
        assert ctx1.notas == ctx2.notas
        # El contenido es el mismo que cargan las funciones directas.
        assert ctx1.empresas == tuple(original(db, j.foto_id))
        assert ctx1.notas == datos.cargar_notas(db, j.scan_run_id)
        assert ctx1.plan_b is False
        assert ctx1.cambio_de_mes is True
        assert ctx1.dia_foto == date(2026, 12, 31)


def test_la_formacion_oficial_ignora_una_copia_incompleta(
        fabrica, mercado, mundo) -> None:  # noqa: ANN001, F811
    ene = _formada(fabrica, mercado, mundo)
    with comun.sesion(fabrica) as db:
        j = db.get(Jornada, ene)
        reales = tuple(datos.cargar_empresas(db, j.foto_id))
        notas = datos.cargar_notas(db, j.scan_run_id)
        estrategias._guardar_empresas_y_notas(  # noqa: SLF001
            j.foto_id, j.scan_run_id, reales[:1], {})
        assert len(formar.contexto(db, j, en_memoria=True).empresas) == 1

        oficial = formar.contexto(db, j)
        assert len(reales) > 1
        assert (oficial.empresas, oficial.notas) == (reales, notas)
        # Y la ventana usa desde entonces la misma lectura que la formacion.
        assert formar.contexto(db, j, en_memoria=True).empresas is oficial.empresas
