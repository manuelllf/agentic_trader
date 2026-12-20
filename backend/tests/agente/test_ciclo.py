"""Ciclo del agente con proveedor falso y herramientas falsas: sin red ni llamadas de pago."""

from __future__ import annotations

import json
from dataclasses import replace
from datetime import date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.agente import ciclo, herramientas, libro, tareas
from app.agente.config import ajustes
from app.agente.datos import Barra
from app.agente.interruptor import EstadoInterruptor, Interruptor
from app.agente.models import Ejecucion, Leccion, PlaybookVersion, Seguimiento
from app.agente.reloj import Tarea
from app.config import settings

HOY = date(2026, 11, 17)
SIGUIENTE = date(2026, 11, 18)
NY = ZoneInfo("America/New_York")
FILOSOFIA = json.dumps({"philosophy": "# Filosofía v1\nElijo poco y con calma."})
CONTRA = "El margen operativo puede caer por debajo del 15% si sube el coste de la deuda."
RUPTURA = "Si el margen operativo cae por debajo del 10% en dos trimestres seguidos."
OPERAR = {"decision": {
    "tipo": "operar", "razonamiento": "porque sí",
    "operaciones": [{"ticker": "AAA", "lado": "compra", "importe": "1000", "tesis": "t",
                     "supuestos": "s", "salidas": "si baja", "ruptura": "si miente",
                     "contraargumento": CONTRA,
                     "prevision_12m": "sube", "proximo_evento": None}]}}
NADA = {"decision": {"tipo": "nada", "razonamiento": "sin novedades"}}
APRUEBA = {"verdict": "approve", "reason": "coherente"}


class Falso:
    """Proveedor con respuestas escritas en orden y coste acumulado creciente."""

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

    def chat_con_herramientas(self, mensajes: list, herramientas: list | None = None,
                              **_: object) -> dict:
        """Como la API: una petición de herramienta llega como `tool_calls`; el resto como texto."""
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
            msg = {"role": "assistant", "content": None, "tool_calls": [llamada]}
            return {"content": "", "tool_calls": [llamada], "mensaje": msg}
        msg = {"role": "assistant", "content": texto}
        return {"content": texto, "tool_calls": [], "mensaje": msg}


@pytest.fixture(autouse=True)
def _entorno(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "commission_per_share", 0.005)
    monkeypatch.setattr(settings, "commission_min", 1)
    monkeypatch.setattr(settings, "commission_max_pct", 1)
    resultados = {"portfolio": {"caja": "5000", "posiciones": []}, "price": {"AAA": 100}}

    def ejecutar(s, nombre, args, ctx):  # noqa: ANN001, ARG001
        return resultados.get(nombre, {"error": "desconocida"})
    monkeypatch.setattr(herramientas, "describir", lambda: "- price(ticker): last price")
    monkeypatch.setattr(herramientas, "ejecutar", ejecutar)


def _preparar(s: Session, precio: str = "100", ficha: bool = True) -> herramientas.Contexto:
    libro.abrir_libro(s, HOY)
    libro.guardar_precios(s, "AAA", [(HOY, None, None, None, Decimal(precio), 1)])
    if ficha:
        _ficha(s, "AAA")
    ej = tareas.reclamar(s, Tarea.DESPERTAR, HOY)
    assert ej is not None
    return herramientas.Contexto(hoy=HOY, ejecucion_id=ej.id)


def _ficha(s: Session, ticker: str) -> None:
    s.execute(text("insert into agente.fichas (ticker, contenido) values (:t, cast(:c as jsonb))"),
              {"t": ticker, "c": '{"tesis": "t"}'})


def _una(s: Session, sql: str):
    s.flush()
    return s.execute(text(sql)).one()


def _eventos(s: Session) -> list[str]:
    s.flush()
    return [r.tipo for r in s.execute(text("select tipo from agente.eventos order by id"))]


def _despertar(s, ctx, agente, revisor, **kw):  # noqa: ANN001, ANN003, ANN202
    return ciclo.despertar(s, HOY, llm=agente, revisor_llm=revisor, ctx=ctx, **kw)


def test_nacer_guarda_la_filosofia_v1(sesion_agente: Session) -> None:
    s = sesion_agente
    assert ciclo.filosofia_vigente(s) is None
    texto = ciclo.nacer(s, Falso([FILOSOFIA]))
    assert texto.startswith("# Filosofía v1")
    fila = _una(s, "select version, estado, motivo, contenido from agente.playbook_versiones")
    assert (fila.version, fila.estado, fila.motivo) == (1, "vigente", "nacimiento")
    assert ciclo.filosofia_vigente(s) == texto


def test_nacer_recibe_los_limites_reales_y_las_herramientas(sesion_agente: Session) -> None:
    falso = Falso([FILOSOFIA])
    ciclo.nacer(sesion_agente, falso)
    usuario = falso.llamadas[0][1]
    assert "At most 5 positions" in usuario
    assert "above 30% of the portfolio (15% in defensive mode)" in usuario
    assert "- price(ticker): last price" in usuario


def test_renacer_retira_la_vigente_y_crea_la_siguiente(sesion_agente: Session) -> None:
    s = sesion_agente
    ciclo.nacer(s, Falso([FILOSOFIA]))
    nueva = json.dumps({"philosophy": "# Filosofía nueva"})
    assert ciclo.nacer(s, Falso([nueva]), motivo="renacimiento") == "# Filosofía nueva"
    s.flush()
    filas = s.execute(text("select version, estado, motivo from agente.playbook_versiones "
                           "order by version")).all()
    assert [tuple(f) for f in filas] == [(1, "retirada", "nacimiento"),
                                         (2, "vigente", "renacimiento")]
    assert ciclo.filosofia_vigente(s) == "# Filosofía nueva"


def test_renacer_con_respuesta_invalida_no_toca_la_vigente(sesion_agente: Session) -> None:
    s = sesion_agente
    ciclo.nacer(s, Falso([FILOSOFIA]))
    with pytest.raises(ciclo.Fallo):
        ciclo.nacer(s, Falso(["no es json"]), motivo="renacimiento")
    assert ciclo.filosofia_vigente(s).startswith("# Filosofía v1")


def test_herramienta_y_luego_nada_se_aprueba_sin_revisor(sesion_agente: Session) -> None:
    s = sesion_agente
    ctx = _preparar(s)
    s.add(Seguimiento(ticker="AAA", motivo="vigilo"))
    agente = Falso([FILOSOFIA, {"tool": "price", "args": {"ticker": "AAA"}}, NADA])
    revisor = Falso([])
    d = _despertar(s, ctx, agente, revisor)
    assert d is not None and d.tipo == "nada" and d.id is not None
    assert revisor.llamadas == []
    fila = _una(s, "select tipo, sombra, revisor_veredicto, propuesta from agente.decisiones")
    assert (fila.tipo, fila.sombra, fila.revisor_veredicto) == ("nada", True, "aprobada")
    assert fila.propuesta["herramientas"] == [{"nombre": "price", "args": {"ticker": "AAA"}}]
    # El segundo turno ya lleva el resultado de la herramienta.
    assert r'\"AAA\": 100' in agente.llamadas[2][1] and '"role": "tool"' in agente.llamadas[2][1]
    assert "decision" in _eventos(s)


def test_la_decision_y_sus_llamadas_comparten_ciclo(sesion_agente: Session) -> None:
    s = sesion_agente
    _preparar(s)
    # Sin ejecución: el registro escribe en otra conexión y no vería una sin confirmar.
    ctx = herramientas.Contexto(hoy=HOY)
    _despertar(s, ctx, Falso([FILOSOFIA, OPERAR]), Falso([APRUEBA, APRUEBA]))
    c = _una(s, "select ciclo from agente.decisiones").ciclo
    etapas = s.execute(text("select etapa from agente.llamadas_modelo where ciclo = :c "
                            "order by id"), {"c": c}).scalars().all()
    assert c is not None
    assert etapas == ["nacimiento", "agente", "revisor", "revisor"]


def test_operar_aprobado_en_sombra_no_crea_ordenes(sesion_agente: Session) -> None:
    s = sesion_agente
    ctx = _preparar(s)
    d = _despertar(s, ctx, Falso([FILOSOFIA, OPERAR]), Falso([APRUEBA, APRUEBA]), sombra=True)
    assert d is not None
    fila = _una(s, "select revisor_veredicto, sombra from agente.decisiones")
    assert (fila.revisor_veredicto, fila.sombra) == ("aprobada", True)
    assert _una(s, "select count(*) as n from agente.ordenes").n == 0


def test_operar_aprobado_sin_sombra_crea_la_orden_del_siguiente_dia(sesion_agente: Session) -> None:
    s = sesion_agente
    ctx = _preparar(s)
    d = _despertar(s, ctx, Falso([FILOSOFIA, OPERAR]), Falso([APRUEBA, APRUEBA]), sombra=False)
    assert d is not None
    o = _una(s, "select ticker, lado, importe_objetivo, fecha_objetivo, decision_id, estado "
                "from agente.ordenes")
    assert (o.ticker, o.lado, o.importe_objetivo, o.fecha_objetivo, o.decision_id, o.estado) == (
        "AAA", "compra", Decimal("1000"), SIGUIENTE, d.id, "pendiente")


def test_violacion_de_limites_rechaza_sin_llamar_al_revisor(sesion_agente: Session) -> None:
    s = sesion_agente
    ctx = _preparar(s)
    grande = json.loads(json.dumps(OPERAR))
    grande["decision"]["operaciones"][0]["importe"] = "4000"  # pasa del 30 % de peso
    revisor = Falso([])
    agente = Falso([FILOSOFIA, grande, grande])  # la corrección repite lo mismo: se rechaza
    d = _despertar(s, ctx, agente, revisor, sombra=False)
    assert d is not None
    assert revisor.llamadas == []
    assert "peso_maximo" in agente.llamadas[2][1]  # la corrección recibe el motivo exacto
    fila = _una(s, "select revisor_veredicto, revisor_motivo, propuesta from agente.decisiones")
    assert fila.revisor_veredicto == "rechazada"
    assert "peso_maximo" in fila.revisor_motivo
    assert "peso_maximo" in {v["codigo"] for v in fila.propuesta["violaciones"]}
    assert _una(s, "select count(*) as n from agente.ordenes").n == 0


def test_compra_sin_ficha_se_corrige_y_se_rechaza_con_su_motivo(sesion_agente: Session) -> None:
    s = sesion_agente
    ctx = _preparar(s, ficha=False)
    agente = Falso([FILOSOFIA, OPERAR, OPERAR])
    d = _despertar(s, ctx, agente, Falso([]), sombra=False)
    assert d is not None
    assert "sin_ficha" in agente.llamadas[2][1]
    fila = _una(s, "select revisor_veredicto, revisor_motivo from agente.decisiones")
    assert (fila.revisor_veredicto, "sin_ficha" in fila.revisor_motivo) == ("rechazada", True)
    assert _una(s, "select count(*) as n from agente.ordenes").n == 0


def test_compra_con_cierre_viejo_no_se_hace(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, HOY)
    viejo = HOY - timedelta(days=10)
    libro.guardar_precios(s, "AAA", [(viejo, None, None, None, Decimal("100"), 1)])
    _ficha(s, "AAA")
    ej = tareas.reclamar(s, Tarea.DESPERTAR, HOY)
    assert ej is not None
    ctx = herramientas.Contexto(hoy=HOY, ejecucion_id=ej.id)
    agente = Falso([FILOSOFIA, OPERAR, OPERAR])
    _despertar(s, ctx, agente, Falso([]), sombra=False)
    fila = _una(s, "select revisor_veredicto, revisor_motivo from agente.decisiones")
    assert (fila.revisor_veredicto, "cierre_antiguo" in fila.revisor_motivo) == ("rechazada", True)
    assert _una(s, "select count(*) as n from agente.ordenes").n == 0


def test_revisor_pide_corregir_y_la_segunda_version_se_aprueba(sesion_agente: Session) -> None:
    s = sesion_agente
    ctx = _preparar(s)
    chica = json.loads(json.dumps(OPERAR))
    chica["decision"]["operaciones"][0]["importe"] = "500"
    agente = Falso([FILOSOFIA, OPERAR, chica])
    revisor = Falso([{"verdict": "revise", "reason": "menos tamaño"}, APRUEBA, APRUEBA])
    d = _despertar(s, ctx, agente, revisor, sombra=False)
    assert d is not None and d.operaciones[0].importe == Decimal("500")
    assert "menos tamaño" in agente.llamadas[2][1]
    fila = _una(s, "select revisor_veredicto from agente.decisiones")
    assert fila.revisor_veredicto == "aprobada"
    assert _una(s, "select importe_objetivo from agente.ordenes").importe_objetivo == Decimal("500")


def test_json_invalido_dos_veces_es_ciclo_fallido(sesion_agente: Session) -> None:
    s = sesion_agente
    ctx = _preparar(s)
    agente = Falso([FILOSOFIA, "esto no es json", "{tampoco"])
    assert _despertar(s, ctx, agente, Falso([])) is None
    assert "ciclo_fallido" in _eventos(s)
    assert _una(s, "select count(*) as n from agente.decisiones").n == 0
    assert "invalid" in agente.llamadas[2][1]


def test_presupuesto_agotado_no_llama_al_modelo(sesion_agente: Session) -> None:
    s = sesion_agente
    ctx = _preparar(s)
    agente = Falso([])
    assert _despertar(s, ctx, agente, Falso([]), gastado_mes=Decimal("9.995")) is None
    assert agente.llamadas == []
    assert _eventos(s) == ["presupuesto_agotado", "aviso"]


def test_el_gasto_sobrevive_a_un_ciclo_fallido(sesion_agente: Session) -> None:
    from app.agente import base

    s = sesion_agente
    hoy = date(2027, 3, 1)

    class FallaDespues(Falso):
        def chat_con_herramientas(self, mensajes, herramientas=None, **kw):  # noqa: ANN001, ANN003, ANN202
            if not self.respuestas:
                raise TimeoutError("sin red")
            return super().chat_con_herramientas(mensajes, herramientas, **kw)

    agente = FallaDespues([FILOSOFIA], coste=0.02)
    assert ciclo.despertar(s, hoy, llm=agente, revisor_llm=Falso([]),
                           ctx=herramientas.Contexto(hoy=hoy)) is None
    with Session(base.motor()) as t:
        total = t.execute(text(
            "select coalesce(sum(coste_usd), 0) from agente.gasto "
            "where fecha_ny = :h and tipo = 'ia'"), {"h": hoy}).scalar_one()
    assert total == Decimal("0.02")


def test_el_gasto_queda_apuntado(sesion_agente: Session) -> None:
    s = sesion_agente
    ctx = _preparar(s)
    _despertar(s, ctx, Falso([FILOSOFIA, OPERAR], coste=0.02),
               Falso([APRUEBA, APRUEBA], coste=0.05))
    filas = s.execute(text(
        "select tipo, proveedor, modelo, coste_usd from agente.gasto "
        "where fecha_ny = :h and ejecucion_id = :e order by id"),
        {"h": ctx.hoy, "e": ctx.ejecucion_id}).all()
    assert [(f.tipo, f.proveedor, f.modelo, f.coste_usd) for f in filas] == [
        ("ia", "deepseek", ajustes.modelo, Decimal("0.02")),
        ("ia", "deepseek", ajustes.modelo, Decimal("0.02")),
        ("ia", "deepseek", ajustes.modelo_revisor, Decimal("0.05")),
        ("ia", "deepseek", ajustes.modelo_revisor, Decimal("0.05"))]


def test_ia_apagada_no_llama_a_get_llm(sesion_agente: Session,
                                       monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    import app.llm

    def prohibido(*a: object, **k: object) -> None:
        raise AssertionError("get_llm no debía llamarse")
    monkeypatch.setattr(app.llm, "get_llm", prohibido)
    monkeypatch.setattr(ajustes, "ia_activa", False)
    libro.abrir_libro(s, date(2026, 11, 16))
    # Una posición con nivel cruzado dispara el aviso de ciclo pendiente.
    from app.agente.models import Decision as Fila
    from app.agente.models import Ejecutada
    f = Fila(fecha_ny=date(2026, 11, 16), tipo="operar", propuesta={}, razonamiento="r",
             modelo="m")
    s.add(f)
    s.flush()
    o = libro.crear_orden(s, f.id, "AAA", "compra", date(2026, 11, 16), acciones=Decimal("10"))
    s.add(Ejecutada(orden_id=o.id, ejecutada_en=datetime(2026, 11, 16, 9, 35, tzinfo=NY),
                    acciones=Decimal("10"), precio=Decimal("100"), comision=Decimal("1")))
    o.estado = "ejecutada"
    s.add(Seguimiento(ticker="AAA", motivo="m", niveles=[
        {"precio": "105", "direccion": "arriba", "motivo": "ruptura"}]))
    ej = tareas.reclamar(s, Tarea.DESPERTAR, HOY)
    assert isinstance(ej, Ejecucion)
    barras = {"AAA": [
        Barra(date(2026, 11, 16), None, None, None, Decimal("100"), 1, Decimal("0"), Decimal("1")),
        Barra(HOY, None, None, None, Decimal("106"), 1, Decimal("0"), Decimal("1"))]}
    tareas.hacer_despertar(s, ej, HOY, lambda tickers, desde: barras)
    assert _eventos(s)[-2:] == ["ciclo_pendiente", "ia_apagada"]


def _candidata(s: Session) -> PlaybookVersion:
    ciclo.nacer(s, Falso([FILOSOFIA]))
    cand = PlaybookVersion(version=2, contenido="# Candidata\nEspero más.", motivo="m",
                           estado="candidata")
    s.add(cand)
    s.flush()
    return cand


def test_la_candidata_decide_con_su_filosofia_y_nunca_crea_ordenes(sesion_agente: Session) -> None:
    s = sesion_agente
    ctx = replace(_preparar(s), solo_lectura=True)
    cand = _candidata(s)
    agente = Falso([OPERAR])
    d = _despertar(s, ctx, agente, Falso([APRUEBA, APRUEBA]), sombra=False, candidata=cand)
    assert d is not None
    assert "# Candidata" in agente.llamadas[0][1]
    fila = _una(s, "select playbook_version_id, sombra from agente.decisiones")
    assert (fila.playbook_version_id, fila.sombra) == (cand.id, True)
    assert _una(s, "select count(*) as n from agente.ordenes").n == 0


def test_la_candidata_exige_solo_lectura(sesion_agente: Session) -> None:
    s = sesion_agente
    ctx = _preparar(s)
    with pytest.raises(ValueError):
        _despertar(s, ctx, Falso([]), Falso([]), candidata=_candidata(s))


def test_el_ciclo_recibe_lecciones_y_decisiones_recientes(sesion_agente: Session) -> None:
    s = sesion_agente
    ctx = _preparar(s)
    ciclo.nacer(s, Falso([FILOSOFIA]))
    _despertar(s, ctx, Falso([NADA]), Falso([]))
    s.add(Leccion(texto="No compro antes de resultados.", decision_ids=[1], estado="aprobada"))
    agente = Falso([NADA])
    _despertar(s, ctx, agente, Falso([]))
    usuario = agente.llamadas[0][1]
    assert "No compro antes de resultados." in usuario
    assert "sin novedades" in usuario.split("## Your recent decisions")[1]


class Caido:
    """Proveedor que nunca responde; cuenta cuántas veces se le llamó."""

    usage = {"cost_usd": 0.0}

    def __init__(self) -> None:
        self.llamadas = 0

    def chat(self, system: str, user: str, **_: object) -> str:
        self.llamadas += 1
        raise TimeoutError("sin respuesta")

    def chat_con_herramientas(self, *_a: object, **_k: object) -> dict:
        self.llamadas += 1
        raise TimeoutError("sin respuesta")


def _avisos(s: Session) -> list[str]:
    s.flush()
    return list(s.execute(text(
        "select datos->>'tipo' from agente.eventos where tipo = 'aviso' order by id")).scalars())


def test_tres_fallos_abren_el_interruptor_y_dejan_de_llamar(sesion_agente: Session) -> None:
    s = sesion_agente
    ctx = _preparar(s)
    corte = Interruptor(fallos=3, pausa_s=60, reloj=lambda: 0.0)
    caido = Caido()
    for _ in range(3):
        assert _despertar(s, ctx, caido, caido, corte=corte) is None
    assert corte.estado is EstadoInterruptor.ABIERTO
    # Abierto: el cuarto ciclo no llega al proveedor ni gasta.
    assert _despertar(s, ctx, caido, caido, corte=corte) is None
    assert caido.llamadas == 3
    tipos = [t for t in _eventos(s) if t != "aviso"]
    assert tipos == ["ciclo_fallido", "ciclo_fallido", "proveedor_pausado", "ciclo_fallido",
                     "proveedor_en_pausa"]
    assert _avisos(s) == ["agente_ciclo_fallido", "agente_ciclo_fallido",
                          "agente_proveedor_pausado", "agente_ciclo_fallido"]
    gasto = s.execute(text(
        "select count(*) from agente.gasto where fecha_ny = :h and ejecucion_id = :e"),
        {"h": ctx.hoy, "e": ctx.ejecucion_id}).scalar_one()
    assert gasto == 0


def test_json_de_saca_el_objeto_aunque_venga_envuelto() -> None:
    assert ciclo._json_de('```json\n{"decision": {"tipo": "nada"}}\n```') == {
        "decision": {"tipo": "nada"}}
    assert ciclo._json_de('Aquí va: {"a": 1} fin') == {"a": 1}
    with pytest.raises(ValueError, match="no es JSON"):
        ciclo._json_de("sin llaves por ningún lado")


def test_respuesta_vacia_se_repite_sin_gastar_el_aviso(sesion_agente) -> None:
    hoy = date(2026, 11, 16)
    llm = Falso(["", "", '{"decision": {"tipo": "nada", "razonamiento": "espero"}}'])
    g = ciclo.Presupuesto(sesion_agente, hoy, None, Decimal("0"))
    d = ciclo._bucle(sesion_agente, g, llm, herramientas.Contexto(hoy=hoy), "base", [])
    assert d.tipo == "nada" and len(llm.llamadas) == 3


def test_tres_respuestas_vacias_fallan(sesion_agente) -> None:
    hoy = date(2026, 11, 16)
    llm = Falso(["", "", "", '{"decision": {"tipo": "nada", "razonamiento": "x"}}'])
    g = ciclo.Presupuesto(sesion_agente, hoy, None, Decimal("0"))
    with pytest.raises(ciclo.Fallo, match="respuestas vacías"):
        ciclo._bucle(sesion_agente, g, llm, herramientas.Contexto(hoy=hoy), "base", [])


def test_en_el_ultimo_turno_se_avisa_que_ya_no_hay_herramientas(sesion_agente, monkeypatch) -> None:
    monkeypatch.setattr(ajustes, "max_pasos", 2)
    hoy = HOY
    llm = Falso(['{"tool": "portfolio", "args": {}}',
                 '{"decision": {"tipo": "nada", "razonamiento": "decido ya"}}'])
    g = ciclo.Presupuesto(sesion_agente, hoy, None, Decimal("0"))
    d = ciclo._bucle(sesion_agente, g, llm, herramientas.Contexto(hoy=hoy), "base", [])
    assert d.tipo == "nada"
    assert "Last turn" not in llm.llamadas[0][1] and "Last turn" in llm.llamadas[1][1]


def test_json_de_toma_el_primero_si_hay_varios() -> None:
    respuesta = 'Ahora miro META.\n{"a": 1}\nY luego {"b": 2}'
    assert ciclo._json_de(respuesta) == {"a": 1}


def test_herramienta_nativa_vuelve_como_mensaje_de_herramienta(sesion_agente) -> None:
    from decimal import Decimal

    from app.agente import herramientas

    hoy = date(2026, 11, 16)
    llm = Falso(['{"tool": "portfolio", "args": {}}',
                 '{"decision": {"tipo": "nada", "razonamiento": "espero"}}'])
    g = ciclo.Presupuesto(sesion_agente, hoy, None, Decimal("0"))
    rastro: list[dict] = []
    d = ciclo._bucle(sesion_agente, g, llm, herramientas.Contexto(hoy=hoy), "base", rastro)
    assert d.tipo == "nada"
    assert [x["tool"] for x in rastro] == ["portfolio"]
    assert '"role": "tool"' in llm.llamadas[1][1]


# --- Registro de las llamadas al modelo ---------------------------------------------------------


def _confirmada(s: Session, fecha: date) -> int:
    """Ejecución ya confirmada: el registro escribe en otra conexión y necesita verla."""
    ej = tareas.reclamar(s, Tarea.DESPERTAR, fecha)
    assert ej is not None
    s.commit()
    return ej.id


def _llamadas(s: Session, ej_id: int):  # noqa: ANN202
    return s.execute(text(
        "select etapa, paso, modelo, enviado, respuesta, razonamiento, herramientas_pedidas, "
        "coste_usd, ok, error from agente.llamadas_modelo where ejecucion_id = :e order by id"),
        {"e": ej_id}).all()


class ConRazonamiento(Falso):
    def chat_con_herramientas(self, mensajes, herramientas=None, **kw):  # noqa: ANN001, ANN003, ANN202
        r = super().chat_con_herramientas(mensajes, herramientas, **kw)
        r["mensaje"] = {**r["mensaje"], "reasoning_content": "pienso en voz alta"}
        return r


def test_cada_vuelta_del_agente_queda_registrada(sesion_agente: Session) -> None:
    s = sesion_agente
    hoy = date(2027, 1, 4)
    ej_id = _confirmada(s, hoy)
    llm = ConRazonamiento(['{"tool": "portfolio", "args": {}}',
                           '{"decision": {"tipo": "nada", "razonamiento": "espero"}}'])
    g = ciclo.Presupuesto(s, hoy, ej_id, Decimal("0"))
    ciclo._bucle(s, g, llm, herramientas.Contexto(hoy=hoy), "base", [])
    uno, dos = _llamadas(s, ej_id)
    assert (uno.etapa, uno.paso, dos.paso, uno.modelo) == ("agente", 1, 2, ajustes.modelo)
    assert [m["role"] for m in uno.enviado] == ["system", "user"]
    assert uno.herramientas_pedidas[0]["function"]["name"] == "portfolio"
    assert uno.razonamiento == "pienso en voz alta"
    # De la segunda vuelta solo se guarda lo nuevo: el resultado de la herramienta.
    assert [m["role"] for m in dos.enviado] == ["tool"]
    assert '"tipo": "nada"' in dos.respuesta
    assert (uno.coste_usd, uno.ok, uno.error) == (Decimal("0.01"), True, None)


def test_la_llamada_fallida_queda_aunque_el_ciclo_deshaga_lo_suyo(sesion_agente: Session) -> None:
    s = sesion_agente
    hoy = date(2027, 1, 5)
    ej_id = _confirmada(s, hoy)

    class Roto(Falso):
        def chat_con_herramientas(self, *a, **k):  # noqa: ANN002, ANN003, ANN202
            raise TimeoutError("sin red")

    g = ciclo.Presupuesto(s, hoy, ej_id, Decimal("0"))
    with pytest.raises(ciclo.Fallo):
        ciclo._bucle(s, g, Roto([]), herramientas.Contexto(hoy=hoy), "base", [])
    s.rollback()
    (fila,) = _llamadas(s, ej_id)
    assert fila.ok is False
    assert "TimeoutError: sin red" in fila.error


def test_la_correccion_registra_su_conversacion_desde_el_principio(sesion_agente: Session) -> None:
    # Una corrección empieza una conversación nueva: sus primeros mensajes también se guardan.
    s = sesion_agente
    hoy = date(2027, 2, 2)
    ej_id = _confirmada(s, hoy)
    llm = Falso(['{"tool": "portfolio", "args": {}}',
                 '{"decision": {"tipo": "nada", "razonamiento": "primera"}}',
                 '{"decision": {"tipo": "nada", "razonamiento": "corregida"}}'])
    g = ciclo.Presupuesto(s, hoy, ej_id, Decimal("0"))
    ciclo._bucle(s, g, llm, herramientas.Contexto(hoy=hoy), "base", [])
    ciclo._bucle(s, g, llm, herramientas.Contexto(hoy=hoy), "base", [], "corrige")
    *_, corregida = _llamadas(s, ej_id)
    assert [m["role"] for m in corregida.enviado] == ["system", "user"]
    assert "corregida" in corregida.respuesta


def test_el_revisor_guarda_su_razonamiento(sesion_agente: Session) -> None:
    s = sesion_agente
    hoy = date(2027, 2, 3)
    ej_id = _confirmada(s, hoy)
    g = ciclo.Presupuesto(s, hoy, ej_id, Decimal("0"))
    ciclo.Medido(g, ConRazonamiento([json.dumps(APRUEBA)]), ajustes.modelo_revisor).chat("s", "u")
    (fila,) = _llamadas(s, ej_id)
    assert (fila.etapa, fila.razonamiento, fila.ok) == ("revisor", "pienso en voz alta", True)


def test_el_revisor_deja_lo_que_se_le_envio_y_lo_que_respondio(sesion_agente: Session) -> None:
    s = sesion_agente
    hoy = date(2027, 1, 6)
    ej_id = _confirmada(s, hoy)
    g = ciclo.Presupuesto(s, hoy, ej_id, Decimal("0"))
    ciclo.Medido(g, Falso([APRUEBA]), ajustes.modelo_revisor).chat("sistema", "usuario")
    (fila,) = _llamadas(s, ej_id)
    assert fila.etapa == "revisor"
    assert fila.enviado == [{"role": "system", "content": "sistema"},
                            {"role": "user", "content": "usuario"}]
    assert json.loads(fila.respuesta) == APRUEBA


def test_las_llamadas_registradas_no_se_reescriben(sesion_agente: Session) -> None:
    s = sesion_agente
    hoy = date(2027, 1, 7)
    ej_id = _confirmada(s, hoy)
    g = ciclo.Presupuesto(s, hoy, ej_id, Decimal("0"))
    g.llamar(Falso([APRUEBA]), "m", "a", "b")
    with pytest.raises(Exception, match="solo se añaden filas"):
        s.execute(text("update agente.llamadas_modelo set ok = false where ejecucion_id = :e"),
                  {"e": ej_id})


# --- ventas: solo por una condición escrita antes de hoy -------------------------------

CITA = "si el margen operativo baja del 45%"
FICHA_ANTES = {
    "tesis": "t",
    "salidas": "Vendo si el crecimiento de ingresos cae por debajo del 40%, o si el margen "
               "operativo baja del 45%.",
    "ruptura": "Una investigación que derive en sanciones que afecten a ventas en China.",
}


def _venta(cita: str) -> dict:
    return {"decision": {
        "tipo": "operar", "razonamiento": "vendo",
        "operaciones": [{"ticker": "AAA", "lado": "venta", "acciones": "5", "tesis": "t",
                         "supuestos": "s", "salidas": "x", "ruptura": "y", "prevision_12m": "p",
                         "proximo_evento": None, "condicion_cumplida": cita}]}}


def _escribir_ficha(contenido: dict, ticker: str = "AAA") -> dict:
    return {"tool": "card_write",
            "args": {"ticker": ticker, "content": contenido, "certainty": "confirmada"}}


def _ficha_guardada(s: Session, ticker: str = "AAA"):  # noqa: ANN202
    return _una(s, "select contenido, certeza, version from agente.fichas "
                   f"where ticker = '{ticker}'")


def _con_posicion(s: Session) -> herramientas.Contexto:
    """AAA en cartera (5 acciones) y su ficha con salidas y ruptura escritas de antes."""
    ctx = _preparar(s, ficha=False)
    s.execute(text("insert into agente.fichas (ticker, contenido) "
                   "values ('AAA', cast(:c as jsonb))"), {"c": json.dumps(FICHA_ANTES)})
    did = s.execute(text(
        "insert into agente.decisiones (fecha_ny, tipo, propuesta, razonamiento, modelo) "
        "values (:f, 'operar', '{}'::jsonb, 'compro', 'm') returning id"),
        {"f": HOY - timedelta(days=1)}).scalar_one()
    oid = s.execute(text(
        "insert into agente.ordenes (decision_id, ticker, lado, acciones, fecha_objetivo, clave, "
        "estado) values (:d, 'AAA', 'compra', 5, :f, 'k1', 'ejecutada') returning id"),
        {"d": did, "f": HOY - timedelta(days=1)}).scalar_one()
    s.execute(text(
        "insert into agente.ejecutadas (orden_id, ejecutada_en, acciones, precio, comision) "
        "values (:o, :t, 5, 100, 1)"),
        {"o": oid, "t": datetime(2026, 11, 16, 14, 35, tzinfo=NY)})
    return ctx


def _escribe_de_verdad(monkeypatch: pytest.MonkeyPatch) -> None:
    def ejecutar(s, nombre, args, ctx):  # noqa: ANN001
        if nombre == "card_write":
            return herramientas._card_write(s, args, ctx)
        return {"caja": "5000", "posiciones": []}
    monkeypatch.setattr(herramientas, "ejecutar", ejecutar)


def test_venta_sin_condicion_escrita_se_corrige_y_se_rechaza(sesion_agente: Session) -> None:
    s = sesion_agente
    ctx = _con_posicion(s)
    agente = Falso([FILOSOFIA, _venta(""), _venta("")])
    revisor = Falso([])
    d = _despertar(s, ctx, agente, revisor, sombra=False)
    assert d is not None
    assert revisor.llamadas == []                                   # ni se gasta en el revisor
    assert "venta_sin_condicion_escrita" in agente.llamadas[2][1]   # la corrección sabe por qué
    fila = _una(s, "select revisor_veredicto, revisor_motivo from agente.decisiones "
                   "where fecha_ny = '2026-11-17'")
    assert fila.revisor_veredicto == "rechazada"
    assert "venta_sin_condicion_escrita" in fila.revisor_motivo
    assert _una(s, "select count(*) as n from agente.ordenes where lado = 'venta'").n == 0


def test_citar_una_frase_escrita_hoy_no_justifica_la_venta(sesion_agente: Session,
                                                          monkeypatch: pytest.MonkeyPatch) -> None:
    """El caso de NVDA: la ficha se reescribió en el mismo ciclo y la venta citó lo nuevo."""
    s = sesion_agente
    ctx = _con_posicion(s)
    _escribe_de_verdad(monkeypatch)
    hoy = {**FICHA_ANTES, "ruptura": "La SEC abre una investigación contable: tesis rota."}
    cita = "La SEC abre una investigación contable"
    agente = Falso([FILOSOFIA, _escribir_ficha(hoy), _venta(cita), _venta(cita)])
    revisor = Falso([])
    assert _despertar(s, ctx, agente, revisor, sombra=False) is not None
    assert revisor.llamadas == []
    fila = _una(s, "select revisor_veredicto, revisor_motivo from agente.decisiones "
                   "where fecha_ny = '2026-11-17'")
    assert fila.revisor_veredicto == "rechazada"
    assert "venta_sin_condicion_escrita" in fila.revisor_motivo
    assert _una(s, "select count(*) as n from agente.ordenes where lado = 'venta'").n == 0
    # La reescritura rechazada se deshace: la ficha vuelve a lo escrito antes de hoy.
    f = _ficha_guardada(s)
    assert (f.contenido, f.certeza, f.version) == (FICHA_ANTES, "conjetura", 1)
    assert "ficha_revertida" in _eventos(s)
    rechazada = _una(s, "select datos from agente.eventos where tipo = 'ficha_revertida'").datos
    assert rechazada["contenido_rechazado"]["ruptura"] == hoy["ruptura"]


def test_nada_con_ficha_de_una_posicion_reescrita_pasa_por_el_revisor(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    """Sin operaciones tampoco se reescribe sin que nadie lo mire: era la puerta de atrás."""
    s = sesion_agente
    ctx = _con_posicion(s)
    _escribe_de_verdad(monkeypatch)
    floja = {**FICHA_ANTES,
             "ruptura": "Cualquier cosa que preocupe al mercado en cualquier momento."}
    agente = Falso([FILOSOFIA, _escribir_ficha(floja), NADA])
    revisor = Falso([{"verdict": "reject", "reason": "afloja la ruptura sin hechos nuevos"}])
    assert _despertar(s, ctx, agente, revisor, sombra=False) is not None
    assert len(revisor.llamadas) == 1
    fila = _una(s, "select revisor_veredicto from agente.decisiones where fecha_ny = '2026-11-17'")
    assert fila.revisor_veredicto == "rechazada"
    assert _ficha_guardada(s).contenido == FICHA_ANTES


def test_reescritura_aprobada_de_una_posicion_se_queda(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    ctx = _con_posicion(s)
    _escribe_de_verdad(monkeypatch)
    nueva = {**FICHA_ANTES, "ruptura": "Una sanción firme que afecte a ventas en China."}
    agente = Falso([FILOSOFIA, _escribir_ficha(nueva), NADA])
    revisor = Falso([APRUEBA])
    assert _despertar(s, ctx, agente, revisor, sombra=False) is not None
    f = _ficha_guardada(s)
    assert (f.contenido, f.version) == (nueva, 2)
    assert "ficha_revertida" not in _eventos(s)


def test_la_ficha_de_una_empresa_que_no_se_tiene_no_pasa_por_el_revisor(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    ctx = _con_posicion(s)
    _escribe_de_verdad(monkeypatch)
    nueva = {"tesis": "me interesa", "ruptura": RUPTURA}
    agente = Falso([FILOSOFIA, _escribir_ficha(nueva, "BBB"), NADA])
    revisor = Falso([])
    assert _despertar(s, ctx, agente, revisor, sombra=False) is not None
    assert revisor.llamadas == []
    assert _ficha_guardada(s, "BBB").contenido == nueva


def test_el_revisor_recibe_la_ficha_de_antes_y_la_de_ahora(sesion_agente: Session,
                                                          monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    ctx = _con_posicion(s)
    _escribe_de_verdad(monkeypatch)
    hoy = {**FICHA_ANTES, "ruptura": "Condición reescrita hoy, distinta de la de antes."}
    agente = Falso([FILOSOFIA, _escribir_ficha(hoy), _venta(CITA)])
    revisor = Falso([APRUEBA])
    assert _despertar(s, ctx, agente, revisor, sombra=False) is not None
    usuario = revisor.llamadas[0][1]               # el mensaje completo: sistema y usuario
    assert "BEFORE today" in usuario
    assert "antes" in usuario and "ahora" in usuario
    assert "derive en sanciones" in usuario                 # la ruptura de antes
    assert "reescrita hoy" in usuario                       # y la de ahora
    orden = _una(s, "select ticker, estado from agente.ordenes where lado = 'venta'")
    assert (orden.ticker, orden.estado) == ("AAA", "pendiente")


def test_la_compra_no_necesita_condicion_cumplida(sesion_agente: Session) -> None:
    s = sesion_agente
    ctx = _preparar(s)
    assert _despertar(s, ctx, Falso([FILOSOFIA, OPERAR]),
                      Falso([APRUEBA, APRUEBA])) is not None
    fila = _una(s, "select revisor_veredicto from agente.decisiones")
    assert fila.revisor_veredicto == "aprobada"


def test_compra_sin_contraargumento_viola_y_se_corrige(sesion_agente: Session) -> None:
    s = sesion_agente
    ctx = _preparar(s)
    sin = json.loads(json.dumps(OPERAR))
    sin["decision"]["operaciones"][0]["contraargumento"] = ""
    agente = Falso([FILOSOFIA, sin, OPERAR])
    d = _despertar(s, ctx, agente, Falso([APRUEBA, APRUEBA]), sombra=False)
    assert d is not None
    assert "AAA:compra_sin_contraargumento" in agente.llamadas[2][1]
    fila = _una(s, "select revisor_veredicto from agente.decisiones")
    assert fila.revisor_veredicto == "aprobada"
    assert _una(s, "select count(*) as n from agente.ordenes").n == 1


def test_compra_con_contraargumento_pasa_violaciones(sesion_agente: Session) -> None:
    s = sesion_agente
    _preparar(s)
    d = ciclo.Decision.model_validate(OPERAR["decision"])
    assert ciclo._violaciones(s, d, HOY) == []
    sin = json.loads(json.dumps(OPERAR["decision"]))
    sin["operaciones"][0]["contraargumento"] = "para"
    v = ciclo._violaciones(s, ciclo.Decision.model_validate(sin), HOY)
    assert {x["codigo"] for x in v} == {"AAA:compra_sin_contraargumento"}


def test_segunda_revision_rechaza_compra_y_pide_corregir(sesion_agente: Session) -> None:
    s = sesion_agente
    ctx = _preparar(s)
    agente = Falso([FILOSOFIA, OPERAR, OPERAR])
    rechazo = {"verdict": "reject", "reason": "contraargumento decorativo"}
    revisor = Falso([APRUEBA, rechazo, APRUEBA, rechazo])
    d = _despertar(s, ctx, agente, revisor, sombra=False)
    assert d is not None
    assert "segunda revision: contraargumento decorativo" in agente.llamadas[2][1]
    assert len(revisor.llamadas) == 4
    assert "Datos:" in revisor.llamadas[1][1] and "Filosofía:" in revisor.llamadas[1][1]
    assert "contraargumento" in revisor.llamadas[1][1]
    fila = _una(s, "select revisor_veredicto, revisor_motivo from agente.decisiones")
    assert fila.revisor_veredicto == "rechazada"
    assert "segunda revision: contraargumento decorativo" in fila.revisor_motivo
    assert _una(s, "select count(*) as n from agente.ordenes").n == 0


def test_la_segunda_revision_recibe_los_datos_de_las_herramientas(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    datos = {"portfolio": {"caja": "5000", "posiciones": []},
             "fundamentals": {"margen": "marca-solo-herramienta-7f3a"}}

    def ejecutar(s, nombre, args, ctx):  # noqa: ANN001, ARG001
        return datos.get(nombre, {"error": "desconocida"})
    monkeypatch.setattr(herramientas, "ejecutar", ejecutar)
    ctx = _preparar(s)
    agente = Falso([FILOSOFIA, {"tool": "fundamentals", "args": {"ticker": "AAA"}}, OPERAR])
    revisor = Falso([APRUEBA, APRUEBA])
    d = _despertar(s, ctx, agente, revisor, sombra=False)
    assert d is not None
    assert len(revisor.llamadas) == 2
    assert "datos_herramientas" in revisor.llamadas[1][1]
    assert "marca-solo-herramienta-7f3a" in revisor.llamadas[1][1]


def test_venta_sola_no_hace_segunda_revision(sesion_agente: Session) -> None:
    s = sesion_agente
    ctx = _con_posicion(s)
    revisor = Falso([APRUEBA])
    d = _despertar(s, ctx, Falso([FILOSOFIA, _venta(CITA)]), revisor, sombra=False)
    assert d is not None
    assert len(revisor.llamadas) == 1
    fila = _una(s, "select revisor_veredicto from agente.decisiones "
                   "where fecha_ny = '2026-11-17'")
    assert fila.revisor_veredicto == "aprobada"


# --- Exploración semanal del universo ---------------------------------------------------

REVISION = {"decision": {"tipo": "revision", "razonamiento": "dejo BBB en seguimiento"}}


def _preparar_exploracion(s: Session) -> herramientas.Contexto:
    libro.abrir_libro(s, HOY)
    ej = tareas.reclamar(s, Tarea.EXPLORACION, HOY)
    assert ej is not None
    return herramientas.Contexto(hoy=HOY, ejecucion_id=ej.id)


def test_exploracion_con_screen_y_ficha_guarda_revision_sin_ordenes(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    ciclo.nacer(s, Falso([FILOSOFIA]))
    _escribe_de_verdad(monkeypatch)
    ctx = _preparar_exploracion(s)
    agente = Falso([
        {"tool": "screen_universe", "args": {"sector": "Technology", "limit": 5}},
        _escribir_ficha({"tesis": "t", "ruptura": RUPTURA}, "BBB"),
        REVISION,
    ])
    d = ciclo.exploracion(s, HOY, ctx, None, llm=agente)
    assert d.tipo == "revision" and d.operaciones == [] and d.id is not None
    fila = _una(s, "select tipo, sombra, revisor_veredicto, propuesta from agente.decisiones")
    assert (fila.tipo, fila.sombra, fila.revisor_veredicto) == ("revision", False, None)
    assert fila.propuesta["operaciones"] == []
    assert [h["nombre"] for h in fila.propuesta["herramientas"]] == [
        "screen_universe", "card_write"]
    assert _una(s, "select count(*) as n from agente.ordenes").n == 0
    assert _ficha_guardada(s, "BBB").contenido["tesis"] == "t"
    primero = json.loads(agente.llamadas[0][1])
    assert "never places" in primero[0]["content"]
    assert "Deep-dive at most 5 candidates" in primero[0]["content"]
    assert "## Your assigned sectors this session" in primero[1]["content"]


def test_exploracion_sin_screen_universe_falla_y_deshace(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    ciclo.nacer(s, Falso([FILOSOFIA]))
    _escribe_de_verdad(monkeypatch)
    ctx = replace(_preparar_exploracion(s), ejecucion_id=None)
    agente = Falso([_escribir_ficha({"tesis": "t", "ruptura": RUPTURA}, "BBB"), REVISION])
    with pytest.raises(ciclo.Fallo, match="screen_universe"):
        ciclo.exploracion(s, HOY, ctx, None, llm=agente)
    assert _una(s, "select count(*) as n from agente.decisiones").n == 0
    assert s.execute(text("select 1 from agente.fichas where ticker = 'BBB'")).first() is None
    total = s.execute(text(
        "select coalesce(sum(coste_usd), 0) from agente.gasto "
        "where fecha_ny = :h and ejecucion_id is null"), {"h": HOY}).scalar_one()
    assert total == Decimal("0.02")


def test_exploracion_sin_cambio_tampoco_vale(sesion_agente: Session) -> None:
    s = sesion_agente
    ciclo.nacer(s, Falso([FILOSOFIA]))
    ctx = _preparar_exploracion(s)
    agente = Falso([{"tool": "screen_universe", "args": {"sector": "Technology"}}, REVISION])
    with pytest.raises(ciclo.Fallo, match="debe dejar"):
        ciclo.exploracion(s, HOY, ctx, None, llm=agente)
    assert _una(s, "select count(*) as n from agente.decisiones").n == 0


def test_exploracion_con_operaciones_falla(sesion_agente: Session) -> None:
    s = sesion_agente
    ciclo.nacer(s, Falso([FILOSOFIA]))
    ctx = _preparar_exploracion(s)
    agente = Falso([
        {"tool": "screen_universe", "args": {"sector": "Technology"}},
        _escribir_ficha({"tesis": "t", "ruptura": RUPTURA}, "BBB"),
        OPERAR,
    ])
    with pytest.raises(ciclo.Fallo, match="operaciones"):
        ciclo.exploracion(s, HOY, ctx, None, llm=agente)
    assert _una(s, "select count(*) as n from agente.decisiones").n == 0
    assert _una(s, "select count(*) as n from agente.ordenes").n == 0


def test_el_razonamiento_del_mensaje_vuelve_en_la_siguiente_vuelta(
        sesion_agente: Session) -> None:
    s = sesion_agente
    hoy = date(2027, 1, 8)

    class ConRazonamientoRegistro(ConRazonamiento):
        def __init__(self, respuestas: list) -> None:
            super().__init__(respuestas)
            self.primer_mensaje: dict | None = None

        def chat_con_herramientas(self, mensajes, herramientas=None, **kw):  # noqa: ANN001, ANN003, ANN202
            r = super().chat_con_herramientas(mensajes, herramientas, **kw)
            if self.primer_mensaje is None:
                self.primer_mensaje = r["mensaje"]
            return r

    llm = ConRazonamientoRegistro(['{"tool": "portfolio", "args": {}}',
                                   '{"decision": {"tipo": "nada", "razonamiento": "espero"}}'])
    g = ciclo.Presupuesto(s, hoy, None, Decimal("0"))
    ciclo._bucle(s, g, llm, herramientas.Contexto(hoy=hoy), "base", [])
    assert llm.primer_mensaje is not None
    segundo = json.loads(llm.llamadas[1][1])
    assert llm.primer_mensaje in segundo
    assert llm.primer_mensaje["reasoning_content"] == "pienso en voz alta"


def test_la_correccion_de_json_devuelve_el_razonamiento(sesion_agente: Session) -> None:
    s = sesion_agente
    llm = ConRazonamiento(["esto no es json", NADA])
    g = ciclo.Presupuesto(s, HOY, None, Decimal("0"))
    d = ciclo._bucle(s, g, llm, herramientas.Contexto(hoy=HOY), "base", [])
    assert d.tipo == "nada"
    segundo = json.loads(llm.llamadas[1][1])
    asistente = next(m for m in segundo if m.get("role") == "assistant")
    assert asistente["content"] == "esto no es json"
    assert asistente["reasoning_content"] == "pienso en voz alta"


def test_cobertura_cuenta_screen_universe_y_exploraciones(sesion_agente: Session) -> None:
    from app.agente import memoria
    from app.agente.models import LlamadaModelo

    s = sesion_agente
    libro.abrir_libro(s, HOY)
    s.add_all([
        LlamadaModelo(etapa="agente", paso=1, modelo="m", enviado=[], respuesta="ok",
                      herramientas_pedidas=[{"function": {"name": "screen_universe"}}],
                      coste_usd=Decimal("0.01")),
        Ejecucion(tarea="exploracion", fecha_ny=HOY, estado="hecha"),
    ])
    s.flush()
    cobertura = memoria.rendimiento_resumen(s, HOY)["coverage"]
    assert cobertura["days_since_universe_search"] is not None
    assert cobertura["exploraciones_30d"] == 1


def test_el_ciclo_recibe_tramos_de_seguimiento_y_no_la_lista_entera(
        sesion_agente: Session) -> None:
    s = sesion_agente
    ctx = _preparar(s)
    ciclo.nacer(s, Falso([FILOSOFIA]))
    s.add(Seguimiento(ticker="BBB", motivo="motivo-semilla-xyz"))
    s.flush()
    agente = Falso([NADA])
    _despertar(s, ctx, agente, Falso([]))
    usuario = json.loads(agente.llamadas[0][1])[1]["content"]
    assert "follow_up_tiers" in usuario
    assert "motivo-semilla-xyz" not in usuario
    linea = next(x for x in usuario.splitlines() if x.startswith('{"follow_up_tiers"'))
    tiers = json.loads(linea)["follow_up_tiers"]
    assert set(tiers) == {"posiciones", "con_ficha", "con_niveles", "resto", "total"}
    assert tiers["resto"] == 1 and tiers["total"] == 1


def test_rendimiento_resumen_incluye_dias_vigente_y_fichas_seguimiento(
        sesion_agente: Session) -> None:
    from app.agente import memoria
    from app.agente.models import Ficha, Precio

    s = sesion_agente
    libro.abrir_libro(s, HOY)
    s.add(PlaybookVersion(version=1, contenido="f", motivo="m", estado="vigente",
                          adoptada_en=datetime(2026, 11, 10, 12, tzinfo=NY)))
    s.add(Ficha(ticker="AAA", contenido={"tesis": "t"},
                creado=datetime(2026, 11, 10, 12, tzinfo=NY),
                actualizado_en=datetime(2026, 11, 14, 12, tzinfo=NY)))
    s.add_all([
        Precio(ticker="AAA", fecha=date(2026, 11, 10), cierre=Decimal("100")),
        Precio(ticker="AAA", fecha=HOY, cierre=Decimal("110")),
    ])
    s.flush()
    res = memoria.rendimiento_resumen(s, HOY)
    assert res["philosophy"]["dias_vigente"] == 7
    assert res["fichas_seguimiento"] == [{
        "ticker": "AAA",
        "dias_desde_actualizacion": 3,
        "retorno_desde_escritura_pct": 10.0,
    }]
