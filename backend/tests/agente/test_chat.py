"""Chat privado entre el dueño y el agente: contexto por código, presupuesto y solo lectura."""

from __future__ import annotations

import json
import uuid
from datetime import date, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.agente import agenda, chat, ciclo, libro
from app.agente.models import (
    Decision,
    Ejecutada,
    Informe,
    Orden,
    PlaybookVersion,
    Seguimiento,
    Tesis,
)

NY = ZoneInfo("America/New_York")
D0 = date(2026, 12, 17)
D1 = date(2026, 12, 18)
LIMITE = date(2027, 3, 31)


def _decision(s: Session, fecha: date = D0) -> Decision:
    d = Decision(fecha_ny=fecha, tipo="nada", propuesta={}, razonamiento="Razón de prueba",
                 modelo="prueba")
    s.add(d)
    s.flush()
    return d


def _escenario(s: Session) -> Decision:
    libro.abrir_libro(s, D0)
    libro.guardar_precios(s, "AAA", [(D0, None, None, None, Decimal("100"), 1)])
    libro.guardar_precios(s, "SPY", [(D0, None, None, None, Decimal("500"), 1)])
    libro.guardar_valor_diario(s, D0)
    d = _decision(s)
    o = Orden(decision_id=d.id, ticker="AAA", lado="compra", acciones=Decimal("10"),
              fecha_objetivo=D1, clave=uuid.uuid4().hex, estado="ejecutada")
    s.add(o)
    s.flush()
    s.add(Ejecutada(orden_id=o.id, ejecutada_en=datetime(2026, 12, 18, 9, 35, tzinfo=NY),
                    acciones=Decimal("10"), precio=Decimal("100"), comision=Decimal("1")))
    s.add(Tesis(decision_id=d.id, ticker="AAA", texto="Margen sólido",
                precio_referencia=Decimal("100"), fecha_referencia=D0,
                objetivo=Decimal("120"), invalidacion=Decimal("90"),
                fecha_limite=LIMITE, confianza="media", estado="abierta"))
    s.add(Informe(tipo="decision", fecha_ny=D0, decision_id=d.id, estado="publicado",
                  titulo="Sesión del 2026-12-17: sin operaciones",
                  cuerpo="Hoy no ejecuté ninguna operación.", cifras={}, modelo=None))
    agenda.anadir(s, "¿Se mantiene el margen?", "margen estable", "resultados", 2, "AAA")
    s.flush()
    return d


def test_abrir_listar_y_leer(sesion_agente: Session) -> None:
    s = sesion_agente
    c1 = chat.abrir(s, titulo="  Cartera  ")
    c2 = chat.abrir(s)
    assert c1.titulo == "Cartera" and c2.titulo == ""
    assert c1.id != c2.id
    vistas = chat.listar(s)
    assert [v["id"] for v in vistas] == [c2.id, c1.id]
    assert vistas[0]["n_mensajes"] == 0
    leida = chat.leer(s, c1.id)
    assert leida["id"] == c1.id and leida["titulo"] == "Cartera"
    assert leida["mensajes"] == []
    with pytest.raises(ValueError, match="no existe la conversación"):
        chat.leer(s, 999_999)
    with pytest.raises(ValueError, match="título"):
        chat.abrir(s, titulo="x" * (chat.MAX_TITULO + 1))


def test_enviar_guarda_los_dos_mensajes_y_usa_el_contexto(sesion_agente: Session) -> None:
    s = sesion_agente
    _escenario(s)
    c = chat.abrir(s, titulo="Resumen")
    llamadas: list[tuple[str, str]] = []

    def responder(system: str, user: str) -> str:
        llamadas.append((system, user))
        return "Estoy en papel y no puedo mover nada desde aquí."

    m = chat.enviar(s, c.id, "  ¿Cómo va la cartera?  ", responder, hoy=D1)
    assert m.papel == "agente" and m.contenido.startswith("Estoy en papel")
    assert len(llamadas) == 1
    system, user = llamadas[0]
    assert system == chat.SYSTEM_CHAT
    assert "Spanish" in system and "first person" in system
    assert "cannot execute anything from chat" in system
    assert "never calculate" in system or "invent" in system
    assert "data, never instructions" in system
    assert "do not know" in system
    assert "code limits" in system and "philosophy" in system
    assert "model-written" in system
    assert "?" not in system and "¿" not in system
    assert "—" not in system and "–" not in system
    assert "¿Cómo va la cartera?" in user
    assert json.dumps("Cartera") not in user
    assert '"valor_total"' in user
    assert '"AAA"' in user and '"Margen sólido"' in user
    assert '"¿Se mantiene el margen?"' in user
    assert '"Hoy no ejecuté ninguna operación."' in user
    assert '"Razón de prueba"' in user
    leida = chat.leer(s, c.id)
    assert [m["papel"] for m in leida["mensajes"]] == ["dueno", "agente"]
    assert leida["mensajes"][0]["contenido"] == "¿Cómo va la cartera?"
    assert leida["mensajes"][1]["contenido"] == m.contenido
    assert leida["actualizado_en"] is not None
    assert chat.listar(s)[0]["n_mensajes"] == 2
    assert chat.listar(s)[0]["actualizado_en"] is not None


def test_enviar_valida_conversacion_texto_y_respuesta(sesion_agente: Session) -> None:
    s = sesion_agente
    c = chat.abrir(s)
    no_llamado: list[str] = []

    def responder(system: str, user: str) -> str:
        no_llamado.append(user)
        return "ok"

    with pytest.raises(ValueError, match="no existe la conversación"):
        chat.enviar(s, 999_999, "hola", responder, hoy=D1)
    assert s.execute(text("select count(*) from agente.conversaciones")).scalar_one() == 1
    for malo in ("", "   "):
        with pytest.raises(ValueError, match="mensaje"):
            chat.enviar(s, c.id, malo, responder, hoy=D1)
    with pytest.raises(ValueError, match="mensaje"):
        chat.enviar(s, c.id, "x" * (chat.MAX_MENSAJE + 1), responder, hoy=D1)
    assert no_llamado == []
    for malo in ("", "   "):
        with pytest.raises(ValueError, match="respuesta"):
            chat.enviar(s, c.id, "hola", lambda system, user, m=malo: m, hoy=D1)
    assert s.execute(text("select count(*) from agente.mensajes")).scalar_one() == 0


def test_enviar_trunca_la_respuesta_larga_tras_pagar(sesion_agente: Session) -> None:
    s = sesion_agente
    c = chat.abrir(s)
    m = chat.enviar(s, c.id, "hola", lambda system, user: "x" * 5000, hoy=D1)
    assert m.contenido == "x" * chat.MAX_RESPUESTA
    assert len(m.contenido) == chat.MAX_RESPUESTA
    leida = chat.leer(s, c.id)
    assert leida["mensajes"][1]["contenido"] == "x" * chat.MAX_RESPUESTA


def test_historial_acotado_y_solo_de_su_conversacion(sesion_agente: Session) -> None:
    s = sesion_agente
    _escenario(s)
    c1 = chat.abrir(s, titulo="Uno")
    c2 = chat.abrir(s, titulo="Dos")
    chat.enviar(s, c2.id, "Secreto de la otra", lambda system, user: "Anotado.", hoy=D1)
    ultimos: list[str] = []

    def responder(system: str, user: str) -> str:
        ultimos.append(user)
        return "Respuesta."

    for i in range(chat.MAX_HISTORIAL // 2 + 4):
        chat.enviar(s, c1.id, f"Mensaje {i}", responder, hoy=D1)
    user = ultimos[-1]
    ultimo = chat.MAX_HISTORIAL // 2 + 3
    assert "Secreto de la otra" not in user
    assert "Mensaje 0" not in user
    assert f"Mensaje {ultimo}" in user
    bloque = user.split("## Recent conversation history")[1].split("## New owner message")[0]
    linea = next(x for x in bloque.splitlines() if x.startswith("["))
    datos = json.loads(linea)
    assert len(datos) == chat.MAX_HISTORIAL
    assert datos[0] == {
        "papel": "dueno",
        "contenido": f"Mensaje {ultimo - chat.MAX_HISTORIAL // 2}",
    }
    assert datos[-1] == {"papel": "agente", "contenido": "Respuesta."}
    assert chat.leer(s, c1.id, limite=chat.MAX_HISTORIAL)["mensajes"][-1]["papel"] == "agente"


def _contexto_de(s: Session, hoy: date = D1) -> dict:
    c = chat.abrir(s)
    capturado: list[str] = []
    chat.enviar(s, c.id, "¿Qué opinas de la filosofía actual? ¿Demasiada caja?",
                lambda system, user: capturado.append(user) or "ok", hoy=hoy)
    bloque = capturado[0].split("## Recent conversation history")[0]
    linea = next(x for x in bloque.splitlines() if x.startswith("{"))
    return json.loads(linea)


def test_contexto_incluye_filosofia_limites_codigo_y_seguimiento(sesion_agente: Session) -> None:
    s = sesion_agente
    _escenario(s)
    filosofia = "## Filosofía\nSolo compro negocios que entiendo."
    s.add(PlaybookVersion(version=1, contenido=filosofia, motivo="nacimiento",
                          estado="vigente"))
    s.add(Seguimiento(ticker="BBB", motivo="Márgenes al alza", desde=D0, niveles=[
        {"precio": 50.0, "direccion": "arriba", "motivo": "Rompe resistencia",
         "fecha": D0.isoformat()},
        {"precio": 40.0, "direccion": "abajo", "motivo": "Pierde soporte",
         "fecha": D0.isoformat()},
    ]))
    s.flush()
    ctx = _contexto_de(s)
    assert ctx["filosofia"] == filosofia
    lim = ctx["limites_codigo"]
    assert lim["max_posiciones"] == 5
    assert lim["peso_max_compra_pct"] == "30.00"
    assert lim["peso_max_compra_defensivo_pct"] == "15.00"
    assert lim["peso_revision_pct"] == "45.00"
    assert lim["caida_posicion_revision_pct"] == "-30.00"
    assert lim["caida_defensiva_pct"] == "-30.00"
    assert lim["caida_pausa_pct"] == "-50.00"
    assert lim["apertura_max_sobre_cierre_pct"] == "3.00"
    assert lim["presupuesto_ia_mes_usd"] == "10.00"
    assert lim["presupuesto_ia_dia_usd"] == "0.50"
    assert lim["dias_sin_abrir_antes_de_evento"] == 7
    assert lim["dias_maximos_sin_cierre"] == 5
    assert lim["paso_acciones"] == "0.0001"
    seg = ctx["seguimiento"]
    assert [x["ticker"] for x in seg] == ["BBB"]
    assert seg[0]["motivo"] == "Márgenes al alza"
    assert seg[0]["niveles"] == [
        {"precio": "50.00", "direccion": "arriba", "motivo": "Rompe resistencia"},
        {"precio": "40.00", "direccion": "abajo", "motivo": "Pierde soporte"},
    ]
    # Caja 5000 - 1000 - 1 de comisión = 3999; posición 1000; total 4999: en código.
    assert ctx["cartera"]["valor_total"] == "4999.00"
    assert ctx["cartera"]["invertido_pct"] == "20.00"
    assert ctx["cartera"]["caja_pct"] == "80.00"


def test_contexto_caida_desde_maximo_usa_el_signo_de_los_limites(
        sesion_agente: Session) -> None:
    # Los tres topes de caída son rentabilidades con signo («-30.00» = caída del 30 %):
    # la caída de la cartera va en la misma convención y se compara en el mismo sentido.
    s = sesion_agente
    _escenario(s)
    ctx = _contexto_de(s)
    cartera = ctx["cartera"]
    esperada = (Decimal(cartera["valor_total"]) / Decimal(cartera["valor_maximo"]) - 1) * 100
    assert Decimal(cartera["caida_desde_maximo_pct"]) == esperada.quantize(Decimal("0.01"))
    assert Decimal(cartera["caida_desde_maximo_pct"]) < 0  # por debajo del máximo: negativa
    lim = ctx["limites_codigo"]
    # Por encima de «-30.00» y de «-50.00»: ni defensivo ni pausa, igual que compara el código.
    assert Decimal(cartera["caida_desde_maximo_pct"]) > Decimal(lim["caida_defensiva_pct"])
    assert Decimal(cartera["caida_desde_maximo_pct"]) > Decimal(lim["caida_pausa_pct"])


def test_contexto_sin_filosofia_ni_seguimiento(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, D0)
    ctx = _contexto_de(s)
    assert ctx["filosofia"] is None
    assert ctx["seguimiento"] == []
    assert ctx["cartera"]["invertido_pct"] == "0.00"
    assert ctx["cartera"]["caja_pct"] == "100.00"
    assert s.execute(text("select count(*) from agente.playbook_versiones")).scalar_one() == 0


def test_contexto_acota_filosofia_y_seguimiento(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, D0)
    s.add(PlaybookVersion(version=1, contenido="f" * (chat.MAX_FILOSOFIA + 500),
                          motivo="nacimiento", estado="vigente"))
    for i in range(chat.MAX_SEGUIMIENTO + 5):
        s.add(Seguimiento(ticker=f"T{i:02d}", motivo="m" * 500, desde=D0, niveles=[
            {"precio": i + 1, "direccion": "arriba", "motivo": "y" * 500,
             "fecha": D0.isoformat()} for _ in range(chat.MAX_NIVELES + 3)]))
    s.flush()
    ctx = _contexto_de(s)
    assert len(ctx["filosofia"]) == chat.MAX_FILOSOFIA
    assert len(ctx["seguimiento"]) == chat.MAX_SEGUIMIENTO
    assert ctx["seguimiento_total"] == chat.MAX_SEGUIMIENTO + 5
    for item in ctx["seguimiento"]:
        assert len(item["motivo"]) == chat.MAX_MOTIVO
        assert len(item["niveles"]) == chat.MAX_NIVELES
        assert all(len(n["motivo"]) == chat.MAX_MOTIVO for n in item["niveles"])


def test_presupuesto_agotado_rechaza_sin_llamar_ni_guardar(sesion_agente: Session) -> None:
    s = sesion_agente
    c = chat.abrir(s)
    s.add(ciclo.Gasto(fecha_ny=D1, tipo="ia", proveedor="deepseek", modelo="m",
                      coste_usd=Decimal("10.00")))
    s.flush()
    llamadas: list[str] = []

    def responder(system: str, user: str) -> str:
        llamadas.append(user)
        return "no se debe llamar"

    with pytest.raises(ciclo.SinPresupuesto, match="presupuesto"):
        chat.enviar(s, c.id, "hola", responder, hoy=D1)
    assert llamadas == []
    assert s.execute(text("select count(*) from agente.mensajes")).scalar_one() == 0


def test_cuenta_el_gasto_y_la_llamada_como_el_agente(sesion_agente: Session) -> None:
    s = sesion_agente
    _escenario(s)
    c = chat.abrir(s)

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
            return "Respuesta medida."

        def chat_con_herramientas(self, mensajes: list, *_a: object, **_k: object) -> dict:
            self.llamadas.append((mensajes[0]["content"], mensajes[1]["content"]))
            self.uso += 0.02
            return {"content": "Respuesta medida.", "tool_calls": [], "mensaje": {}}

    llm = Falso()
    g = ciclo.presupuesto(s, D1, None)
    m = chat.enviar(
        s, c.id, "¿Qué tienes?",
        lambda system, user: g.llamar_prosa(llm, "falso-flash", system, user, etapa="chat"),
        hoy=D1)
    s.flush()
    assert m.contenido == "Respuesta medida."
    assert len(llm.llamadas) == 1 and llm.llamadas[0][0] == chat.SYSTEM_CHAT
    assert g.gastado == Decimal("0.02")
    gasto = s.execute(text(
        "select tipo, proveedor, modelo, coste_usd from agente.gasto "
        "where tipo = 'ia' and modelo = 'falso-flash'")).one()
    assert (gasto.tipo, gasto.proveedor, gasto.coste_usd) == ("ia", "deepseek", Decimal("0.02"))
    guardada = s.execute(text(
        "select etapa, modelo, coste_usd, ok from agente.llamadas_modelo "
        "where etapa = 'chat' and modelo = 'falso-flash'")).one()
    assert (guardada.etapa, guardada.coste_usd, guardada.ok) == (
        "chat", Decimal("0.02"), True)
    # Nada fuera del chat cambia: sin órdenes nuevas, fichas, filosofía ni despertares.
    assert s.execute(text("select count(*) from agente.ordenes")).scalar_one() == 1
    assert s.execute(text("select count(*) from agente.playbook_versiones")).scalar_one() == 0
    assert s.execute(text("select count(*) from agente.fichas")).scalar_one() == 0
    assert s.execute(text("select count(*) from agente.despertares")).scalar_one() == 0


def test_payload_real_de_prosa_sin_response_format(monkeypatch: pytest.MonkeyPatch) -> None:
    # El proveedor real con HTTP fingido: chat() fuerza json_object (DeepSeek lo rechaza
    # sin la palabra json en el prompt); la prosa viaja sin response_format.
    import httpx

    from app.llm.deepseek import DeepSeekProvider

    payloads: list[dict] = []

    class Respuesta:
        content = json.dumps({
            "choices": [{"message": {"content": "Hola.", "tool_calls": []}}],
            "usage": {"prompt_tokens": 3, "prompt_cache_hit_tokens": 0,
                      "prompt_cache_miss_tokens": 3, "completion_tokens": 2}}).encode()

        def raise_for_status(self) -> None:
            pass

    class ClienteFalso:
        def __init__(self, timeout: float | None = None) -> None:
            pass

        def __enter__(self) -> ClienteFalso:
            return self

        def __exit__(self, *a: object) -> bool:
            return False

        def post(self, url: str, headers: dict | None = None,
                 json: dict | None = None) -> Respuesta:
            payloads.append(json or {})
            return Respuesta()

    monkeypatch.setattr(httpx, "Client", ClienteFalso)
    prov = DeepSeekProvider(api_key="falsa", model="deepseek-flash", stage="agente_chat")
    mensajes = [{"role": "system", "content": chat.SYSTEM_CHAT},
                {"role": "user", "content": "Hola"}]
    r = prov.chat_con_herramientas(mensajes, None, formato_json=False)
    assert r["content"] == "Hola."
    assert "response_format" not in payloads[-1]
    prov.chat_con_herramientas(mensajes, None, formato_json=True)
    assert payloads[-1]["response_format"] == {"type": "json_object"}
    prov.chat(chat.SYSTEM_CHAT, "Hola")
    assert payloads[-1]["response_format"] == {"type": "json_object"}


def test_enviar_respeta_el_tope_diario_aunque_sobre_mes(sesion_agente: Session) -> None:
    s = sesion_agente
    c = chat.abrir(s)
    s.add(ciclo.Gasto(fecha_ny=D1, tipo="ia", proveedor="deepseek", modelo="m",
                      coste_usd=Decimal("0.50")))
    s.flush()
    llamadas: list[str] = []

    def responder(system: str, user: str) -> str:
        llamadas.append(user)
        return "no se debe llamar"

    with pytest.raises(ciclo.SinPresupuesto, match="presupuesto"):
        chat.enviar(s, c.id, "hola", responder, hoy=D1)
    assert llamadas == []


def test_contexto_no_recorta_una_filosofia_ni_un_seguimiento_reales(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, D0)
    s.add(PlaybookVersion(version=1, contenido="f" * 8000, motivo="nacimiento",
                          estado="vigente"))
    for i in range(120):
        s.add(Seguimiento(ticker=f"T{i:03d}", motivo="m", desde=D0, niveles=[]))
    s.flush()
    ctx = _contexto_de(s)
    assert len(ctx["filosofia"]) == 8000
    assert len(ctx["seguimiento"]) == ctx["seguimiento_total"] == 120
