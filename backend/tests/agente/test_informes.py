"""Informe de sesión del agente: cifras por código, texto validado y fallback."""

from __future__ import annotations

import json
import uuid
from datetime import date, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.agente import ciclo, informes, libro
from app.agente.models import Decision, Ejecutada, Orden, Tesis
from app.ledger.money import D

NY = ZoneInfo("America/New_York")
D0 = date(2026, 12, 17)
D1 = date(2026, 12, 18)
ANTES = date(2026, 12, 16)
LIMITE = date(2027, 3, 31)


def _decision(s: Session, fecha: date = D0, tipo: str = "nada",
              propuesta: dict | None = None, razonamiento: str = "razón") -> Decision:
    d = Decision(fecha_ny=fecha, tipo=tipo, propuesta=propuesta or {},
                 razonamiento=razonamiento, modelo="prueba")
    s.add(d)
    s.flush()
    return d


def _precios(s: Session, ticker: str, filas: list[tuple[date, str]]) -> None:
    libro.guardar_precios(s, ticker, [
        (d, None, None, None, Decimal(c), 1) for d, c in filas])


def _orden_ejecutada(s: Session, decision_id: int, ticker: str, lado: str,
                     acciones: str, precio: str, comision: str = "1",
                     cuando: datetime = datetime(2026, 12, 18, 9, 35, tzinfo=NY)) -> Orden:
    o = Orden(decision_id=decision_id, ticker=ticker, lado=lado,
              acciones=Decimal(acciones), fecha_objetivo=D1,
              clave=uuid.uuid4().hex, estado="ejecutada")
    s.add(o)
    s.flush()
    s.add(Ejecutada(orden_id=o.id, ejecutada_en=cuando, acciones=Decimal(acciones),
                    precio=Decimal(precio), comision=Decimal(comision)))
    s.flush()
    return o


def _tesis(s: Session, decision_id: int, ticker: str, estado: str = "abierta",
           precio_ref: str = "100", decision_fecha: date = ANTES,
           retorno_ticker: str | None = None, retorno_spy: str | None = None,
           fecha_resolucion: date | None = None) -> Tesis:
    t = Tesis(decision_id=decision_id, ticker=ticker, texto="",
              precio_referencia=Decimal(precio_ref), fecha_referencia=decision_fecha,
              objetivo=Decimal("120"), invalidacion=Decimal("90"),
              fecha_limite=LIMITE, confianza="media", estado=estado,
              fecha_resolucion=fecha_resolucion,
              precio_resolucion=Decimal("121") if fecha_resolucion else None,
              retorno_ticker=(None if retorno_ticker is None
                              else Decimal(retorno_ticker)),
              retorno_spy=None if retorno_spy is None else Decimal(retorno_spy))
    s.add(t)
    s.flush()
    return t


def _escenario_compra(s: Session) -> Decision:
    libro.abrir_libro(s, D0)
    _precios(s, "AAA", [(D0, "100"), (D1, "99")])
    _precios(s, "SPY", [(D0, "500"), (D1, "510")])
    libro.guardar_valor_diario(s, D0)
    d = _decision(s, D0, tipo="operar", razonamiento="Compré AAA por su margen.",
                  propuesta={"operaciones": [
                      {"ticker": "AAA", "lado": "compra", "tesis": "margen sólido",
                       "ruptura": "cae el margen"}]})
    _orden_ejecutada(s, d.id, "AAA", "compra", "10", "100", "1")
    return d


def test_sin_operaciones_genera_nota_de_tres_lineas_sin_llamar_al_modelo(
        sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, D0)
    _precios(s, "SPY", [(D0, "500")])
    d = _decision(s, D0)
    llamadas: list[tuple[str, str]] = []

    def redactar(system: str, user: str) -> str:
        llamadas.append((system, user))
        return "no se debe llamar"

    inf = informes.generar(s, D0, d.id, redactar)
    assert inf is not None
    assert (inf.tipo, inf.estado, inf.decision_id, inf.fecha_ny) == (
        "decision", "publicado", d.id, D0)
    assert llamadas == []
    assert len(inf.cuerpo.splitlines()) == 3
    assert "no ejecuté ninguna operación" in inf.cuerpo
    assert inf.cifras["n_operaciones"] == 0
    assert inf.cifras["cartera"]["valor_total"] == "5000.00"
    assert inf.cifras["cartera"]["rentabilidad_pct"] == "0.00"
    assert inf.cifras["cartera"]["spy_pct"] == "0.00"
    assert inf.cifras["cartera"]["caida_maxima_pct"] == "0.00"
    rid = inf.id
    otra = informes.generar(s, D0, d.id, redactar)
    assert otra is not None and otra.id == rid and llamadas == []
    assert s.execute(text("select count(*) from agente.informes where decision_id = :d"),
                     {"d": d.id}).scalar_one() == 1


def test_no_genera_hasta_que_las_ordenes_se_ejecutan(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, D0)
    _precios(s, "AAA", [(D0, "100"), (D1, "99")])
    _precios(s, "SPY", [(D0, "500"), (D1, "510")])
    d = _decision(s, D0, tipo="operar")
    o = Orden(decision_id=d.id, ticker="AAA", lado="compra", acciones=Decimal("10"),
              fecha_objetivo=D1, clave="pendiente-1", estado="pendiente")
    s.add(o)
    s.flush()
    llamadas: list[tuple[str, str]] = []

    def redactar(system: str, user: str) -> str:
        llamadas.append((system, user))
        return "Compramos 10 acciones de AAA."

    assert informes.generar(s, D1, d.id, redactar) is None
    assert llamadas == []
    assert s.execute(text("select count(*) from agente.informes where decision_id = :d"),
                     {"d": d.id}).scalar_one() == 0
    o.estado = "ejecutada"
    s.add(Ejecutada(orden_id=o.id, ejecutada_en=datetime(2026, 12, 18, 9, 35, tzinfo=NY),
                    acciones=Decimal("10"), precio=Decimal("100"), comision=Decimal("1")))
    s.flush()
    inf = informes.generar(s, D1, d.id, lambda system, user: "Compré 10 acciones de AAA.")
    assert inf is not None and inf.estado == "publicado"
    assert len(llamadas) == 0  # la lambda nueva no se llama si ya existe o no toca


def test_genera_informe_con_cifras_y_es_idempotente(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, D0)
    _precios(s, "AAA", [(D0, "100"), (D1, "99")])
    _precios(s, "BBB", [(ANTES, "100"), (D1, "105")])
    _precios(s, "SPY", [(D0, "500"), (D1, "510")])
    libro.guardar_valor_diario(s, D0)
    d = _decision(s, D0, tipo="operar", razonamiento="Compré AAA por su margen.",
                  propuesta={"operaciones": [
                      {"ticker": "AAA", "lado": "compra", "tesis": "margen sólido",
                       "ruptura": "cae el margen"}]})
    _orden_ejecutada(s, d.id, "AAA", "compra", "10", "100", "1")
    previa = _decision(s, ANTES)
    _tesis(s, previa.id, "BBB", "abierta")
    _tesis(s, previa.id, "CCC", "acertada", retorno_ticker="0.2",
           retorno_spy="0.1", fecha_resolucion=D0)
    _tesis(s, previa.id, "DDD", "fallida", retorno_ticker="-0.1",
           retorno_spy="0.05", fecha_resolucion=date(2026, 12, 15))
    _tesis(s, d.id, "AAA", "abierta")  # la tesis de esta sesión no es anterior
    texto = (
        "El 17-dic-2026 compré 10 acciones de AAA a 100,00 $, por un importe de "
        "1.000,00 $. La cartera vale 4.989,00 $: rentabilidad del -0,22 % frente al "
        "2,00 % del S&P 500 en las mismas fechas, con una caída máxima del 0,22 %. "
        "La tesis anterior de BBB va por un 5,00 % y la de CCC acertó con un 20,00 %.")
    llamadas: list[tuple[str, str]] = []

    def redactar(system: str, user: str) -> str:
        llamadas.append((system, user))
        return texto

    inf = informes.generar(s, D1, d.id, redactar, modelo="falso-modelo")
    assert inf is not None
    assert (inf.estado, inf.cuerpo, inf.modelo, inf.fecha_ny) == (
        "publicado", texto, "falso-modelo", D0)
    assert "AAA" in inf.titulo and D0.isoformat() in inf.titulo
    assert len(llamadas) == 1
    assert llamadas[0][0] == informes.SYSTEM_INFORME
    assert "Compré AAA por su margen" in llamadas[0][1]
    assert "margen sólido" in llamadas[0][1]
    c = inf.cifras["cartera"]
    assert c["valor_total"] == "4989.00"
    assert c["caja"] == "3999.00"
    assert c["valor_posiciones"] == "990.00"
    assert c["valor_maximo"] == "5000.00"
    assert c["rentabilidad_pct"] == "-0.22"
    assert c["spy_pct"] == "2.00"
    assert c["diferencia_pct"] == "-2.22"
    assert c["caida_maxima_pct"] == "0.22"
    assert inf.cifras["operaciones"] == [{
        "ticker": "AAA", "lado": "compra", "acciones": "10.0000",
        "precio": "100.0000", "importe": "1000.00", "comision": "1.00"}]
    assert inf.cifras["n_operaciones"] == 1
    t = inf.cifras["tesis_anteriores"]
    assert (t["abiertas"], t["acertadas"], t["fallidas"], t["caducadas"], t["total"]) == (
        1, 1, 1, 0, 3)
    assert t["acierto_pct"] == "50.00"
    assert t["detalle_abiertas"][0]["ticker"] == "BBB"
    assert t["detalle_abiertas"][0]["retorno_actual_pct"] == "5.00"
    assert t["detalle_abiertas"][0]["precio_actual"] == "105.0000"
    assert t["resueltas_recientes"][0]["ticker"] == "CCC"
    assert t["resueltas_recientes"][0]["retorno_ticker_pct"] == "20.00"
    assert t["resueltas_recientes"][0]["retorno_spy_pct"] == "10.00"
    assert "?" not in informes.SYSTEM_INFORME
    assert "—" not in informes.SYSTEM_INFORME and "–" not in informes.SYSTEM_INFORME
    otra = informes.generar(s, D1, d.id,
                            lambda system, user: "inventado 99,99 %", modelo="otro")
    assert otra is not None and otra.id == inf.id
    assert otra.cuerpo == texto and otra.modelo == "falso-modelo"
    assert len(llamadas) == 1
    assert s.execute(text("select count(*) from agente.informes where decision_id = :d"),
                     {"d": d.id}).scalar_one() == 1


def test_ajusta_tesis_abierta_por_split_posterior(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, D0)
    _precios(s, "SPY", [(D0, "500"), (D1, "500")])
    _precios(s, "AAA", [(ANTES, "100"), (D0, "100"), (D1, "55")])
    s.execute(text("insert into agente.splits (ticker, fecha, ratio) values ('AAA', :f, 2)"),
              {"f": D1})
    s.flush()
    d = _decision(s, D0)
    previa = _decision(s, ANTES)
    _tesis(s, previa.id, "AAA", "abierta", decision_fecha=ANTES)
    inf = informes.generar(s, D1, d.id, None)
    assert inf is not None
    t = inf.cifras["tesis_anteriores"]["detalle_abiertas"][0]
    assert t["precio_actual"] == "110.0000"
    assert t["retorno_actual_pct"] == "10.00"


def test_rechaza_cifra_inventada_y_guarda_borrador_con_evento(
        sesion_agente: Session) -> None:
    s = sesion_agente
    d = _escenario_compra(s)
    llamadas: list[tuple[str, str]] = []

    def redactar(system: str, user: str) -> str:
        llamadas.append((system, user))
        return "Hoy compré AAA a 100,00 $ y la cartera subió un 4,75 %."

    inf = informes.generar(s, D1, d.id, redactar, modelo="malo", ejecucion_id=None)
    assert inf is not None
    assert inf.estado == "borrador"
    assert inf.modelo == "malo"
    assert "4,75" not in inf.cuerpo
    assert "Compré 10,0000 acciones de AAA" in inf.cuerpo
    assert len(inf.cuerpo.splitlines()) == 3
    ev = s.execute(text(
        "select datos from agente.eventos where origen = 'informes' "
        "and tipo = 'informe_no_publicado'")).all()
    assert len(ev) == 1
    datos = ev[0].datos
    assert datos["decision_id"] == d.id
    assert "4,75" in datos["numeros_fuera"]
    assert "4,75" in datos["motivo"]
    otra = informes.generar(s, D1, d.id, redactar)
    assert otra is not None and otra.id == inf.id and otra.estado == "borrador"
    assert len(llamadas) == 1


def test_rechaza_pregunta_al_dueno(sesion_agente: Session) -> None:
    s = sesion_agente
    d = _escenario_compra(s)
    inf = informes.generar(
        s, D1, d.id,
        lambda system, user: "Compré 10 acciones de AAA a 100,00 $. ¿Las mantengo?")
    assert inf is not None and inf.estado == "borrador"
    ev = s.execute(text(
        "select datos from agente.eventos where origen = 'informes' "
        "and tipo = 'informe_no_publicado'")).one()
    assert "pregunta" in ev.datos["motivo"]
    assert ev.datos["numeros_fuera"] == []


def test_rechaza_texto_vacio(sesion_agente: Session) -> None:
    s = sesion_agente
    d = _escenario_compra(s)
    inf = informes.generar(s, D1, d.id, lambda system, user: "   ")
    assert inf is not None and inf.estado == "borrador"
    ev = s.execute(text(
        "select datos from agente.eventos where origen = 'informes' "
        "and tipo = 'informe_no_publicado'")).one()
    assert "vacío" in ev.datos["motivo"]


_CIFRAS = {
    "fecha_sesion": "2026-12-17",
    "operaciones": [{"ticker": "AAA", "lado": "compra", "acciones": "10.0000",
                     "precio": "100.5000", "importe": "1005.00", "comision": "1.00"}],
    "n_operaciones": 1, "n_compras": 1, "n_ventas": 0,
    "cartera": {"valor_total": "5023.84", "rentabilidad_pct": "0.48",
                "spy_pct": "1.20", "diferencia_pct": "-0.72",
                "caida_maxima_pct": "0.00"},
    "tesis_anteriores": {"abiertas": 2, "acertadas": 1, "fallidas": 1,
                         "caducadas": 0, "total": 4, "acierto_pct": "50.00"},
}


@pytest.mark.parametrize("texto", [
    "La cartera vale 5.023,84 $.",
    "Subió un 0,48 % frente al 1,20 % del S&P 500.",
    "El 17 de diciembre de 2026 cerré la sesión.",
    "La fecha límite es 2026-12-31.",
    "El 17/12/2026 y el 17-dic-2026.",
    "Compré 10 acciones y revisé 2 tesis abiertas.",
    "El precio fue 100,50 $ y el importe 1.005,00 $.",
    "La diferencia fue -0,72 % (0,72 puntos por debajo).",
    "La comisión fue 1,00 $ y el acierto del 50,00 %.",
    "Menciono el S&P 500 sin que sea una cifra propia.",
])
def test_numeros_aceptados(sesion_agente: Session, texto: str) -> None:
    assert informes.numeros_no_provistos(texto, _CIFRAS) == []


@pytest.mark.parametrize("texto,mala", [
    ("Subió un 4,75 %.", "4,75"),
    ("La cartera vale 9.999,99 $.", "9.999,99"),
    ("Compré 25 acciones.", "25"),
    ("El precio fue 101,37 $.", "101,37"),
    ("Quedan 15 días.", "15"),
    ("Fueron 12 operaciones.", "12"),
    ("Gasté 5 $ en comisiones.", "5"),
    ("El margen fue 2,50 %.", "2,50"),
    ("El S&P 500 subió un 3,33 %.", "3,33"),
])
def test_numeros_rechazados(sesion_agente: Session, texto: str, mala: str) -> None:
    assert informes.numeros_no_provistos(texto, _CIFRAS) == [mala]


def test_usa_el_mismo_cliente_y_contabilidad_de_gasto_del_agente(
        sesion_agente: Session) -> None:
    s = sesion_agente
    d = _escenario_compra(s)

    class Falso:
        def __init__(self) -> None:
            self.uso = 0.0
            self.llamadas: list[tuple[str, str]] = []

        @property
        def usage(self) -> dict:
            return {"cost_usd": self.uso}

        def chat(self, system: str, user: str, **_: object) -> str:
            self.llamadas.append((system, user))
            self.uso += 0.02
            return ("Compré 10 acciones de AAA a 100,00 $ por un importe de "
                    "1.000,00 $.")

        def chat_con_herramientas(self, mensajes: list, *_a: object, **_k: object) -> dict:
            self.llamadas.append((mensajes[0]["content"], mensajes[1]["content"]))
            self.uso += 0.02
            return {"content": "Compré 10 acciones de AAA a 100,00 $ por un importe de "
                               "1.000,00 $.", "tool_calls": [], "mensaje": {}}

    llm = Falso()
    g = ciclo.Presupuesto(s, D1, None, D("0"))
    inf = informes.generar(
        s, D1, d.id,
        lambda system, user: g.llamar_prosa(llm, "falso-flash", system, user, etapa="informe"),
        modelo="falso-flash")
    s.flush()
    assert inf is not None and inf.estado == "publicado"
    assert len(llm.llamadas) == 1 and llm.llamadas[0][0] == informes.SYSTEM_INFORME
    assert g.gastado == D("0.02")
    gasto = s.execute(text(
        "select tipo, proveedor, modelo, coste_usd from agente.gasto "
        "where tipo = 'ia' and modelo = 'falso-flash'")).one()
    assert (gasto.tipo, gasto.proveedor) == ("ia", "deepseek")
    assert gasto.coste_usd == D("0.02")
    guardada = s.execute(text(
        "select etapa, modelo, coste_usd, ok from agente.llamadas_modelo "
        "where etapa = 'informe' and modelo = 'falso-flash'")).one()
    assert (guardada.etapa, guardada.coste_usd, guardada.ok) == (
        "informe", D("0.02"), True)
    assert json.loads(json.dumps(inf.cifras))["cartera"]["valor_total"] == "4989.00"


def test_si_el_modelo_falla_queda_la_nota_de_codigo_en_borrador(
        sesion_agente: Session) -> None:
    s = sesion_agente
    d = _escenario_compra(s)

    def redactar(system: str, user: str) -> str:
        raise ciclo.Fallo("proveedor: HTTPStatusError: 400")

    inf = informes.generar(s, D1, d.id, redactar, modelo="falso-flash")
    s.flush()
    assert inf is not None and inf.estado == "borrador"
    assert "acciones de AAA" in inf.cuerpo
    evento = s.execute(text(
        "select datos from agente.eventos where tipo = 'informe_no_publicado' "
        "and datos->>'decision_id' = :d"), {"d": str(d.id)}).one()
    assert "no redactó" in evento[0]["motivo"]
