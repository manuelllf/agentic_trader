"""Revisiones semanales, viernes festivos e informes de código de los días sin novedad."""

from __future__ import annotations

import json
from collections.abc import Iterator
from datetime import date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.agente import base, ciclo, libro, servicio, tareas
from app.agente.config import ajustes
from app.agente.datos import Barra
from app.agente.models import (
    Decision,
    Ejecucion,
    Ejecutada,
    Gasto,
    PlaybookVersion,
    Seguimiento,
    Tesis,
)
from app.agente.reloj import Tarea, clave, pendientes_al_arrancar

NY = ZoneInfo("America/New_York")
DIA_24 = date(2026, 12, 24)
DIA_28 = date(2026, 12, 28)
NAVIDAD = date(2026, 12, 25)
ANIO_NUEVO = date(2027, 1, 1)
VIERNES = date(2027, 1, 8)
GRACIAS = date(2026, 11, 26)
_TABLAS = (
    "ejecuciones, eventos, seguimiento, decisiones, ordenes, ejecutadas, movimientos_caja, "
    "splits, precios, valor_diario, noticias, informes, gasto, playbook_versiones, "
    "despertares, tesis, presentaciones_sec, fundamentales, reservas_presupuesto, "
    "llamadas_modelo, fichas, lecciones, preguntas, fuentes, universo, conversaciones, "
    "mensajes, fichas_mejora"
)
_NADA = '{"decision": {"tipo": "nada", "razonamiento": "sin novedades"}}'


def _vaciar() -> None:
    with base.motor().begin() as cx:
        cx.execute(text(
            f"truncate table {', '.join('agente.' + t for t in _TABLAS.split(', '))} "
            "restart identity cascade"))


@pytest.fixture
def base_real(url_base_agente: str, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setattr(ajustes, "database_url", url_base_agente)
    base.motor.cache_clear()
    if hasattr(base, "motor_contable"):
        base.motor_contable.cache_clear()
    _vaciar()
    try:
        yield
    finally:
        _vaciar()
        base.motor().dispose()
        base.motor.cache_clear()
        if hasattr(base, "motor_contable"):
            base.motor_contable().dispose()
            base.motor_contable.cache_clear()


def _ahora(dia: date, hora: int = 17, minuto: int = 30) -> datetime:
    return datetime(dia.year, dia.month, dia.day, hora, minuto, tzinfo=NY)


def _barra(dia: date, cierre: str, apertura: str | None = None) -> Barra:
    return Barra(dia, Decimal(apertura) if apertura else None, None, None,
                 Decimal(cierre), 1000, Decimal("0"), Decimal("1"))


def _falso(datos: dict[str, list[Barra]]):
    def descargar(tickers: list[str], desde: date) -> dict[str, list[Barra]]:
        return {t: datos[t] for t in tickers if t in datos}
    return descargar


def _no_descargar(tickers: list[str], desde: date) -> dict[str, list[Barra]]:
    raise AssertionError("en festivo no se descargan precios")


def _no_extendido(tickers: list[str], franja: object, dia: date) -> dict:
    raise AssertionError("en festivo no se mira el horario extendido")


class _Modelo:
    def __init__(self, respuestas: list[str] | None = None) -> None:
        self.respuestas = list(respuestas or [_NADA])
        self.llamadas: list[object] = []
        self._acumulado = 0.0

    @property
    def usage(self) -> dict:
        return {"cost_usd": self._acumulado}

    def chat(self, system: str, user: str, **_: object) -> str:
        self.llamadas.append((system, user))
        self._acumulado += 0.01
        return self.respuestas.pop(0)

    def chat_con_herramientas(self, mensajes: list, *_a: object, **_k: object) -> dict:
        self.llamadas.append(("", str(mensajes)))
        self._acumulado += 0.01
        texto = self.respuestas.pop(0)
        return {"content": texto, "tool_calls": [],
                "mensaje": {"role": "assistant", "content": texto}}


class _ModeloHerramientas(_Modelo):
    """Modelo falso que puede pedir una herramienta antes de decidir."""

    def __init__(self, respuestas: list[object]) -> None:
        super().__init__([])
        self._respuestas = [r if isinstance(r, str) else json.dumps(r) for r in respuestas]

    def chat_con_herramientas(self, mensajes: list, *_a: object, **_k: object) -> dict:
        self.llamadas.append(("", str(mensajes)))
        self._acumulado += 0.01
        texto = self._respuestas.pop(0)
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


def _filosofia(s: Session) -> None:
    s.add(PlaybookVersion(version=1, contenido="Filosofia de prueba", motivo="prueba",
                          estado="vigente"))
    s.flush()


def _preparar_posicion(s: Session, dia: date, precio: str = "100",
                       spy: str = "500") -> int:
    libro.abrir_libro(s, dia)
    d = Decision(fecha_ny=dia, tipo="nada", propuesta={}, razonamiento="r", modelo="m")
    s.add(d)
    s.flush()
    o = libro.crear_orden(s, d.id, "AAA", "compra", dia, acciones=Decimal("10"))
    s.add(Ejecutada(orden_id=o.id, ejecutada_en=_ahora(dia, 9, 35), acciones=Decimal("10"),
                    precio=Decimal("100"), comision=Decimal("1")))
    o.estado = "ejecutada"
    libro.guardar_precios(s, "AAA", [(dia, None, None, None, Decimal(precio), 1000)])
    libro.guardar_precios(s, "SPY", [(dia, None, None, None, Decimal(spy), 1000)])
    s.flush()
    libro.guardar_valor_diario(s, dia)
    return d.id


def _modelo_en_tareas(monkeypatch: pytest.MonkeyPatch, modelo: _Modelo) -> _Modelo:
    monkeypatch.setattr(ajustes, "ia_activa", True)
    monkeypatch.setattr(tareas, "_modelos", lambda: (modelo, modelo))
    return modelo


def test_dia_sin_novedad_deja_informe_de_codigo_sin_llamar_al_modelo(
        base_real: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(ajustes, "ia_activa", True)
    llamadas: list[str] = []

    def modelos_prohibidos():
        llamadas.append("no debia llamarse")
        raise AssertionError("un dia sin novedad no llama al modelo")

    monkeypatch.setattr(tareas, "_modelos", modelos_prohibidos)
    with base.sesion() as s:
        _preparar_posicion(s, DIA_24)
    barras = {"AAA": [_barra(DIA_24, "100"), _barra(DIA_28, "101")],
              "SPY": [_barra(DIA_24, "500"), _barra(DIA_28, "505")]}
    assert tareas.correr(Tarea.DESPERTAR, DIA_28, _ahora(DIA_28),
                         _falso(barras)) is True
    with base.sesion() as s:
        filas = s.execute(text(
            "select tipo, fecha_ny, decision_id, estado, modelo, titulo, cuerpo, cifras "
            "from agente.informes")).all()
        assert len(filas) == 1
        inf = filas[0]
        assert (inf.tipo, inf.fecha_ny, inf.decision_id, inf.estado, inf.modelo) == (
            "parte_diario", DIA_28, None, "publicado", None)
        assert inf.cifras["revision"] == "sin_novedad"
        assert inf.cifras["cartera"]["valor_total"] == "5009.00"
        assert inf.cifras["posiciones"][0]["ticker"] == "AAA"
        assert inf.cifras["cambio_dia_pct"] == "0.20"
        assert inf.cifras["spy_dia_pct"] == "1.00"
        assert "2026-12-28" in inf.cuerpo
        assert "No hubo motivo para actuar" in inf.cuerpo
        assert "AAA" in inf.cuerpo
        assert "no ejecuté ninguna operación" in inf.cuerpo
        assert s.execute(text("select count(*) from agente.gasto")).scalar_one() == 0
        assert s.execute(text(
            "select count(*) from agente.llamadas_modelo")).scalar_one() == 0
        assert s.execute(text(
            "select count(*) from agente.decisiones")).scalar_one() == 1
    assert llamadas == []


def test_el_parte_diario_de_una_fecha_pasada_se_puede_crear_y_es_idempotente(
        base_real: None) -> None:
    from app.agente import informes

    with base.sesion() as s:
        _preparar_posicion(s, DIA_24)
        libro.guardar_precios(s, "AAA", [(DIA_28, None, None, None, Decimal("101"), 1)])
        libro.guardar_precios(s, "SPY", [(DIA_28, None, None, None, Decimal("505"), 1)])
        libro.guardar_valor_diario(s, DIA_28)
        primera = informes.generar_parte_diario(s, DIA_28)
        s.flush()
        primera_id = primera.id
    with base.sesion() as s:
        otra = informes.generar_parte_diario(s, DIA_28)
        assert otra.id == primera_id
        assert s.execute(text(
            "select count(*) from agente.informes where fecha_ny = :d"),
            {"d": DIA_28}).scalar_one() == 1


def test_la_misma_tarea_dos_veces_deja_un_solo_informe(
        base_real: None, monkeypatch: pytest.MonkeyPatch) -> None:
    _modelo_en_tareas(monkeypatch, _Modelo([]))
    with base.sesion() as s:
        _preparar_posicion(s, DIA_24)
    barras = {"AAA": [_barra(DIA_24, "100"), _barra(DIA_28, "101")],
              "SPY": [_barra(DIA_24, "500"), _barra(DIA_28, "505")]}
    assert tareas.correr(Tarea.DESPERTAR, DIA_28, _ahora(DIA_28),
                         _falso(barras)) is True
    assert tareas.correr(Tarea.DESPERTAR, DIA_28, _ahora(DIA_28),
                         _falso(barras)) is False
    with base.sesion() as s:
        assert s.execute(text(
            "select count(*) from agente.informes where fecha_ny = :d"),
            {"d": DIA_28}).scalar_one() == 1


def test_viernes_festivo_hace_revision_con_el_ultimo_cierre_y_sin_escribir_precios(
        base_real: None, monkeypatch: pytest.MonkeyPatch) -> None:
    modelo = _modelo_en_tareas(monkeypatch, _Modelo([_NADA]))
    with base.sesion() as s:
        _filosofia(s)
        libro.abrir_libro(s, DIA_24)
        libro.guardar_precios(s, "AAA", [(DIA_24, None, None, None, Decimal("100"), 1)])
        libro.guardar_precios(s, "SPY", [(DIA_24, None, None, None, Decimal("500"), 1)])
        ej = Ejecucion(tarea="despertar", fecha_ny=DIA_24, estado="hecha")
        s.add(ej)
        s.flush()
        s.add(Decision(ejecucion_id=ej.id, fecha_ny=DIA_24, tipo="nada", propuesta={},
                       razonamiento="r", modelo="m"))
    assert tareas.correr(Tarea.DESPERTAR, NAVIDAD, _ahora(NAVIDAD), _no_descargar,
                         _no_extendido) is True
    assert len(modelo.llamadas) == 1
    prompt = str(modelo.llamadas[0])
    assert "market is closed" in prompt
    assert "2026-12-24" in prompt
    assert "last stored close" in prompt
    with base.sesion() as s:
        pend = s.execute(text(
            "select datos from agente.eventos where tipo = 'ciclo_pendiente'")).scalars().all()
        assert pend[-1]["motivos"] == ["revision_semanal"]
        assert s.execute(text(
            "select count(*) from agente.valor_diario where fecha = :d"),
            {"d": NAVIDAD}).scalar_one() == 0
        assert s.execute(text(
            "select count(*) from agente.precios where fecha = :d"),
            {"d": NAVIDAD}).scalar_one() == 0
        assert s.execute(text(
            "select count(*) from agente.decisiones where fecha_ny = :d"),
            {"d": NAVIDAD}).scalar_one() == 1


def test_viernes_festivo_ordena_al_siguiente_dia_de_bolsa(
        base_real: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(ajustes, "ia_activa", True)
    with base.sesion() as s:
        d = Decision(fecha_ny=date(2026, 12, 31), tipo="operar", propuesta={},
                     razonamiento="r", modelo="m")
        s.add(d)
        s.flush()
        decision_id = d.id
        operacion = ciclo.Operacion(ticker="AAA", lado="compra", importe=Decimal("100"))
        ciclo._crear_ordenes(
            s, ciclo.Decision(tipo="operar", razonamiento="r", operaciones=[operacion]),
            decision_id, ANIO_NUEVO)
        fecha = s.execute(text("select fecha_objetivo from agente.ordenes")).scalar_one()
    assert fecha == date(2027, 1, 4)
    assert ciclo._proxima_sesion(NAVIDAD) == DIA_28


def test_viernes_festivo_no_repite_alertas_de_precio_ni_puntua_tesis_dos_veces(
        base_real: None, monkeypatch: pytest.MonkeyPatch) -> None:
    _modelo_en_tareas(monkeypatch, _Modelo([_NADA]))
    with base.sesion() as s:
        _filosofia(s)
        libro.abrir_libro(s, date(2026, 12, 30))
        d = Decision(fecha_ny=date(2026, 12, 30), tipo="nada", propuesta={},
                     razonamiento="r", modelo="m")
        s.add(d)
        s.flush()
        o = libro.crear_orden(s, d.id, "AAA", "compra", date(2026, 12, 30),
                              acciones=Decimal("10"))
        s.add(Ejecutada(orden_id=o.id, ejecutada_en=_ahora(date(2026, 12, 30), 9, 35),
                        acciones=Decimal("10"), precio=Decimal("100"),
                        comision=Decimal("1")))
        o.estado = "ejecutada"
        libro.guardar_precios(s, "AAA", [
            (date(2026, 12, 30), None, None, None, Decimal("100"), 1),
            (date(2026, 12, 31), None, None, None, Decimal("106"), 1)])
        libro.guardar_precios(s, "SPY", [
            (date(2026, 12, 30), None, None, None, Decimal("500"), 1),
            (date(2026, 12, 31), None, None, None, Decimal("502"), 1)])
        s.add(Seguimiento(ticker="AAA", motivo="m", niveles=[
            {"precio": "105", "direccion": "arriba", "motivo": "ruptura"}]))
        s.add(Tesis(decision_id=d.id, ticker="AAA", texto="",
                    precio_referencia=Decimal("100"),
                    fecha_referencia=date(2026, 12, 30),
                    objetivo=Decimal("105"), invalidacion=Decimal("90"),
                    fecha_limite=date(2027, 3, 31), confianza="media", estado="abierta"))
        s.flush()
        libro.guardar_valor_diario(s, date(2026, 12, 31))
    assert tareas.correr(Tarea.DESPERTAR, ANIO_NUEVO, _ahora(ANIO_NUEVO), _no_descargar,
                         _no_extendido) is True
    with base.sesion() as s:
        assert s.execute(text(
            "select count(*) from agente.eventos where tipo = 'nivel_cruzado' "
            "and ejecucion_id in (select id from agente.ejecuciones where fecha_ny = :d)"),
            {"d": ANIO_NUEVO}).scalar_one() == 0
        assert s.execute(text(
            "select estado from agente.tesis")).scalar_one() == "abierta"
        assert s.execute(text(
            "select count(*) from agente.eventos where tipo = 'tesis_resuelta'"
        )).scalar_one() == 0
        assert s.execute(text(
            "select count(*) from agente.valor_diario where fecha = :d"),
            {"d": ANIO_NUEVO}).scalar_one() == 0
        assert s.execute(text(
            "select count(*) from agente.precios where fecha = :d"),
            {"d": ANIO_NUEVO}).scalar_one() == 0


def test_viernes_normal_sin_noticias_usa_el_motivo_semanal(
        base_real: None, monkeypatch: pytest.MonkeyPatch) -> None:
    modelo = _modelo_en_tareas(monkeypatch, _Modelo([_NADA]))
    with base.sesion() as s:
        _filosofia(s)
        libro.abrir_libro(s, date(2027, 1, 7))
        libro.guardar_precios(s, "AAA", [
            (date(2027, 1, 7), None, None, None, Decimal("100"), 1)])
        libro.guardar_precios(s, "SPY", [
            (date(2027, 1, 7), None, None, None, Decimal("500"), 1)])
        ej = Ejecucion(tarea="despertar", fecha_ny=date(2027, 1, 7), estado="hecha")
        s.add(ej)
        s.flush()
        s.add(Decision(ejecucion_id=ej.id, fecha_ny=date(2027, 1, 7), tipo="nada",
                       propuesta={}, razonamiento="r", modelo="m"))
    barras = {"AAA": [_barra(date(2027, 1, 7), "100"), _barra(VIERNES, "100")],
              "SPY": [_barra(date(2027, 1, 7), "500"), _barra(VIERNES, "500")]}
    assert tareas.correr(Tarea.DESPERTAR, VIERNES, _ahora(VIERNES),
                         _falso(barras)) is True
    assert len(modelo.llamadas) == 1
    with base.sesion() as s:
        pend = s.execute(text(
            "select datos from agente.eventos where tipo = 'ciclo_pendiente' "
            "order by id desc limit 1")).scalar_one()
        assert pend["motivos"] == ["revision_semanal"]
        assert s.execute(text(
            "select count(*) from agente.decisiones where fecha_ny = :d"),
            {"d": VIERNES}).scalar_one() == 1


def test_viernes_con_noticia_hace_una_sola_sesion_con_los_dos_motivos(
        base_real: None, monkeypatch: pytest.MonkeyPatch) -> None:
    modelo = _modelo_en_tareas(monkeypatch, _Modelo([_NADA]))
    with base.sesion() as s:
        _filosofia(s)
        libro.abrir_libro(s, date(2027, 1, 7))
        d = Decision(fecha_ny=date(2027, 1, 7), tipo="nada", propuesta={},
                     razonamiento="r", modelo="m")
        s.add(d)
        s.flush()
        o = libro.crear_orden(s, d.id, "AAA", "compra", date(2027, 1, 7),
                              acciones=Decimal("10"))
        s.add(Ejecutada(orden_id=o.id, ejecutada_en=_ahora(date(2027, 1, 7), 9, 35),
                        acciones=Decimal("10"), precio=Decimal("100"),
                        comision=Decimal("1")))
        o.estado = "ejecutada"
        libro.guardar_precios(s, "AAA", [
            (date(2027, 1, 7), None, None, None, Decimal("100"), 1)])
        libro.guardar_precios(s, "SPY", [
            (date(2027, 1, 7), None, None, None, Decimal("500"), 1)])
        s.add(Seguimiento(ticker="AAA", motivo="m", niveles=[
            {"precio": "105", "direccion": "arriba", "motivo": "ruptura"}]))
        ej = Ejecucion(tarea="despertar", fecha_ny=date(2027, 1, 7), estado="hecha")
        s.add(ej)
        s.flush()
        s.add(Decision(ejecucion_id=ej.id, fecha_ny=date(2027, 1, 7), tipo="nada",
                       propuesta={}, razonamiento="r", modelo="m"))
    barras = {"AAA": [_barra(date(2027, 1, 7), "100"), _barra(VIERNES, "106")],
              "SPY": [_barra(date(2027, 1, 7), "500"), _barra(VIERNES, "500")]}
    assert tareas.correr(Tarea.DESPERTAR, VIERNES, _ahora(VIERNES),
                         _falso(barras)) is True
    assert len(modelo.llamadas) == 1
    with base.sesion() as s:
        pend = s.execute(text(
            "select datos from agente.eventos where tipo = 'ciclo_pendiente' "
            "order by id desc limit 1")).scalar_one()
        assert pend["motivos"] == ["nivel_cruzado", "revision_semanal"]
        assert s.execute(text(
            "select count(*) from agente.decisiones where fecha_ny = :d"),
            {"d": VIERNES}).scalar_one() == 1


def test_exploracion_corre_en_viernes_festivo_y_dice_mercado_cerrado(
        base_real: None, monkeypatch: pytest.MonkeyPatch) -> None:
    import app.llm
    from app.agente import herramientas

    modelo = _ModeloHerramientas([
        {"tool": "screen_universe", "args": {"sector": "Technology", "sort": "pe_bajo"}},
        '{"decision": {"tipo": "revision", "razonamiento": "sin cambios"}}',
    ])
    monkeypatch.setattr(ajustes, "ia_activa", True)
    monkeypatch.setattr(app.llm, "get_llm", lambda **_: modelo)
    monkeypatch.setattr(herramientas, "ejecutar",
                        lambda s, nombre, args, ctx: {"columns": "ticker", "rows": []})
    with base.sesion() as s:
        _filosofia(s)
        libro.abrir_libro(s, DIA_24)
        libro.guardar_precios(s, "AAA", [(DIA_24, None, None, None, Decimal("100"), 1)])
    assert tareas.correr(Tarea.EXPLORACION, ANIO_NUEVO, _ahora(ANIO_NUEVO, 18, 30)) is True
    assert len(modelo.llamadas) == 2
    prompt = str(modelo.llamadas[0])
    assert "market is closed" in prompt
    assert "2026-12-24" in prompt
    assert "last stored close" in prompt
    with base.sesion() as s:
        fila = s.execute(text(
            "select x.tarea, x.estado, d.fecha_ny, d.tipo from agente.ejecuciones x "
            "join agente.decisiones d on d.ejecucion_id = x.id "
            "where x.tarea = 'exploracion'")).one()
        assert (fila.tarea, fila.estado, fila.fecha_ny, fila.tipo) == (
            "exploracion", "hecha", ANIO_NUEVO, "revision")
        assert s.execute(text(
            "select count(*) from agente.valor_diario where fecha = :d"),
            {"d": ANIO_NUEVO}).scalar_one() == 0
        assert s.execute(text(
            "select count(*) from agente.precios where fecha = :d"),
            {"d": ANIO_NUEVO}).scalar_one() == 0


def test_viernes_con_presupuesto_agotado_deja_informe_de_codigo(
        base_real: None, monkeypatch: pytest.MonkeyPatch) -> None:
    modelo = _modelo_en_tareas(monkeypatch, _Modelo([]))
    monkeypatch.setattr(ajustes, "coste_estimado_llamada_usd", Decimal("0.02"))
    with base.sesion() as s:
        _filosofia(s)
        libro.abrir_libro(s, date(2027, 1, 7))
        libro.guardar_precios(s, "AAA", [
            (date(2027, 1, 7), None, None, None, Decimal("100"), 1)])
        libro.guardar_precios(s, "SPY", [
            (date(2027, 1, 7), None, None, None, Decimal("500"), 1)])
        s.add(Gasto(fecha_ny=VIERNES, tipo="ia", proveedor="deepseek", modelo="m",
                    coste_usd=Decimal("0.49")))
        ej = Ejecucion(tarea="despertar", fecha_ny=date(2027, 1, 7), estado="hecha")
        s.add(ej)
        s.flush()
        s.add(Decision(ejecucion_id=ej.id, fecha_ny=date(2027, 1, 7), tipo="nada",
                       propuesta={}, razonamiento="r", modelo="m"))
    barras = {"AAA": [_barra(date(2027, 1, 7), "100"), _barra(VIERNES, "100")],
              "SPY": [_barra(date(2027, 1, 7), "500"), _barra(VIERNES, "500")]}
    assert tareas.correr(Tarea.DESPERTAR, VIERNES, _ahora(VIERNES),
                         _falso(barras)) is True
    assert modelo.llamadas == []
    with base.sesion() as s:
        inf = s.execute(text(
            "select tipo, fecha_ny, decision_id, estado, modelo, cuerpo, cifras "
            "from agente.informes")).one()
        assert (inf.tipo, inf.fecha_ny, inf.decision_id, inf.modelo) == (
            "parte_diario", VIERNES, None, None)
        assert inf.cifras["revision"] == "no_realizada"
        assert "no se pudo hacer" in inf.cuerpo
        assert "presupuesto" in inf.cuerpo
        assert s.execute(text(
            "select count(*) from agente.eventos where tipo = 'presupuesto_agotado'"
        )).scalar_one() == 1
        assert s.execute(text(
            "select estado from agente.ejecuciones where fecha_ny = :d"),
            {"d": VIERNES}).scalar_one() == "hecha"


def test_festivo_que_no_es_viernes_no_hace_nada(
        base_real: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(tareas, "_modelos",
                        lambda: (_ for _ in ()).throw(AssertionError("no debia llamar")))
    for tarea in Tarea:
        assert tareas.correr(tarea, GRACIAS, _ahora(GRACIAS, 17, 30),
                             _no_descargar, _no_extendido) is False
    with base.sesion() as s:
        assert s.execute(text("select count(*) from agente.ejecuciones")).scalar_one() == 0
        assert s.execute(text("select count(*) from agente.eventos")).scalar_one() == 0


def test_jueves_con_motivo_mantiene_el_comportamiento(
        base_real: None, monkeypatch: pytest.MonkeyPatch) -> None:
    modelo = _modelo_en_tareas(monkeypatch, _Modelo([_NADA]))
    antes = DIA_24 - timedelta(days=1)
    with base.sesion() as s:
        _filosofia(s)
        libro.abrir_libro(s, antes)
        d = Decision(fecha_ny=antes, tipo="nada", propuesta={}, razonamiento="r",
                     modelo="m")
        s.add(d)
        s.flush()
        o = libro.crear_orden(s, d.id, "AAA", "compra", antes, acciones=Decimal("10"))
        s.add(Ejecutada(orden_id=o.id, ejecutada_en=_ahora(antes, 9, 35),
                        acciones=Decimal("10"), precio=Decimal("100"),
                        comision=Decimal("1")))
        o.estado = "ejecutada"
        libro.guardar_precios(s, "AAA", [
            (antes, None, None, None, Decimal("100"), 1)])
        libro.guardar_precios(s, "SPY", [
            (antes, None, None, None, Decimal("500"), 1)])
        s.add(Seguimiento(ticker="AAA", motivo="m", niveles=[
            {"precio": "105", "direccion": "arriba", "motivo": "ruptura"}]))
        ej = Ejecucion(tarea="despertar", fecha_ny=antes, estado="hecha")
        s.add(ej)
        s.flush()
        s.add(Decision(ejecucion_id=ej.id, fecha_ny=antes, tipo="nada", propuesta={},
                       razonamiento="r", modelo="m"))
    barras = {"AAA": [_barra(antes, "100"), _barra(DIA_24, "106")],
              "SPY": [_barra(antes, "500"), _barra(DIA_24, "505")]}
    assert tareas.correr(Tarea.DESPERTAR, DIA_24, _ahora(DIA_24),
                         _falso(barras)) is True
    assert len(modelo.llamadas) == 1
    assert "market is closed" not in str(modelo.llamadas[0])
    with base.sesion() as s:
        pend = s.execute(text(
            "select datos from agente.eventos where tipo = 'ciclo_pendiente' "
            "order by id desc limit 1")).scalar_one()
        assert pend["motivos"] == ["nivel_cruzado"]


def test_pendientes_al_arrancar_recupera_revision_y_exploracion_del_viernes_festivo(
) -> None:
    pendientes = pendientes_al_arrancar(_ahora(ANIO_NUEVO, 20, 0), set())
    pares = [(tarea, dia) for tarea, dia in pendientes]
    assert pares.count((Tarea.DESPERTAR, ANIO_NUEVO)) == 1
    assert pares.count((Tarea.EXPLORACION, ANIO_NUEVO)) == 1
    assert pares.index((Tarea.DESPERTAR, ANIO_NUEVO)) < pares.index(
        (Tarea.EXPLORACION, ANIO_NUEVO))
    hechas = {clave(tarea, dia) for tarea, dia in pendientes}
    assert pendientes_al_arrancar(_ahora(ANIO_NUEVO, 20, 0), hechas) == []
    sabado = pendientes_al_arrancar(_ahora(date(2027, 1, 2), 12, 0), set())
    pares_sabado = [(tarea, dia) for tarea, dia in sabado]
    assert pares_sabado.count((Tarea.DESPERTAR, ANIO_NUEVO)) == 1
    assert pares_sabado.count((Tarea.EXPLORACION, ANIO_NUEVO)) == 1
    assert pares_sabado.count((Tarea.EJECUCION, ANIO_NUEVO)) == 0


def test_trabajo_del_planificador_solo_corre_revision_y_exploracion_en_festivo(
        monkeypatch: pytest.MonkeyPatch) -> None:
    llamadas: list[tuple[Tarea, date]] = []

    class Reloj:
        @classmethod
        def now(cls, tz: object) -> datetime:
            return _ahora(ANIO_NUEVO, 17, 30)

    monkeypatch.setattr(servicio, "datetime", Reloj)
    monkeypatch.setattr(servicio, "correr",
                        lambda tarea, fecha, ahora: llamadas.append((tarea, fecha)) or True)
    servicio._trabajo(Tarea.DESPERTAR)
    servicio._trabajo(Tarea.EXPLORACION)
    servicio._trabajo(Tarea.EJECUCION)
    servicio._trabajo(Tarea.PREPARACION)
    servicio._trabajo(Tarea.VIGIA_PREVIO)
    servicio._trabajo(Tarea.CONSOLIDACION)
    assert llamadas == [(Tarea.DESPERTAR, ANIO_NUEVO), (Tarea.EXPLORACION, ANIO_NUEVO)]


def test_reintento_en_hora_punta_sigue_en_viernes_festivo(
        monkeypatch: pytest.MonkeyPatch) -> None:
    llamadas: list[tuple[Tarea, date]] = []

    class Reloj:
        @classmethod
        def now(cls, tz: object) -> datetime:
            return _ahora(ANIO_NUEVO, 17, 30)

    monkeypatch.setattr(servicio, "datetime", Reloj)
    monkeypatch.setattr(servicio, "time", type("T", (), {"sleep": staticmethod(lambda _s: None)}))
    monkeypatch.setattr(servicio, "correr",
                        lambda tarea, fecha, ahora: llamadas.append((tarea, fecha)) or True)
    servicio._reintentar_en_hora_punta(Tarea.EXPLORACION, ANIO_NUEVO)
    assert llamadas == [(Tarea.EXPLORACION, ANIO_NUEVO)]


def test_ultima_sesion_cuenta_la_revision_del_viernes_festivo(
        base_real: None) -> None:
    with base.sesion() as s:
        ej = Ejecucion(tarea="despertar", fecha_ny=ANIO_NUEVO, estado="hecha")
        s.add(ej)
        s.flush()
        s.add(Decision(ejecucion_id=ej.id, fecha_ny=ANIO_NUEVO, tipo="nada",
                       propuesta={}, razonamiento="r", modelo="m"))
        from app.agente import despertares
        assert despertares.ultima_sesion(s, date(2027, 1, 4)) == ANIO_NUEVO
        r = despertares.razones(
            s, date(2027, 1, 4),
            s.execute(text(
                "insert into agente.ejecuciones (tarea, fecha_ny) "
                "values ('despertar', '2027-01-04') returning id")).scalar_one(), False)
        assert r["ultima_sesion"] == ANIO_NUEVO.isoformat()
        assert r["dias_desde_ultima_sesion"] == 3
        assert "periodo" not in r["motivos"]
