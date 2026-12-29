"""API del panel de admin contra la base real de pruebas, con la verificación del JWT sustituida."""

from __future__ import annotations

import json
import uuid
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.agente import api, base, chat, interruptor, libro, servicio
from app.agente.config import ajustes
from app.agente.models import (
    Decision,
    Ejecucion,
    Ficha,
    FichaMejora,
    LlamadaModelo,
    PlaybookVersion,
)
from app.supabase_auth import Identidad

ADMIN = "11111111-1111-1111-1111-111111111111"
AJENO = "22222222-2222-2222-2222-222222222222"
_TABLAS = ("eventos, decisiones, ordenes, ejecutadas, movimientos_caja, precios, "
           "valor_diario, informes, fichas_mejora, lecciones, playbook_versiones, "
           "llamadas_modelo, ejecuciones, conversaciones, mensajes")


def _vaciar() -> None:
    with base.motor().begin() as cx:
        cx.execute(text(f"truncate table {', '.join('agente.' + t for t in _TABLAS.split(', '))} "
                        "restart identity cascade"))
        # Se rehace la fila: un update dejaría rastro de auditoría que otras pruebas no esperan.
        cx.execute(text("delete from agente.estado"))
        cx.execute(text("insert into agente.estado (id) values (1)"))


@pytest.fixture
def cliente(url_base_agente: str, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setattr(ajustes, "database_url", url_base_agente)
    monkeypatch.setattr(ajustes, "admin_ids", ADMIN)
    base.motor.cache_clear()
    _vaciar()
    try:
        yield TestClient(servicio.app)
    finally:
        _vaciar()
        base.motor().dispose()
        base.motor.cache_clear()


def _como(monkeypatch: pytest.MonkeyPatch, uid: str, aal: str = "aal2") -> dict[str, str]:
    monkeypatch.setattr(api, "verificar", lambda token: Identidad(uid=uid, aal=aal, claims={}))
    return {"Authorization": "Bearer token"}


def _decisiones(n: int) -> None:
    with base.sesion() as s:
        s.add_all([Decision(fecha_ny=date(2026, 11, 17), tipo="nada", propuesta={},
                            razonamiento="r" * 400, modelo="m") for _ in range(n)])


def test_sin_token_401_aal1_403_y_ajeno_404(cliente: TestClient,
                                            monkeypatch: pytest.MonkeyPatch) -> None:
    assert cliente.get("/v1/hoy").status_code == 401
    assert cliente.get("/v1/hoy", headers=_como(monkeypatch, ADMIN, "aal1")).status_code == 403
    assert cliente.get("/v1/hoy", headers=_como(monkeypatch, AJENO)).status_code == 404


def test_hoy_con_libro_abierto_da_caja_5000(cliente: TestClient,
                                            monkeypatch: pytest.MonkeyPatch) -> None:
    with base.sesion() as s:
        libro.abrir_libro(s, date(2026, 11, 17))
    r = cliente.get("/v1/hoy", headers=_como(monkeypatch, ADMIN))
    assert r.status_code == 200
    cuerpo = r.json()
    assert cuerpo["cartera"]["caja"] == "5000"
    assert cuerpo["cartera"]["posiciones"] == []
    assert cuerpo["estado"]["parada"] is False
    assert cuerpo["estado"]["modo"] == "normal"
    assert cuerpo["ultima_decision"] is None
    assert cuerpo["despertares"]


def test_parada_cambia_estado_deja_evento_y_actor(cliente: TestClient,
                                                  monkeypatch: pytest.MonkeyPatch) -> None:
    cab = _como(monkeypatch, ADMIN)
    r = cliente.post("/v1/control/parada", json={"parada": True, "motivo": "revisión"}, headers=cab)
    assert r.status_code == 200
    assert r.json()["parada"] is True
    with base.sesion() as s:
        fila = s.execute(text(
            "select parada, parada_motivo, actualizado_por from agente.estado")).one()
        ev = s.execute(text("select origen, tipo, creado_por from agente.eventos")).all()
    assert tuple(fila) == (True, "revisión", f"admin:{ADMIN}")
    assert [tuple(e) for e in ev] == [("admin", "parada", f"admin:{ADMIN}")]

    cliente.post("/v1/control/parada", json={"parada": False}, headers=cab)
    assert cliente.get("/v1/control", headers=cab).json()["parada"] is False
    with base.sesion() as s:
        tipos = s.execute(text("select tipo from agente.eventos order by id")).scalars().all()
    assert tipos == ["parada", "reanudada"]


def test_control_muestra_la_prueba_y_revierte_solo_si_hay_adopcion(
        cliente: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    cab = _como(monkeypatch, ADMIN)
    c = cliente.get("/v1/control", headers=cab).json()
    assert (c["mejora"], c["revertible"]) == (None, False)
    assert cliente.post("/v1/control/filosofia/revertir", headers=cab).status_code == 409
    with base.sesion() as s:
        previa = PlaybookVersion(version=1, contenido="v1", motivo="nacimiento", estado="retirada")
        nueva = PlaybookVersion(version=2, contenido="v2", motivo="m", estado="vigente")
        s.add_all([previa, nueva])
        s.flush()
        s.add_all([
            FichaMejora(hipotesis="h", cambio="c", criterio_exito="e", regla_parada="p",
                        playbook_candidata_id=nueva.id, estado="adoptada",
                        resultado={"vigente_previa_id": previa.id}),
            FichaMejora(hipotesis="otra", cambio="c", criterio_exito="e", regla_parada="p",
                        estado="en_sombra", sombra_hasta=date(2026, 12, 1))])
    c = cliente.get("/v1/control", headers=cab).json()
    assert c["revertible"] is True
    assert (c["mejora"]["hipotesis"], c["mejora"]["sombra_hasta"]) == ("otra", "2026-12-01")
    r = cliente.post("/v1/control/filosofia/revertir", headers=cab)
    assert r.status_code == 200 and r.json()["revertible"] is False
    with base.sesion() as s:
        estados = s.execute(text("select version, estado from agente.playbook_versiones "
                                 "order by version")).all()
        ev = s.execute(text("select tipo, creado_por from agente.eventos")).all()
    assert [tuple(e) for e in estados] == [(1, "vigente"), (2, "retirada")]
    assert [tuple(e) for e in ev] == [("filosofia_revertida", f"admin:{ADMIN}")]


def test_decisiones_pagina_y_recorta(cliente: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _decisiones(5)
    cab = _como(monkeypatch, ADMIN)
    uno = cliente.get("/v1/decisiones?limite=3", headers=cab).json()
    assert [d["id"] for d in uno["items"]] == [5, 4, 3]
    assert uno["siguiente"] == 3
    assert len(uno["items"][0]["razonamiento"]) <= 281
    dos = cliente.get(f"/v1/decisiones?limite=3&antes_de={uno['siguiente']}", headers=cab).json()
    assert [d["id"] for d in dos["items"]] == [2, 1]
    assert dos["siguiente"] is None


def test_decision_inexistente_404_y_existente_completa(cliente: TestClient,
                                                       monkeypatch: pytest.MonkeyPatch) -> None:
    _decisiones(1)
    cab = _como(monkeypatch, ADMIN)
    assert cliente.get("/v1/decisiones/99", headers=cab).status_code == 404
    d = cliente.get("/v1/decisiones/1", headers=cab).json()
    assert len(d["razonamiento"]) == 400
    assert d["ordenes"] == []
    assert d["tesis"] == []


def test_decision_trae_sus_tesis_y_listado_con_registro(
        cliente: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    from decimal import Decimal

    from app.agente.models import Tesis

    _decisiones(1)
    with base.sesion() as s:
        s.add_all([
            Tesis(decision_id=1, ticker="AAA", texto="subirá", precio_referencia=Decimal("100"),
                  fecha_referencia=date(2026, 11, 17), objetivo=Decimal("120"),
                  invalidacion=Decimal("90"), fecha_limite=date(2027, 3, 31),
                  confianza="media", estado="acertada",
                  fecha_resolucion=date(2026, 11, 19), precio_resolucion=Decimal("121"),
                  retorno_ticker=Decimal("0.21"), retorno_spy=Decimal("0.1")),
            Tesis(decision_id=1, ticker="BBB", texto="espero", precio_referencia=Decimal("50"),
                  fecha_referencia=date(2026, 11, 17), objetivo=Decimal("60"),
                  invalidacion=Decimal("40"), fecha_limite=date(2027, 3, 31),
                  confianza="baja", estado="abierta"),
        ])
    cab = _como(monkeypatch, ADMIN)
    d = cliente.get("/v1/decisiones/1", headers=cab).json()
    assert [t["ticker"] for t in d["tesis"]] == ["AAA", "BBB"]
    assert d["tesis"][0]["retorno_ticker"] == "0.21"
    assert d["tesis"][1]["fecha_resolucion"] is None
    lista = cliente.get("/v1/tesis", headers=cab).json()
    assert [t["ticker"] for t in lista["items"]] == ["BBB", "AAA"]
    assert lista["registro"]["abiertas"] == 1
    assert lista["registro"]["acertadas"] == 1
    assert lista["registro"]["acierto"] == "1"
    abiertas = cliente.get("/v1/tesis?estado=abierta", headers=cab).json()
    assert [t["ticker"] for t in abiertas["items"]] == ["BBB"]


def _llamada(ej: int | None, ciclo: uuid.UUID | None, creado: datetime, paso: int,
             etapa: str = "agente", pedidas: list | None = None,
             uso: dict | None = None) -> LlamadaModelo:
    return LlamadaModelo(ejecucion_id=ej, etapa=etapa, paso=paso, modelo="m", ciclo=ciclo,
                         enviado=[{"role": "user", "content": "c"}], respuesta=f"r{paso}",
                         herramientas_pedidas=pedidas or [], **(uso or {}), creado=creado)


def test_llamadas_de_una_decision_por_su_ciclo(cliente: TestClient,
                                               monkeypatch: pytest.MonkeyPatch) -> None:
    mio, otro = uuid.uuid4(), uuid.uuid4()
    t = datetime(2026, 11, 17, 23, 46, tzinfo=UTC)
    with base.sesion() as s:
        s.add(Decision(fecha_ny=date(2026, 11, 17), tipo="nada", propuesta={}, razonamiento="r",
                       modelo="m", ciclo=mio))
        s.add_all([_llamada(None, mio, t, 1), _llamada(None, otro, t, 1),
                   _llamada(None, mio, t, 1, "revisor"), _llamada(None, mio, t, 2)])
    cab = _como(monkeypatch, ADMIN)
    assert cliente.get("/v1/decisiones/9/llamadas", headers=cab).status_code == 404
    items = cliente.get("/v1/decisiones/1/llamadas", headers=cab).json()["items"]
    pares = [(i["etapa"], i["paso"]) for i in items]
    assert pares == [("agente", 1), ("revisor", 1), ("agente", 2)]
    assert items[0]["enviado"] == [{"role": "user", "content": "c"}]


def test_llamadas_sin_ciclo_se_reparten_por_ejecucion_y_hora(
        cliente: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    # `creado` de la decisión es el inicio de su transacción: sus llamadas llegan después.
    t = datetime(2026, 11, 17, 23, 0, tzinfo=UTC)
    m = timedelta(minutes=1)
    with base.sesion() as s:
        ej = Ejecucion(tarea="despertar", fecha_ny=date(2026, 11, 17))
        s.add(ej)
        s.flush()
        s.add_all([Decision(ejecucion_id=ej.id, fecha_ny=date(2026, 11, 17), tipo="nada",
                            propuesta={}, razonamiento="r", modelo="m", creado=t + k * m)
                   for k in (0, 10)])
        s.add_all([_llamada(ej.id, None, t - m, 1), _llamada(ej.id, None, t + 2 * m, 2),
                   _llamada(ej.id, None, t + 3 * m, 1, "revisor"),
                   _llamada(ej.id, None, t + 4 * m, 1, "juicios"),
                   _llamada(ej.id, None, t + 11 * m, 3)])
    cab = _como(monkeypatch, ADMIN)
    uno = cliente.get("/v1/decisiones/1/llamadas", headers=cab).json()["items"]
    dos = cliente.get("/v1/decisiones/2/llamadas", headers=cab).json()["items"]
    assert [i["respuesta"] for i in uno] == ["r2", "r1"]
    assert [i["respuesta"] for i in dos] == ["r3"]


def test_resumen_trae_operaciones_y_hoy_el_total(cliente: TestClient,
                                                 monkeypatch: pytest.MonkeyPatch) -> None:
    with base.sesion() as s:
        libro.abrir_libro(s, date(2026, 11, 17))
        s.add(Decision(fecha_ny=date(2026, 11, 17), tipo="operar", razonamiento="r", modelo="m",
                       propuesta={"operaciones": [{"ticker": "RDDT", "lado": "compra",
                                                   "importe": 300}]}))
    cab = _como(monkeypatch, ADMIN)
    hoy = cliente.get("/v1/hoy", headers=cab).json()
    assert hoy["decisiones_total"] == 1
    assert hoy["ultima_decision"]["operaciones"] == [{"ticker": "RDDT", "lado": "compra"}]
    assert hoy["ultima_decision"]["creado"]
    # La búsqueda también encuentra por empresa, aunque no salga en el razonamiento.
    assert len(cliente.get("/v1/diario?q=rddt", headers=cab).json()["items"]) == 1


def test_dia_junta_tareas_registro_y_decisiones(cliente: TestClient,
                                                monkeypatch: pytest.MonkeyPatch) -> None:
    d = date(2026, 11, 16)
    with base.sesion() as s:
        ej = Ejecucion(tarea="despertar", fecha_ny=d, estado="hecha")
        otra = Ejecucion(tarea="despertar", fecha_ny=date(2026, 11, 17))
        s.add_all([ej, otra])
        s.flush()
        dec = Decision(ejecucion_id=ej.id, fecha_ny=d, tipo="nada", propuesta={},
                       razonamiento="r", modelo="m")
        s.add(dec)
        s.flush()
        s.execute(text(
            "insert into agente.eventos (origen, tipo, datos, ejecucion_id, ocurrido) values "
            "('ciclo', 'decision', cast(:a as jsonb), :e, '2026-11-17 03:00+00'), "
            "('vigia', 'ciclo_pendiente', '{}', null, '2026-11-17 22:00+00')"),
            {"a": f'{{"decision_id": {dec.id}}}', "e": ej.id})
    cab = _como(monkeypatch, ADMIN)
    r = cliente.get("/v1/dia/2026-11-16", headers=cab).json()
    assert [e["id"] for e in r["ejecuciones"]] == [ej.id]
    # El evento de las 22:00 NY del 16 queda en su ejecución aunque en UTC ya sea día 17.
    assert [e["tipo"] for e in r["eventos"]] == ["decision"]
    assert [x["id"] for x in r["decisiones"]] == [dec.id]
    assert r["ordenes_ejecutadas"] == 0
    assert [p["tarea"] for p in r["programa"]][0] == "vigia_previo"
    assert cliente.get("/v1/dia/2026-11-15", headers=cab).json()["programa"] == []


def test_ciclo_actual_en_curso_hasta_que_hay_decision(cliente: TestClient,
                                                     monkeypatch: pytest.MonkeyPatch) -> None:
    cab = _como(monkeypatch, ADMIN)
    assert cliente.get("/v1/ciclo/actual", headers=cab).json()["ciclo"] is None
    c = uuid.uuid4()
    ahora = datetime.now(UTC)
    with base.sesion() as s:
        ej = Ejecucion(tarea="despertar", fecha_ny=date(2026, 11, 17))
        s.add(ej)
        s.flush()
        s.add_all([_llamada(ej.id, c, ahora, 1), _llamada(ej.id, c, ahora, 2)])
    vivo = cliente.get("/v1/ciclo/actual", headers=cab).json()
    assert (vivo["ciclo"], vivo["en_curso"], len(vivo["items"])) == (str(c), True, 2)
    with base.sesion() as s:
        s.add(Decision(fecha_ny=date(2026, 11, 17), tipo="nada", propuesta={}, razonamiento="r",
                       modelo="m", ciclo=c))
    hecho = cliente.get("/v1/ciclo/actual", headers=cab).json()
    assert (hecho["en_curso"], hecho["decision_id"]) == (False, 1)


def test_seguimiento_da_las_cifras_de_screen(cliente: TestClient,
                                             monkeypatch: pytest.MonkeyPatch) -> None:
    # Solo filas propias: la lista de seguimiento local no se vacía entre pruebas.
    with base.sesion() as s:
        s.execute(text("insert into agente.seguimiento (ticker, motivo) values ('ZZA', 'm'), "
                       "('ZZB', 'm')"))
        hoy = datetime.now(UTC).date()
        for k in range(30):
            s.execute(text("insert into agente.precios (ticker, fecha, cierre) "
                           "values ('ZZA', :f, :c)"),
                      {"f": hoy - timedelta(days=30 - k), "c": 10 + k})
    try:
        r = cliente.get("/v1/seguimiento", headers=_como(monkeypatch, ADMIN)).json()
        assert {"ZZA", "ZZB"} <= {x["ticker"] for x in r["lista"]}
        assert [f.split(" ")[:2] for f in r["filas"] if f.startswith("ZZA ")] == [["ZZA", "39.0"]]
        assert "ZZB" in r["sin_precios"]
        assert r["fecha_precios"] == (hoy - timedelta(days=1)).isoformat()
    finally:
        with base.sesion() as s:
            s.execute(text("delete from agente.seguimiento where ticker in ('ZZA', 'ZZB')"))


def test_informes_vacio_devuelve_lista_vacia(cliente: TestClient,
                                             monkeypatch: pytest.MonkeyPatch) -> None:
    cab = _como(monkeypatch, ADMIN)
    r = cliente.get("/v1/informes?tipo=semanal", headers=cab)
    assert r.status_code == 200
    assert r.json() == {"items": []}
    assert cliente.get("/v1/informes/1", headers=cab).status_code == 404


def test_agente_diario_y_fichas_sin_datos(cliente: TestClient,
                                          monkeypatch: pytest.MonkeyPatch) -> None:
    _decisiones(1)
    cab = _como(monkeypatch, ADMIN)
    a = cliente.get("/v1/agente", headers=cab).json()
    assert a["filosofia"] is None
    assert a["gasto_mes"] == {"por_tipo": [], "total_usd": "0", "tope_usd": "10"}
    assert len(cliente.get("/v1/diario?q=RRR", headers=cab).json()["items"]) == 1
    assert cliente.get("/v1/diario?q=100%25", headers=cab).json()["items"] == []
    assert cliente.get("/v1/fichas/nada", headers=cab).status_code == 404


def test_ficha_con_contenido_objeto_lo_devuelve_como_texto(
        cliente: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    with base.sesion() as s:
        s.add(Ficha(ticker="OBJ", contenido={"tesis": "crece con el gasto en nube",
                                              "salidas": ["vender", "esperar"],
                                              "objetivo": 120}))
    try:
        r = cliente.get("/v1/fichas/obj", headers=_como(monkeypatch, ADMIN))
        assert r.status_code == 200
        contenido = r.json()["contenido"]
        assert isinstance(contenido, str)
        assert "## tesis\ncrece con el gasto en nube" in contenido
        assert "## salidas\n- vender\n- esperar" in contenido
        assert "## objetivo\n120" in contenido
    finally:
        with base.sesion() as s:
            s.execute(text("delete from agente.fichas where ticker = 'OBJ'"))


def test_ficha_con_contenido_texto_lo_devuelve_igual(
        cliente: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    with base.sesion() as s:
        s.add(Ficha(ticker="TXT", contenido="texto plano de la ficha"))
    try:
        r = cliente.get("/v1/fichas/txt", headers=_como(monkeypatch, ADMIN))
        assert r.status_code == 200
        assert r.json()["contenido"] == "texto plano de la ficha"
    finally:
        with base.sesion() as s:
            s.execute(text("delete from agente.fichas where ticker = 'TXT'"))


def test_hoy_serie_spy_alineada_sin_inventar_fechas(cliente: TestClient,
                                                    monkeypatch: pytest.MonkeyPatch) -> None:
    from zoneinfo import ZoneInfo

    dia = datetime.now(ZoneInfo("America/New_York")).date()
    d1, d2 = dia - timedelta(days=2), dia - timedelta(days=1)
    with base.sesion() as s:
        libro.abrir_libro(s, d1)
        for f in (d1, d2, dia):
            libro.guardar_valor_diario(s, f)
        # d2 no tiene cierre de SPY guardado: ese día no puede tener punto en la serie.
        libro.guardar_precios(s, "SPY", [(d1, None, None, None, Decimal("500"), 1),
                                         (dia, None, None, None, Decimal("490"), 1)])
    hoy = cliente.get("/v1/hoy", headers=_como(monkeypatch, ADMIN)).json()
    assert [x["fecha"] for x in hoy["serie"]] == [d1.isoformat(), d2.isoformat(), dia.isoformat()]
    assert hoy["serie_spy"] == [
        {"fecha": d1.isoformat(), "valor_total": "5000", "valor_maximo": "5000"},
        {"fecha": dia.isoformat(), "valor_total": "4900", "valor_maximo": "5000"}]


def test_hoy_serie_spy_aplica_los_splits(cliente: TestClient,
                                         monkeypatch: pytest.MonkeyPatch) -> None:
    from zoneinfo import ZoneInfo

    dia = datetime.now(ZoneInfo("America/New_York")).date()
    d1 = dia - timedelta(days=1)
    try:
        with base.sesion() as s:
            libro.abrir_libro(s, d1)
            for f in (d1, dia):
                libro.guardar_valor_diario(s, f)
            # Split 2x1 en d2: 250 tras el split es el mismo precio que 500 antes.
            libro.guardar_precios(s, "SPY", [(d1, None, None, None, Decimal("500"), 1),
                                             (dia, None, None, None, Decimal("250"), 1)])
            s.execute(text("insert into agente.splits (ticker, fecha, ratio) "
                           "values ('SPY', :f, 2)"), {"f": dia})
        hoy = cliente.get("/v1/hoy", headers=_como(monkeypatch, ADMIN)).json()
        assert [(x["fecha"], x["valor_total"]) for x in hoy["serie_spy"]] == [
            (d1.isoformat(), "5000"), (dia.isoformat(), "5000")]
    finally:
        with base.sesion() as s:
            s.execute(text("delete from agente.splits where ticker = 'SPY'"))


def test_llamadas_traen_tokens_y_tickers_pedidos(cliente: TestClient,
                                                 monkeypatch: pytest.MonkeyPatch) -> None:
    mio = uuid.uuid4()
    ahora = datetime.now(UTC)
    pedidas = [
        {"id": "1", "type": "function", "function": {"name": "price", "arguments": json.dumps(
            {"tickers": ["AAA", "BBB"]})}},
        {"id": "2", "type": "function", "function": {"name": "history", "arguments": json.dumps(
            {"ticker": "AAA"})}},
        {"id": "3", "type": "function", "function": {"name": "news", "arguments": json.dumps(
            {"query": "AAA"})}},
        {"id": "4", "type": "function", "function": {"name": "price", "arguments": "no-json"}},
    ]
    uso = {"prompt_tokens": 100, "completion_tokens": 20, "cache_hit_tokens": 30,
           "latencia_ms": 123, "coste_usd": Decimal("0.01")}
    with base.sesion() as s:
        s.add(Decision(fecha_ny=date(2026, 11, 17), tipo="nada", propuesta={}, razonamiento="r",
                       modelo="m", ciclo=mio))
        s.add_all([_llamada(None, mio, ahora, 1, pedidas=pedidas, uso=uso),
                   _llamada(None, mio, ahora, 2)])
    cab = _como(monkeypatch, ADMIN)
    items = cliente.get("/v1/decisiones/1/llamadas", headers=cab).json()["items"]
    assert (items[0]["prompt_tokens"], items[0]["completion_tokens"],
            items[0]["cache_hit_tokens"], items[0]["latencia_ms"]) == (100, 20, 30, 123)
    assert items[0]["coste_usd"] == "0.01"
    assert items[0]["tickers"] == ["AAA", "BBB"]
    assert items[1]["tickers"] == [] and items[1]["prompt_tokens"] is None
    actual = cliente.get("/v1/ciclo/actual", headers=cab).json()
    assert actual["items"][0]["tickers"] == ["AAA", "BBB"]
    assert actual["items"][0]["cache_hit_tokens"] == 30


def test_ciclo_ultimo_es_el_terminado_mas_reciente(cliente: TestClient,
                                                   monkeypatch: pytest.MonkeyPatch) -> None:
    cab = _como(monkeypatch, ADMIN)
    assert cliente.get("/v1/ciclo/ultimo").status_code == 401
    assert cliente.get("/v1/ciclo/ultimo", headers=_como(monkeypatch, AJENO)).status_code == 404
    cab = _como(monkeypatch, ADMIN)
    assert cliente.get("/v1/ciclo/ultimo", headers=cab).json() == {
        "ciclo": None, "en_curso": False, "decision_id": None, "items": [],
        "ultima_revision": None}
    viejo, vivo = uuid.uuid4(), uuid.uuid4()
    ahora = datetime.now(UTC)
    antes = ahora - timedelta(hours=3)
    with base.sesion() as s:
        ej_hecha = Ejecucion(tarea="despertar", fecha_ny=date(2026, 11, 17), estado="hecha")
        ej_viva = Ejecucion(tarea="despertar", fecha_ny=date(2026, 11, 18))
        s.add_all([ej_hecha, ej_viva])
        s.flush()
        s.add_all([_llamada(ej_hecha.id, viejo, antes, 1), _llamada(ej_viva.id, vivo, ahora, 1)])
        s.add(Decision(fecha_ny=date(2026, 11, 17), tipo="nada", propuesta={}, razonamiento="r",
                       modelo="m", ciclo=viejo))
    ultimo = cliente.get("/v1/ciclo/ultimo", headers=cab).json()
    assert (ultimo["ciclo"], ultimo["en_curso"], ultimo["decision_id"],
            len(ultimo["items"])) == (str(viejo), False, 1, 1)
    assert cliente.get("/v1/ciclo/actual", headers=cab).json()["ciclo"] == str(vivo)


def test_hoy_gasto_del_dia_y_del_mes_en_nueva_york(cliente: TestClient,
                                                   monkeypatch: pytest.MonkeyPatch) -> None:
    from zoneinfo import ZoneInfo

    dia = datetime.now(ZoneInfo("America/New_York")).date()
    ayer = dia - timedelta(days=1)
    filas = [(dia, "ia", Decimal("0.30")), (dia, "busqueda", Decimal("0.00")),
             (ayer, "ia", Decimal("0.10")),
             (dia.replace(day=1) - timedelta(days=1), "ia", Decimal("9.99"))]
    with base.sesion() as s:
        libro.abrir_libro(s, dia)
        for fecha, tipo, coste in filas:
            s.execute(text("insert into agente.gasto (fecha_ny, tipo, proveedor, modelo, "
                           "unidades, coste_usd) values (:f, :t, 'deepseek', 'm', 1, :c)"),
                      {"f": fecha, "t": tipo, "c": coste})
    gasto = cliente.get("/v1/hoy", headers=_como(monkeypatch, ADMIN)).json()["gasto"]
    esperado_mes = Decimal("0.30") + (Decimal("0.10") if ayer.month == dia.month
                                       else Decimal("0"))
    assert gasto["hoy"] == "0.30"
    assert gasto["mes"] == str(esperado_mes)
    assert (gasto["tope_dia"], gasto["tope_mes"]) == ("0.50", "10")
    por_tipo = {x["tipo"]: x["usd"] for x in gasto["por_tipo"]}
    assert Decimal(por_tipo["ia"]) == esperado_mes
    assert Decimal(por_tipo["busqueda"]) == Decimal("0")


def test_agenda_y_fuentes_solo_lectura_con_misma_auth(
        cliente: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.agente import agenda

    marca = "Prueba MB2 agenda"
    url_fuente = "https://www.ejemplo.com/fuente-mb2"
    try:
        with base.sesion() as s:
            abierta = agenda.anadir(s, marca + " abierta", "motivo", "criterio", 2, "AAA")
            cerrada = agenda.anadir(s, marca + " cerrada", "motivo", "criterio", 1)
            agenda.cerrar(s, cerrada.id, "respuesta escrita")
            descartada = agenda.anadir(s, marca + " descartada", "motivo", "criterio", 4)
            agenda.descartar(s, descartada.id, "sin interes")
            dec = Decision(fecha_ny=date(2026, 11, 17), tipo="nada", propuesta={},
                           razonamiento="r", modelo="m")
            s.add(dec)
            s.flush()
            s.execute(text(
                "insert into agente.fuentes (url, titulo, tipo, ticker, extracto, decision_id) "
                "values (:u, 'Titulo MB2', 'web', 'AAA', 'extracto', :d)"),
                {"u": url_fuente, "d": dec.id})
        assert cliente.get("/v1/agenda").status_code == 401
        assert cliente.get("/v1/fuentes").status_code == 401
        assert cliente.get("/v1/agenda", headers=_como(monkeypatch, AJENO)).status_code == 404
        cab = _como(monkeypatch, ADMIN)
        cuerpo = cliente.get("/v1/agenda", headers=cab).json()
        assert set(cuerpo) == {"abiertas", "cerradas"}
        assert set(cuerpo["abiertas"][0]) == {
            "id", "ticker", "pregunta", "motivo", "criterio_cierre", "prioridad", "creada"}
        assert cuerpo["abiertas"][0]["id"] == abierta.id
        assert cuerpo["abiertas"][0]["ticker"] == "AAA"
        assert cuerpo["abiertas"][0]["prioridad"] == 2
        assert set(cuerpo["cerradas"][0]) == {
            "id", "ticker", "pregunta", "estado", "respuesta", "motivo_descarte", "cerrada"}
        assert {c["estado"] for c in cuerpo["cerradas"]} == {"cerrada", "descartada"}
        la_cerrada = next(c for c in cuerpo["cerradas"] if c["id"] == cerrada.id)
        assert la_cerrada["respuesta"] == "respuesta escrita"
        assert la_cerrada["cerrada"]
        la_desc = next(c for c in cuerpo["cerradas"] if c["id"] == descartada.id)
        assert la_desc["motivo_descarte"] == "sin interes"
        assert la_desc["respuesta"] is None
        uno = cliente.get("/v1/fuentes?limite=1", headers=cab).json()
        assert len(uno["items"]) == 1
        item = uno["items"][0]
        assert set(item) == {"id", "url", "titulo", "tipo", "ticker", "leida",
                             "extracto", "decision_id"}
        assert (item["url"], item["titulo"], item["tipo"], item["ticker"]) == (
            url_fuente, "Titulo MB2", "web", "AAA")
        assert item["extracto"] == "extracto" and item["decision_id"] is not None
        assert item["leida"]
    finally:
        with base.sesion() as s:
            s.execute(text("delete from agente.fuentes where url = :u"), {"u": url_fuente})
            s.execute(text("delete from agente.preguntas where pregunta like :p"),
                      {"p": marca + "%"})


class _LlmChatFalso:
    """Cliente falso del chat: anota la llamada y suma un coste fijo."""

    def __init__(self, texto: str = "Estoy en papel y no puedo mover nada desde aquí.") -> None:
        self.texto = texto
        self.llamadas: list[tuple[str, str]] = []
        self._acumulado = 0.0

    @property
    def usage(self) -> dict:
        return {"cost_usd": self._acumulado}

    def chat(self, system: str, user: str, **_: object) -> str:
        self.llamadas.append((system, user))
        self._acumulado += 0.02
        return self.texto

    def chat_con_herramientas(self, mensajes: list, *_a: object, **_k: object) -> dict:
        self.llamadas.append((mensajes[0]["content"], mensajes[1]["content"]))
        self._acumulado += 0.02
        return {"content": self.texto, "tool_calls": [], "mensaje": {}}


def _hoy_ny() -> date:
    from zoneinfo import ZoneInfo

    return datetime.now(ZoneInfo("America/New_York")).date()


def test_informes_expone_el_informe_generado(cliente: TestClient,
                                             monkeypatch: pytest.MonkeyPatch) -> None:
    from app.agente.models import Informe

    with base.sesion() as s:
        inf = Informe(tipo="decision", fecha_ny=date(2026, 12, 17), estado="publicado",
                      titulo="Sesión del 2026-12-17: sin operaciones",
                      cuerpo="Hoy no ejecuté ninguna operación.", cifras={}, modelo=None)
        s.add(inf)
        s.flush()
        iid = inf.id
    cab = _como(monkeypatch, ADMIN)
    lista = cliente.get("/v1/informes?tipo=decision", headers=cab).json()
    assert [i["id"] for i in lista["items"]] == [iid]
    detalle = cliente.get(f"/v1/informes/{iid}", headers=cab).json()
    assert detalle["cuerpo"] == "Hoy no ejecuté ninguna operación."
    assert detalle["cifras"] == {} and detalle["estado"] == "publicado"


def test_hoy_distingue_ultima_revision_sin_novedad_y_ultima_decision(
        cliente: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.agente.models import Informe

    revision = date(2026, 12, 28)
    decision = date(2026, 12, 24)
    with base.sesion() as s:
        libro.abrir_libro(s, decision)
        s.add(Ejecucion(tarea="despertar", fecha_ny=revision, estado="hecha"))
        s.add(Informe(tipo="parte_diario", fecha_ny=revision, decision_id=None,
                      estado="publicado", titulo="Cierre del 2026-12-28: sin novedad",
                      cuerpo="Revisé el cierre del 2026-12-28. No hubo motivo para actuar.",
                      cifras={"revision": "sin_novedad"}, modelo=None))
        s.add(Decision(fecha_ny=decision, tipo="nada", propuesta={}, razonamiento="r",
                       modelo="m"))
    cab = _como(monkeypatch, ADMIN)
    cuerpo = cliente.get("/v1/hoy", headers=cab).json()
    assert cuerpo["ultima_revision"] == {
        "fecha": "2026-12-28", "tipo": "sin_novedad", "decision_id": None,
        "informe_id": 1, "titulo": "Cierre del 2026-12-28: sin novedad"}
    assert cuerpo["ultima_decision"]["fecha"] == "2026-12-24"
    lista = cliente.get("/v1/decisiones", headers=cab).json()
    assert lista["ultima_revision"]["fecha"] == "2026-12-28"
    seguimiento = cliente.get("/v1/seguimiento", headers=cab).json()
    assert seguimiento["ultima_revision"]["fecha"] == "2026-12-28"
    ultimo = cliente.get("/v1/ciclo/ultimo", headers=cab).json()
    assert ultimo["ultima_revision"]["fecha"] == "2026-12-28"
    assert ultimo["decision_id"] is None
    dia = cliente.get("/v1/dia/2026-12-28", headers=cab).json()
    assert dia["informe"]["id"] == 1


def test_chat_flujo_completo_y_gasto_apuntado(cliente: TestClient,
                                              monkeypatch: pytest.MonkeyPatch) -> None:
    hoy = _hoy_ny()
    with base.sesion() as s:
        libro.abrir_libro(s, hoy)
    assert cliente.get("/v1/chat").status_code == 401
    assert cliente.get("/v1/chat", headers=_como(monkeypatch, ADMIN, "aal1")).status_code == 403
    assert cliente.get("/v1/chat", headers=_como(monkeypatch, AJENO)).status_code == 404
    cab = _como(monkeypatch, ADMIN)
    r = cliente.post("/v1/chat", json={"titulo": "  Cartera  "}, headers=cab)
    assert r.status_code == 200
    creada = r.json()
    assert set(creada) == {"id", "titulo", "creado", "actualizado_en", "mensajes"}
    assert creada["titulo"] == "Cartera" and creada["mensajes"] == []
    segunda = cliente.post("/v1/chat", json={}, headers=cab).json()
    assert segunda["titulo"] == ""
    lista = cliente.get("/v1/chat", headers=cab).json()
    assert set(lista) == {"items"}
    assert [c["id"] for c in lista["items"]] == [segunda["id"], creada["id"]]
    assert set(lista["items"][0]) == {"id", "titulo", "creado", "actualizado_en", "n_mensajes"}
    falso = _LlmChatFalso()
    monkeypatch.setattr(api, "_llm_chat", lambda: falso)
    monkeypatch.setattr(ajustes, "ia_activa", True)
    r3 = cliente.post(f"/v1/chat/{creada['id']}/mensajes",
                      json={"texto": "¿Cómo va la cartera?"}, headers=cab)
    assert r3.status_code == 200
    respuesta = r3.json()
    assert set(respuesta) == {"id", "papel", "contenido", "creado"}
    assert respuesta["papel"] == "agente" and respuesta["contenido"] == falso.texto
    assert len(falso.llamadas) == 1
    detalle = cliente.get(f"/v1/chat/{creada['id']}", headers=cab).json()
    assert [m["papel"] for m in detalle["mensajes"]] == ["dueno", "agente"]
    assert detalle["mensajes"][0]["contenido"] == "¿Cómo va la cartera?"
    assert detalle["mensajes"][1]["id"] == respuesta["id"]
    with base.sesion() as s:
        llamada = s.execute(text(
            "select etapa, modelo, coste_usd, ok from agente.llamadas_modelo "
            "where etapa = 'chat'")).one()
        gasto = s.execute(text(
            "select coste_usd from agente.gasto where tipo = 'ia' and modelo = :m "
            "and fecha_ny = :f and coste_usd = 0.02"),
            {"m": ajustes.modelo, "f": hoy}).all()
    assert (llamada.etapa, llamada.modelo, llamada.coste_usd, llamada.ok) == (
        "chat", ajustes.modelo, Decimal("0.02"), True)
    assert len(gasto) == 1


def test_chat_404_texto_vacio_y_titulo_largo(cliente: TestClient,
                                             monkeypatch: pytest.MonkeyPatch) -> None:
    cab = _como(monkeypatch, ADMIN)
    assert cliente.get("/v1/chat/999999", headers=cab).status_code == 404
    assert cliente.post("/v1/chat/999999/mensajes", json={"texto": "hola"},
                        headers=cab).status_code == 404
    conv = cliente.post("/v1/chat", json={}, headers=cab).json()
    assert cliente.post(f"/v1/chat/{conv['id']}/mensajes", json={"texto": ""},
                        headers=cab).status_code == 422
    assert cliente.post(f"/v1/chat/{conv['id']}/mensajes", json={"texto": "   "},
                        headers=cab).status_code == 422
    assert cliente.post("/v1/chat", json={"titulo": "x" * 201},
                        headers=cab).status_code == 422
    with base.sesion() as s:
        assert s.execute(text("select count(*) from agente.mensajes")).scalar_one() == 0


def test_chat_con_el_presupuesto_agotado_da_429_sin_llamar(
        cliente: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    hoy = _hoy_ny()
    with base.sesion() as s:
        libro.abrir_libro(s, hoy)
        s.execute(text("insert into agente.gasto (fecha_ny, tipo, proveedor, modelo, "
                       "unidades, coste_usd) values (:f, 'ia', 'deepseek', 'm', 1, 10)"),
                  {"f": hoy})
    cab = _como(monkeypatch, ADMIN)
    conv = cliente.post("/v1/chat", json={}, headers=cab).json()
    falso = _LlmChatFalso()
    monkeypatch.setattr(api, "_llm_chat", lambda: falso)
    r = cliente.post(f"/v1/chat/{conv['id']}/mensajes", json={"texto": "hola"}, headers=cab)
    assert r.status_code == 429
    assert "presupuesto" in r.json()["detail"].lower()
    assert falso.llamadas == []
    with base.sesion() as s:
        assert s.execute(text("select count(*) from agente.mensajes")).scalar_one() == 0


def test_chat_con_la_ia_apagada_da_503_sin_llamar(cliente: TestClient,
                                                  monkeypatch: pytest.MonkeyPatch) -> None:
    hoy = _hoy_ny()
    with base.sesion() as s:
        libro.abrir_libro(s, hoy)
    cab = _como(monkeypatch, ADMIN)
    conv = cliente.post("/v1/chat", json={}, headers=cab).json()
    falso = _LlmChatFalso()
    monkeypatch.setattr(api, "_llm_chat", lambda: falso)
    monkeypatch.setattr(ajustes, "ia_activa", False)
    r = cliente.post(f"/v1/chat/{conv['id']}/mensajes", json={"texto": "hola"}, headers=cab)
    assert r.status_code == 503
    assert falso.llamadas == []
    with base.sesion() as s:
        assert s.execute(text("select count(*) from agente.mensajes")).scalar_one() == 0


def test_chat_con_fallo_del_proveedor_da_503(cliente: TestClient,
                                             monkeypatch: pytest.MonkeyPatch) -> None:
    hoy = _hoy_ny()
    with base.sesion() as s:
        libro.abrir_libro(s, hoy)

    class Roto(_LlmChatFalso):
        def chat_con_herramientas(self, mensajes: list, *_a: object, **_k: object) -> dict:
            self.llamadas.append((mensajes[0]["content"], mensajes[1]["content"]))
            raise RuntimeError("proveedor caído")

    cab = _como(monkeypatch, ADMIN)
    conv = cliente.post("/v1/chat", json={}, headers=cab).json()
    roto = Roto()
    monkeypatch.setattr(api, "_llm_chat", lambda: roto)
    # Con umbral 1 el fallo abriría el cortacircuitos del chat, nunca el de trading.
    monkeypatch.setattr(api, "_CORTE_CHAT", interruptor.Interruptor(1, 60.0))
    monkeypatch.setattr(ajustes, "ia_activa", True)
    r = cliente.post(f"/v1/chat/{conv['id']}/mensajes", json={"texto": "hola"}, headers=cab)
    assert r.status_code == 503
    assert len(roto.llamadas) == 1
    assert interruptor.deepseek.estado is interruptor.EstadoInterruptor.CERRADO


def test_chat_con_el_proveedor_en_pausa_da_503_sin_llamar(cliente: TestClient,
                                                          monkeypatch: pytest.MonkeyPatch) -> None:
    hoy = _hoy_ny()
    with base.sesion() as s:
        libro.abrir_libro(s, hoy)
    corte = interruptor.Interruptor(1, 60.0)
    assert corte.fallo() is True
    monkeypatch.setattr(api, "_CORTE_CHAT", corte)
    cab = _como(monkeypatch, ADMIN)
    conv = cliente.post("/v1/chat", json={}, headers=cab).json()
    falso = _LlmChatFalso()
    monkeypatch.setattr(api, "_llm_chat", lambda: falso)
    monkeypatch.setattr(ajustes, "ia_activa", True)
    r = cliente.post(f"/v1/chat/{conv['id']}/mensajes", json={"texto": "hola"}, headers=cab)
    assert r.status_code == 503
    assert falso.llamadas == []


def test_chat_sin_la_migracion_016_responde_limpio(cliente: TestClient,
                                                    monkeypatch: pytest.MonkeyPatch) -> None:
    cab = _como(monkeypatch, ADMIN)
    conv = cliente.post("/v1/chat", json={}, headers=cab).json()
    monkeypatch.setattr(chat, "existe", lambda s: False)
    assert cliente.get("/v1/chat", headers=cab).json() == {"items": []}
    assert cliente.get(f"/v1/chat/{conv['id']}", headers=cab).status_code == 404
    assert cliente.post("/v1/chat", json={}, headers=cab).status_code == 503
    monkeypatch.setattr(ajustes, "ia_activa", True)
    assert cliente.post(f"/v1/chat/{conv['id']}/mensajes",
                        json={"texto": "hola"}, headers=cab).status_code == 503


def test_chat_no_retiene_la_sesion_durante_la_llamada(cliente: TestClient,
                                                      monkeypatch: pytest.MonkeyPatch) -> None:
    hoy = _hoy_ny()
    with base.sesion() as s:
        libro.abrir_libro(s, hoy)

    class Vigilante(_LlmChatFalso):
        def __init__(self) -> None:
            super().__init__()
            self.vistas: list[int] = []

        def chat_con_herramientas(self, mensajes: list, *_a: object, **_k: object) -> dict:
            self.vistas.append(base.motor().pool.checkedout())
            with base.sesion() as t:
                t.execute(text("select 1"))
            return super().chat_con_herramientas(mensajes)

    falso = Vigilante()
    monkeypatch.setattr(api, "_llm_chat", lambda: falso)
    monkeypatch.setattr(ajustes, "ia_activa", True)
    cab = _como(monkeypatch, ADMIN)
    conv = cliente.post("/v1/chat", json={}, headers=cab).json()
    r = cliente.post(f"/v1/chat/{conv['id']}/mensajes", json={"texto": "hola"}, headers=cab)
    assert r.status_code == 200
    assert falso.vistas == [0]


def test_chat_respuesta_larga_se_trunca_sin_422(cliente: TestClient,
                                                monkeypatch: pytest.MonkeyPatch) -> None:
    hoy = _hoy_ny()
    with base.sesion() as s:
        libro.abrir_libro(s, hoy)
    falso = _LlmChatFalso(texto="x" * 5000)
    monkeypatch.setattr(api, "_llm_chat", lambda: falso)
    monkeypatch.setattr(ajustes, "ia_activa", True)
    cab = _como(monkeypatch, ADMIN)
    conv = cliente.post("/v1/chat", json={}, headers=cab).json()
    r = cliente.post(f"/v1/chat/{conv['id']}/mensajes", json={"texto": "hola"}, headers=cab)
    assert r.status_code == 200
    assert r.json()["contenido"] == "x" * chat.MAX_RESPUESTA
    detalle = cliente.get(f"/v1/chat/{conv['id']}", headers=cab).json()
    assert len(detalle["mensajes"][1]["contenido"]) == chat.MAX_RESPUESTA


def test_panel_no_lista_los_eventos_de_bookkeeping(
        cliente: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    from zoneinfo import ZoneInfo

    cab = _como(monkeypatch, ADMIN)
    # Con su zona: sin ella la base la lee en su hora de sesión (UTC) y entre las
    # 00:00 y las 05:00 de Nueva York el evento cae en el día anterior.
    ahora_ny = datetime.now(ZoneInfo("America/New_York"))
    with base.motor().begin() as cx:
        cx.execute(text(
            "insert into agente.eventos (origen, tipo, ticker, datos, ocurrido) values "
            "('sistema', 'splits_comprobados', 'ZZZ', '{}', :o), "
            "('sistema', 'decision', 'ZZZ', '{}', :o)"), {"o": ahora_ny})

    hoy = cliente.get("/v1/hoy", headers=cab).json()
    assert [e["tipo"] for e in hoy["eventos"]] == ["decision"]
    dia = cliente.get(f"/v1/dia/{hoy['dia']}", headers=cab).json()
    assert [e["tipo"] for e in dia["eventos"]] == ["decision"]
