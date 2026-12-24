"""Tesis medibles del agente: creación desde `previsiones` y puntuación por código."""

from __future__ import annotations

import json
from datetime import date, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.agente import ciclo, herramientas, libro, tareas, tesis
from app.agente.datos import Barra
from app.agente.models import Decision, Tesis
from app.agente.reloj import Tarea
from app.config import settings

CREA = date(2026, 11, 17)
LIMITE = date(2027, 3, 31)
HOY = CREA
FILOSOFIA = json.dumps({"philosophy": "# Filosofía v1\nElijo poco y con calma."})


def _decision(s: Session, fecha: date = CREA) -> int:
    d = Decision(fecha_ny=fecha, tipo="nada", propuesta={}, razonamiento="r", modelo="m")
    s.add(d)
    s.flush()
    return d.id


def _tesis_base(s: Session, ticker: str = "AAA", objetivo: str = "120",
                invalidacion: str = "90", limite: date = LIMITE,
                referencia: str = "100") -> Tesis:
    t = Tesis(decision_id=_decision(s), ticker=ticker, texto="texto de la tesis",
              precio_referencia=Decimal(referencia), fecha_referencia=CREA,
              objetivo=Decimal(objetivo), invalidacion=Decimal(invalidacion),
              fecha_limite=limite, confianza="media", estado="abierta")
    s.add(t)
    s.flush()
    return t


def _cierres(s: Session, ticker: str, cierres: list[tuple[date, str]]) -> None:
    libro.guardar_precios(s, ticker, [
        (d, None, None, None, Decimal(c), 1) for d, c in cierres])


def _fila(s: Session, tesis_id: int):
    s.flush()
    return s.execute(text(
        "select estado, fecha_resolucion, precio_resolucion, retorno_ticker, retorno_spy "
        "from agente.tesis where id = :i"), {"i": tesis_id}).one()


def _eventos_tesis(s: Session, tipo: str) -> list:
    s.flush()
    return s.execute(text("select ticker, datos from agente.eventos where tipo = :t "
                          "order by id"), {"t": tipo}).all()


D1, D2, D3 = date(2026, 11, 18), date(2026, 11, 19), date(2026, 11, 20)


def test_acertada_al_tocar_el_objetivo(sesion_agente: Session) -> None:
    s = sesion_agente
    t = _tesis_base(s)
    _cierres(s, "AAA", [(CREA, "100"), (D1, "105"), (D2, "121")])
    assert tesis.puntuar(s, D2) == 1
    f = _fila(s, t.id)
    assert (f.estado, f.fecha_resolucion, f.precio_resolucion) == ("acertada", D2, Decimal("121"))
    assert f.retorno_ticker == Decimal("0.21")
    ev = _eventos_tesis(s, "tesis_resuelta")
    assert len(ev) == 1 and ev[0].ticker == "AAA" and ev[0].datos["estado"] == "acertada"


def test_fallida_al_cruzar_la_invalidacion_antes_del_objetivo(sesion_agente: Session) -> None:
    s = sesion_agente
    t = _tesis_base(s)
    _cierres(s, "AAA", [(CREA, "100"), (D1, "95"), (D2, "89"), (D3, "125")])
    tesis.puntuar(s, D3)
    f = _fila(s, t.id)
    assert (f.estado, f.fecha_resolucion, f.precio_resolucion) == ("fallida", D2, Decimal("89"))


def test_caducada_al_vencer_sin_tocar_ni_objetivo_ni_invalidacion(
        sesion_agente: Session) -> None:
    s = sesion_agente
    t = _tesis_base(s)
    _cierres(s, "AAA", [(CREA, "100"), (date(2027, 3, 30), "110"), (LIMITE, "115")])
    tesis.puntuar(s, date(2027, 4, 1))
    f = _fila(s, t.id)
    assert (f.estado, f.fecha_resolucion, f.precio_resolucion) == ("caducada", LIMITE,
                                                                   Decimal("115"))
    assert f.retorno_ticker == Decimal("0.15")


def test_objetivo_e_invalidacion_exactos_resuelven(sesion_agente: Session) -> None:
    s = sesion_agente
    arriba = _tesis_base(s, ticker="AAA")
    abajo = _tesis_base(s, ticker="BBB")
    _cierres(s, "AAA", [(D1, "120")])
    _cierres(s, "BBB", [(D1, "90")])
    tesis.puntuar(s, D1)
    assert _fila(s, arriba.id).estado == "acertada"
    assert _fila(s, abajo.id).estado == "fallida"


def test_sin_cierres_sigue_abierta(sesion_agente: Session) -> None:
    s = sesion_agente
    t = _tesis_base(s)
    assert tesis.puntuar(s, D1) == 0
    assert _fila(s, t.id).estado == "abierta"
    # Ni vencida: sin un cierre posterior no hay precio de resolución.
    assert tesis.puntuar(s, date(2027, 4, 1)) == 0
    assert _fila(s, t.id).estado == "abierta"


def test_un_split_posterior_ajusta_objetivo_e_invalidacion(sesion_agente: Session) -> None:
    s = sesion_agente
    t = _tesis_base(s)
    s.execute(text("insert into agente.splits (ticker, fecha, ratio) values ('AAA', :f, 2)"),
              {"f": D1})
    _cierres(s, "AAA", [(D2, "61")])  # 61 tras el 2:1 equivale a 122 de antes
    tesis.puntuar(s, D2)
    f = _fila(s, t.id)
    assert f.estado == "acertada"
    assert f.precio_resolucion == Decimal("122")
    assert f.retorno_ticker == Decimal("0.22")


def test_tesis_bajista_acierta_y_falla_por_el_otro_lado(sesion_agente: Session) -> None:
    s = sesion_agente
    acierta = _tesis_base(s, ticker="AAA", objetivo="80", invalidacion="110")
    falla = _tesis_base(s, ticker="BBB", objetivo="80", invalidacion="110")
    _cierres(s, "AAA", [(D1, "79")])
    _cierres(s, "BBB", [(D1, "111")])
    tesis.puntuar(s, D1)
    assert _fila(s, acierta.id).estado == "acertada"
    assert _fila(s, falla.id).estado == "fallida"


def test_el_retorno_spy_usa_la_misma_ventana(sesion_agente: Session) -> None:
    s = sesion_agente
    t = _tesis_base(s)
    _cierres(s, "AAA", [(D1, "121")])
    _cierres(s, "SPY", [(CREA, "500"), (D1, "550")])
    tesis.puntuar(s, D1)
    f = _fila(s, t.id)
    assert f.estado == "acertada"
    assert f.retorno_spy == Decimal("0.1")


def test_sin_tabla_de_tesis_el_ciclo_no_se_cae(sesion_agente: Session) -> None:
    s = sesion_agente
    with s.begin_nested():
        s.execute(text("drop table agente.tesis"))
        assert tesis.puntuar(s, HOY) == 0
        assert tesis.tickers_abiertos(s) == []
        assert tareas.tickers_vigilados(s) == []
        assert tesis.resumen(s)["resueltas_recientes"] == []
        assert tesis.crear_desde_previsiones(
            s, _decision(s), [{"ticker": "AAA", "texto": "x", "objetivo": 120,
                               "invalidacion": 90, "fecha_limite": "2027-03-31"}], HOY) == []


def _prev(**kw) -> dict:
    base = {"ticker": "AAA", "texto": "subirá", "objetivo": 120, "invalidacion": 90,
            "fecha_limite": "2027-03-31", "confianza": "high"}
    base.update(kw)
    return base


def test_crear_usa_la_referencia_del_codigo_y_no_la_del_modelo(
        sesion_agente: Session) -> None:
    s = sesion_agente
    _cierres(s, "AAA", [(CREA - timedelta(days=3), "98"), (CREA, "100")])
    did = _decision(s)
    creadas = tesis.crear_desde_previsiones(
        s, did, [_prev(precio_referencia=999)], HOY)
    assert len(creadas) == 1
    f = s.execute(text("select precio_referencia, fecha_referencia, confianza, estado "
                       "from agente.tesis where decision_id = :d"), {"d": did}).one()
    assert (f.precio_referencia, f.fecha_referencia, f.confianza, f.estado) == (
        Decimal("100"), CREA, "alta", "abierta")


def test_crear_acepta_la_tesis_bajista_y_la_confianza_en_espanol(
        sesion_agente: Session) -> None:
    s = sesion_agente
    _cierres(s, "AAA", [(CREA, "100")])
    did = _decision(s)
    creadas = tesis.crear_desde_previsiones(
        s, did, [_prev(objetivo=80, invalidacion=110, confianza="baja")], HOY)
    assert len(creadas) == 1
    f = s.execute(text("select objetivo, invalidacion, confianza from agente.tesis "
                       "where decision_id = :d"), {"d": did}).one()
    assert (f.objetivo, f.invalidacion, f.confianza) == (Decimal("80"), Decimal("110"), "baja")


def test_objetivo_e_invalidacion_del_mismo_lado_se_rechazan_con_evento(
        sesion_agente: Session) -> None:
    s = sesion_agente
    _cierres(s, "AAA", [(CREA, "100")])
    did = _decision(s)
    assert tesis.crear_desde_previsiones(s, did, [_prev(objetivo=95)], HOY) == []
    ev = _eventos_tesis(s, "tesis_invalida")
    assert len(ev) == 1 and ev[0].ticker == "AAA"
    n = s.execute(text("select count(*) from agente.decisiones where id = :d"),
                  {"d": did}).scalar_one()
    assert n == 1  # la decisión queda guardada aunque la tesis no valga


@pytest.mark.parametrize("item", [
    {"ticker": "AAA", "texto": "solo texto"},
    _prev(objetivo="abc"),
    _prev(objetivo=-120),
    _prev(objetivo=True),
    _prev(invalidacion=0),
    _prev(fecha_limite="2026-11-17"),
    _prev(fecha_limite="2026-11-16"),
    _prev(fecha_limite="2027-11-18"),
    _prev(fecha_limite="no-es-fecha"),
    _prev(objetivo=100),
    _prev(invalidacion=100),
])
def test_previsiones_no_medibles_no_crean_tesis(sesion_agente: Session, item: dict) -> None:
    s = sesion_agente
    _cierres(s, "AAA", [(CREA, "100")])
    did = _decision(s)
    assert tesis.crear_desde_previsiones(s, did, [item], HOY) == []
    assert len(_eventos_tesis(s, "tesis_invalida")) == 1


def test_sin_cierre_guardado_no_hay_referencia(sesion_agente: Session) -> None:
    s = sesion_agente
    did = _decision(s)
    assert tesis.crear_desde_previsiones(s, did, [_prev()], HOY) == []
    assert len(_eventos_tesis(s, "tesis_invalida")) == 1


def test_sin_confianza_queda_en_media(sesion_agente: Session) -> None:
    s = sesion_agente
    _cierres(s, "AAA", [(CREA, "100")])
    item = _prev()
    del item["confianza"]
    did = _decision(s)
    tesis.crear_desde_previsiones(s, did, [item], HOY)
    confianza = s.execute(text("select confianza from agente.tesis where decision_id = :d"),
                          {"d": did}).scalar_one()
    assert confianza == "media"


def test_resumen_acota_las_resueltas_y_cuenta_el_registro(sesion_agente: Session) -> None:
    s = sesion_agente
    for i in range(12):
        _tesis_base(s, ticker=f"T{i}")
    _tesis_base(s, ticker="ABIERTA")
    _cierres(s, "SPY", [(CREA, "500")])
    for i in range(12):
        _cierres(s, f"T{i}", [(D1, "130")])
    tesis.puntuar(s, D1)
    r = tesis.resumen(s)
    assert r["registro"]["abiertas"] == 1
    assert r["registro"]["acertadas"] == 12
    assert r["registro"]["acierto"] == Decimal("1")
    assert len(r["resueltas_recientes"]) == 10
    assert all(x["estado"] == "acertada" for x in r["resueltas_recientes"])


def test_los_tickers_con_tesis_abiertas_entran_en_la_carga(sesion_agente: Session) -> None:
    s = sesion_agente
    _tesis_base(s, ticker="ZZT")
    assert "ZZT" in tesis.tickers_abiertos(s)
    assert "ZZT" in tareas.tickers_vigilados(s)


class Falso:
    """Proveedor falso como el de `test_ciclo`, sin red ni coste real."""

    def __init__(self, respuestas: list, coste: float = 0.01) -> None:
        self.respuestas = [r if isinstance(r, str) else json.dumps(r) for r in respuestas]
        self.coste = coste
        self.llamadas: list[tuple[str, str]] = []
        self._acumulado = 0.0

    @property
    def usage(self) -> dict:
        return {"cost_usd": self._acumulado}

    def chat(self, system: str, user: str, **_: object) -> str:
        self.llamadas.append((system, user))
        self._acumulado += self.coste
        return self.respuestas.pop(0)

    def chat_con_herramientas(self, mensajes: list, herramientas_: list | None = None,
                              **_: object) -> dict:
        self.llamadas.append(("", json.dumps(mensajes, ensure_ascii=False)))
        self._acumulado += self.coste
        texto = self.respuestas.pop(0)
        try:
            obj = json.loads(texto)
        except ValueError:
            obj = None
        if isinstance(obj, dict) and isinstance(obj.get("tool"), str):
            llamada = {"id": f"call_{len(self.llamadas)}", "type": "function",
                       "function": {"name": obj["tool"],
                                    "arguments": json.dumps(obj.get("args") or {})}}
            return {"content": "", "tool_calls": [llamada],
                    "mensaje": {"role": "assistant", "content": None, "tool_calls": [llamada]}}
        return {"content": texto, "tool_calls": [], "mensaje": {"role": "assistant",
                                                               "content": texto}}


@pytest.fixture(autouse=True)
def _entorno(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "commission_per_share", 0.005)
    monkeypatch.setattr(settings, "commission_min", 1)
    monkeypatch.setattr(settings, "commission_max_pct", 1)

    def ejecutar(s, nombre, args, ctx):  # noqa: ANN001, ARG001
        return {"caja": "5000", "posiciones": []} if nombre == "portfolio" else {"error": "x"}
    monkeypatch.setattr(herramientas, "ejecutar", ejecutar)
    monkeypatch.setattr(herramientas, "describir", lambda: "- price(ticker): last price")


def _preparar(s: Session) -> herramientas.Contexto:
    libro.abrir_libro(s, HOY)
    libro.guardar_precios(s, "AAA", [(HOY, None, None, None, Decimal("100"), 1)])
    ej = tareas.reclamar(s, Tarea.DESPERTAR, HOY)
    assert ej is not None
    return herramientas.Contexto(hoy=HOY, ejecucion_id=ej.id)


def _nada(previsiones: list) -> dict:
    return {"decision": {"tipo": "nada", "razonamiento": "sin operar",
                         "previsiones": previsiones}}


def test_la_decision_guarda_su_tesis_medible(sesion_agente: Session) -> None:
    s = sesion_agente
    ctx = _preparar(s)
    agente = Falso([FILOSOFIA, _nada([_prev()])])
    d = ciclo.despertar(s, HOY, llm=agente, revisor_llm=Falso([]), ctx=ctx)
    assert d is not None and d.id is not None
    f = s.execute(text("select ticker, precio_referencia, objetivo from agente.tesis "
                       "where decision_id = :d"), {"d": d.id}).one()
    assert (f.ticker, f.precio_referencia, f.objetivo) == ("AAA", Decimal("100"),
                                                          Decimal("120"))


def test_la_decision_se_guarda_aunque_su_tesis_sea_invalida(
        sesion_agente: Session) -> None:
    s = sesion_agente
    ctx = _preparar(s)
    agente = Falso([FILOSOFIA, _nada([_prev(objetivo=95)])])
    d = ciclo.despertar(s, HOY, llm=agente, revisor_llm=Falso([]), ctx=ctx)
    assert d is not None and d.id is not None
    assert s.execute(text("select count(*) from agente.tesis")).scalar_one() == 0
    assert len(_eventos_tesis(s, "tesis_invalida")) == 1
    # El contexto del ciclo siguiente enseña el registro de tesis.
    agente2 = Falso([_nada([])])
    ciclo.despertar(s, HOY, llm=agente2, revisor_llm=Falso([]), ctx=ctx)
    assert "measurable theses" in agente2.llamadas[0][1]


def test_el_ciclo_puntua_tras_cargar_los_precios_del_dia(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, CREA)
    _tesis_base(s)
    ej = tareas.reclamar(s, Tarea.DESPERTAR, D1)
    assert ej is not None
    barras = {"AAA": [
        Barra(CREA, None, None, None, Decimal("100"), 1, Decimal("0"), Decimal("1")),
        Barra(D1, None, None, None, Decimal("121"), 1, Decimal("0"), Decimal("1"))]}
    tareas.hacer_despertar(s, ej, D1, lambda tickers, desde: barras)
    s.flush()
    estado = s.execute(text("select estado from agente.tesis")).scalar_one()
    assert estado == "acertada"


def test_resumen_lista_las_abiertas_y_cuenta_las_caducadas(
        sesion_agente: Session) -> None:
    s = sesion_agente
    _tesis_base(s, ticker="AAA", objetivo="120", invalidacion="90")
    _tesis_base(s, ticker="BBB", objetivo="80", invalidacion="110")
    _tesis_base(s, ticker="CCC", limite=D1)
    _cierres(s, "CCC", [(D1, "105")])
    tesis.puntuar(s, date(2026, 11, 19))
    r = tesis.resumen(s)
    assert r["registro"]["caducadas"] == 1
    assert r["registro"]["abiertas"] == 2
    assert r["abiertas_detalle"] == [
        {"ticker": "AAA", "objetivo": Decimal("120"), "invalidacion": Decimal("90"),
         "fecha_limite": LIMITE.isoformat(), "confianza": "media"},
        {"ticker": "BBB", "objetivo": Decimal("80"), "invalidacion": Decimal("110"),
         "fecha_limite": LIMITE.isoformat(), "confianza": "media"},
    ]


def test_no_crea_una_segunda_tesis_abierta_identica(sesion_agente: Session) -> None:
    s = sesion_agente
    _cierres(s, "AAA", [(CREA, "100")])
    assert len(tesis.crear_desde_previsiones(s, _decision(s), [_prev()], HOY)) == 1
    assert tesis.crear_desde_previsiones(s, _decision(s), [_prev()], HOY) == []
    assert s.execute(text("select count(*) from agente.tesis")).scalar_one() == 1
    ev = _eventos_tesis(s, "tesis_invalida")
    assert len(ev) == 1 and "duplicada" in ev[0].datos["motivo"]
    # Ni dos identicas en la misma decision; una distinta si vale.
    creadas = tesis.crear_desde_previsiones(
        s, _decision(s), [_prev(objetivo=130), _prev(objetivo=130)], HOY)
    assert len(creadas) == 1
    assert s.execute(text("select count(*) from agente.tesis")).scalar_one() == 2
