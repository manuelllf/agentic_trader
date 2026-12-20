"""Pruebas de mejoras P0, P1 y P2 del agente (esquemas, revisor, límites, caché y aprendizaje)."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.agente import ciclo, herramientas, libro, limites, memoria, puerta, revisor
from app.agente.config import ajustes
from app.agente.models import Decision as DecisionFila
from app.agente.models import Ficha, LlamadaModelo, Precio, Universo

HOY = date(2026, 12, 4)


def test_esquema_search_universe_sin_requeridos_y_arrays_con_items() -> None:
    esquemas = {e["function"]["name"]: e["function"]["parameters"]
                for e in herramientas.esquemas_nativos()}
    assert esquemas["search_universe"]["required"] == []
    assert esquemas["news"]["required"] == ["query"]
    assert esquemas["watch"]["properties"]["levels"]["items"] == {"type": "object"}
    assert esquemas["valuation"]["properties"]["scenarios"]["items"] == {"type": "object"}
    assert esquemas["propose_lesson"]["properties"]["decision_ids"]["items"] == {"type": "integer"}


def test_revisor_tolera_markdown_fences() -> None:
    class FakeLLM:
        def chat(self, system: str, user: str) -> str:  # noqa: ARG002
            return '```json\n{"verdict": "approve", "reason": "Todo coherente"}\n```'

    veredicto, motivo = revisor.juzgar("sys", "usr", FakeLLM())
    assert veredicto == "aprobada"
    assert motivo == "Todo coherente"


def test_condicion_venta_acepta_claves_ingles_y_min_10_chars() -> None:
    ficha_en = {"exits": "Sell if forward PE > 35", "break": "Margin falls below 10%"}
    assert limites.comprobar_condicion_de_venta("AAA", "forward PE > 35", ficha_en) == []
    assert limites.comprobar_condicion_de_venta("AAA", "Margin falls below 10%", ficha_en) == []
    assert limites.comprobar_condicion_de_venta("AAA", "short", ficha_en) != []


def test_tope_coste_por_ciclo_principal_y_candidata(sesion_agente: Session) -> None:
    class Dummy:
        def chat_con_herramientas(self, mensajes, herr, **kw):  # noqa: ANN001, ARG002
            return {"content": "{}", "tool_calls": [], "mensaje": {"role": "assistant"}}

    # Principal: tope 0,50 USD.
    g_ppal = ciclo.Presupuesto(sesion_agente, HOY, None, Decimal("0"))
    assert g_ppal.tope_ciclo == Decimal("0.50")
    g_ppal.gastado_ciclo = Decimal("0.495")
    with pytest.raises(ciclo.SinPresupuesto):
        g_ppal.llamar_herramientas(Dummy(), ajustes.modelo, [{"role": "user", "content": "hi"}],
                                   None)

    # Candidata: tope 0,15 USD.
    g_cand = ciclo.Presupuesto(sesion_agente, HOY, None, Decimal("0"),
                               tope_ciclo=ajustes.coste_max_ciclo_candidata_usd)
    assert g_cand.tope_ciclo == Decimal("0.15")
    g_cand.gastado_ciclo = Decimal("0.145")
    with pytest.raises(ciclo.SinPresupuesto):
        g_cand.llamar_herramientas(Dummy(), ajustes.modelo, [{"role": "user", "content": "hi"}],
                                   None)


def test_candidata_sombra_escribe_ficha_temporal_en_memoria(sesion_agente: Session) -> None:
    ctx = herramientas.Contexto(hoy=HOY, solo_lectura=True)
    res = herramientas.ejecutar(
        sesion_agente, "card_write",
        {"ticker": "NEWCO", "content": {
            "tesis": "ok", "salidas": "PER > 30",
            "ruptura": "Si el margen operativo cae por debajo del 10% en dos trimestres seguidos."},
         "certainty": "conjetura"},
        ctx,
    )
    assert res["temporary"] is True
    assert ciclo._tiene_ficha(sesion_agente, "NEWCO", ctx) is True
    assert sesion_agente.get(Ficha, "NEWCO") is None
    leida = herramientas.ejecutar(sesion_agente, "card_read", {"ticker": "NEWCO"}, ctx)
    assert leida["exists"] is True and leida["temporary"] is True


def test_news_cache_expira_tras_12_horas(sesion_agente: Session) -> None:
    llamadas = 0

    def buscar(q: str, f: str) -> list[dict]:  # noqa: ARG001
        nonlocal llamadas
        llamadas += 1
        return [{"title": f"Noticia {llamadas}", "url": f"https://ex.com/{llamadas}",
                 "description": "texto", "published": "2026-12-04"}]

    ctx = herramientas.Contexto(hoy=HOY, buscar=buscar)
    r1 = herramientas.ejecutar(sesion_agente, "news", {"query": "ASML earnings"}, ctx)
    r2 = herramientas.ejecutar(sesion_agente, "news", {"query": "ASML earnings"}, ctx)
    assert r1["cached"] is False and r2["cached"] is True and llamadas == 1

    # Envejecemos la caché 13 horas: debe volver a consultar Brave en vivo.
    clave = ("asml earnings", "month")
    vieja = datetime.now(UTC) - timedelta(hours=13)
    ctx.noticias_cache[clave] = (vieja, ctx.noticias_cache[clave][1])
    r3 = herramientas.ejecutar(sesion_agente, "news", {"query": "ASML earnings"}, ctx)
    assert r3["cached"] is False and llamadas == 2


def test_simulacion_secuencial_rebalanceo_y_tope_compras(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, HOY)
    for t in ("AAA", "BBB"):
        s.add(Precio(ticker=t, fecha=HOY, cierre=Decimal("100")))
        s.add(Ficha(ticker=t, contenido={"tesis": "t", "salidas": "vender si cae de 80",
                                         "ruptura": "perdida de clientes clave"},
                    certeza="confirmada"))
    s.flush()

    # Dos compras de 3000 USD cada una sobre 5000 USD de caja: la segunda debe fallar por caja.
    d = ciclo.Decision.model_validate({
        "tipo": "operar",
        "razonamiento": "dos compras",
        "operaciones": [
            {"ticker": "AAA", "lado": "compra", "importe": 1400, "tesis": "t",
             "supuestos": "s", "salidas": "sal", "ruptura": "rup",
             "contraargumento": "El margen puede caer por debajo del 15% si sube el coste.",
             "prevision_12m": "p"},
            {"ticker": "BBB", "lado": "compra", "importe": 4000, "tesis": "t",
             "supuestos": "s", "salidas": "sal", "ruptura": "rup",
             "contraargumento": "El margen puede caer por debajo del 15% si sube el coste.",
             "prevision_12m": "p"},
        ],
    })
    viol = ciclo._violaciones(s, d, HOY)
    assert any(v["ticker"] == "BBB" and v["codigo"] == "caja_insuficiente" for v in viol)


def test_memoria_resultados_reales_y_indice_fichas(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, HOY)
    d0 = date(2026, 11, 20)
    s.add(Precio(ticker="AAA", fecha=d0, cierre=Decimal("100")))
    s.add(Precio(ticker="AAA", fecha=HOY, cierre=Decimal("120")))
    s.add(Precio(ticker="SPY", fecha=d0, cierre=Decimal("500")))
    s.add(Precio(ticker="SPY", fecha=HOY, cierre=Decimal("525")))
    s.add(Ficha(ticker="AAA", contenido={"tesis": "t", "salidas": "PER > 30", "ruptura": "deuda"},
                certeza="confirmada"))
    s.add(Universo(ticker="AAA", nombre="AAA Corp", sector="Tech", industria="Soft",
                   fuente_fecha=HOY))
    s.add(DecisionFila(
        fecha_ny=d0, tipo="operar", sombra=False,
        propuesta={"operaciones": [{"ticker": "AAA", "lado": "compra", "importe": 300}]},
        razonamiento="compro AAA", revisor_veredicto="aprobada", modelo="deepseek-flash",
    ))
    s.flush()

    rec = memoria.decisiones_recientes(s, hoy=HOY)
    assert rec[0]["operations"][0]["return_since_pct"] == 20.0
    assert rec[0]["operations"][0]["vs_spy_pct"] == 15.0

    idx = memoria.indice_fichas(s, {"AAA"})
    assert idx[0]["in_portfolio"] is True and idx[0]["salidas"] == "PER > 30"

    res = memoria.rendimiento_resumen(s, HOY)
    assert res["coverage"]["universe_companies"] == 1
    assert res["coverage"]["days_since_universe_search"] is None

    sim = puerta._simular_tramo(
        s, [{"date": d0.isoformat(), "type": "operar", "review": "aprobada",
             "operations": [{"ticker": "AAA", "lado": "compra"}]}], HOY,
    )
    assert sim["approved_trades"] == 1 and sim["avg_return_pct"] == 20.0


def test_migracion_009_columnas_tokens_en_llamadas_modelo(sesion_agente: Session) -> None:
    s = sesion_agente
    s.add(LlamadaModelo(
        etapa="agente", paso=1, modelo="deepseek-flash",
        enviado=[], respuesta="ok", coste_usd=Decimal("0.001"),
        prompt_tokens=1200, completion_tokens=300, cache_hit_tokens=800,
    ))
    s.flush()
    fila = s.execute(text(
        "select prompt_tokens, completion_tokens, cache_hit_tokens "
        "from agente.llamadas_modelo order by id desc limit 1")).first()
    assert tuple(fila) == (1200, 300, 800)


def test_ronda_correccion_conserva_rastro_en_usuario() -> None:
    rastro = [{"tool": "price", "args": {"tickers": ["AAA"]}, "resultado": {"ok": True}}]
    txt = ciclo._usuario("BASE", rastro, "Corrige el tamaño")
    assert "## Tool results so far" in txt
    assert json.dumps({"tickers": ["AAA"]}) in txt
    assert "Corrige el tamaño" in txt
