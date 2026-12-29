"""Tareas y servicio del agente contra la base real de pruebas."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.agente import (
    avisos,
    base,
    ciclo,
    despertares,
    informes,
    libro,
    sec,
    servicio,
    tareas,
    universo_foto,
)
from app.agente.config import ajustes
from app.agente.datos import Barra, Extendido, Franja
from app.agente.models import (
    Decision,
    Ejecucion,
    Ejecutada,
    Ficha,
    Fundamentales,
    Gasto,
    Leccion,
    Noticia,
    PlaybookVersion,
    Seguimiento,
)
from app.agente.reloj import Tarea
from app.config import settings

NY = ZoneInfo("America/New_York")
D1, D2 = date(2026, 11, 17), date(2026, 11, 18)
_TABLAS = ("ejecuciones, eventos, seguimiento, decisiones, ordenes, ejecutadas, "
           "movimientos_caja, splits, precios, valor_diario, noticias, informes, gasto, "
           "playbook_versiones")


@pytest.fixture(autouse=True)
def _comision_fija(monkeypatch):
    monkeypatch.setattr(settings, "commission_per_share", 0.005)
    monkeypatch.setattr(settings, "commission_min", 1)
    monkeypatch.setattr(settings, "commission_max_pct", 1)


def _vaciar() -> None:
    with base.motor().begin() as cx:
        cx.execute(text(f"truncate table {', '.join('agente.' + t for t in _TABLAS.split(', '))} "
                        "restart identity cascade"))


@pytest.fixture
def base_real(url_base_agente: str, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """Base de pruebas para código que abre sus propias sesiones; se vacía antes y después."""
    monkeypatch.setattr(ajustes, "database_url", url_base_agente)
    base.motor.cache_clear()
    _vaciar()
    try:
        yield
    finally:
        _vaciar()
        base.motor().dispose()
        base.motor.cache_clear()


def _ahora(dia: date, hora: int = 17, minuto: int = 30) -> datetime:
    return datetime(dia.year, dia.month, dia.day, hora, minuto, tzinfo=NY)


def _barra(dia: date, cierre: str, apertura: str | None = None) -> Barra:
    c = Decimal(cierre)
    a = Decimal(apertura) if apertura else None
    return Barra(dia, a, None, None, c, 1000, Decimal("0"), Decimal("1"))


def _falso(datos: dict[str, list[Barra]], llamadas: list | None = None):
    def descargar(tickers: list[str], desde: date) -> dict[str, list[Barra]]:
        if llamadas is not None:
            llamadas.append((list(tickers), desde))
        return {t: datos[t] for t in tickers if t in datos}
    return descargar


def _no_debe_llamarse(tickers: list[str], desde: date) -> dict[str, list[Barra]]:
    raise AssertionError("no debía descargar")


def _caida(tickers: list[str], desde: date) -> dict[str, list[Barra]]:
    raise RuntimeError("sin red")


def _ej(s: Session, tarea: Tarea, dia: date) -> Ejecucion:
    ej = tareas.reclamar(s, tarea, dia)
    assert ej is not None
    return ej


def _decision(s: Session) -> int:
    d = Decision(fecha_ny=D1, tipo="operar", propuesta={}, razonamiento="r", modelo="m")
    s.add(d)
    s.flush()
    return d.id


def _con_posicion(s: Session, ticker: str = "AAA") -> None:
    """Libro abierto con 10 acciones compradas a 100 el día D1."""
    libro.abrir_libro(s, D1)
    o = libro.crear_orden(s, _decision(s), ticker, "compra", D1, acciones=Decimal("10"))
    s.add(Ejecutada(orden_id=o.id, ejecutada_en=_ahora(D1, 9, 35), acciones=Decimal("10"),
                    precio=Decimal("100"), comision=Decimal("1")))
    o.estado = "ejecutada"
    s.flush()


def _eventos(s: Session) -> list:
    s.flush()
    return s.execute(text(
        "select origen, tipo, ticker, datos from agente.eventos order by id")).all()


def _cuenta(s: Session, tabla: str) -> int:
    return s.execute(text(f"select count(*) from agente.{tabla}")).scalar_one()


def test_reclamar_dos_veces_la_segunda_es_none(sesion_agente: Session) -> None:
    assert tareas.reclamar(sesion_agente, Tarea.DESPERTAR, D1) is not None
    assert tareas.reclamar(sesion_agente, Tarea.DESPERTAR, D1) is None
    assert tareas.reclamar(sesion_agente, Tarea.DESPERTAR, D2) is not None


def test_reclamar_hecha_no_se_repite(sesion_agente: Session) -> None:
    ej = _ej(sesion_agente, Tarea.EJECUCION, D1)
    tareas.terminar(sesion_agente, ej, None)
    assert ej.estado == "hecha"
    assert tareas.reclamar(sesion_agente, Tarea.EJECUCION, D1) is None


def test_reclamar_fallida_un_unico_reintento(sesion_agente: Session) -> None:
    s = sesion_agente
    tareas.terminar(s, _ej(s, Tarea.DESPERTAR, D1), "boom")
    ej = tareas.reclamar(s, Tarea.DESPERTAR, D1)
    assert ej is not None
    assert ej.estado == "en_curso"
    assert ej.error == "reintento: boom"
    tareas.terminar(s, ej, "otra vez")
    assert ej.estado == "fallida"
    assert ej.error == "reintento: otra vez"
    assert tareas.reclamar(s, Tarea.DESPERTAR, D1) is None


def test_terminar_recorta_el_error(sesion_agente: Session) -> None:
    ej = _ej(sesion_agente, Tarea.DESPERTAR, D1)
    tareas.terminar(sesion_agente, ej, "x" * 5000)
    assert len(ej.error) == 2000


def test_tickers_vigilados_une_sin_duplicados(sesion_agente: Session) -> None:
    s = sesion_agente
    _con_posicion(s, "BBB")
    s.add_all([Seguimiento(ticker="AAA", motivo="m"), Seguimiento(ticker="BBB", motivo="m"),
               Seguimiento(ticker="CCC", motivo="m", desde=date(2026, 11, 1),
                           hasta=date(2026, 11, 20))])
    assert tareas.tickers_vigilados(s) == ["AAA", "BBB"]


def test_despertar_sin_tickers_abre_el_libro(sesion_agente: Session) -> None:
    s = sesion_agente
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _no_debe_llamarse)
    assert libro.caja(s) == Decimal("5000")
    fila = s.execute(text(
        "select caja, valor_posiciones, valor_total from agente.v_valor_diario "
        "where fecha = :f"), {"f": D2}).one()
    assert (fila.caja, fila.valor_posiciones, fila.valor_total) == (5000, 0, 5000)


def test_despertar_con_nivel_cruzado_avisa(sesion_agente: Session) -> None:
    s = sesion_agente
    _con_posicion(s)
    s.add(Seguimiento(ticker="AAA", motivo="m", niveles=[
        {"precio": "105", "direccion": "arriba", "motivo": "ruptura"}]))
    llamadas: list = []
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "106")]}
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras, llamadas))

    assert llamadas == [(["SPY"], D2 - timedelta(days=400)),
                          (["AAA"], D2 - timedelta(days=400))]
    assert _cuenta(s, "precios") == 2
    ev = _eventos(s)
    cruce = next(e for e in ev if e.tipo == "nivel_cruzado")
    assert (cruce.origen, cruce.ticker, cruce.datos) == ("vigia", "AAA", {"valor": "105"})
    assert ev[-2].tipo == "ciclo_pendiente"
    assert _cuenta(s, "valor_diario") == 1


def test_despertar_sin_precios_de_la_mayoria_falla(sesion_agente: Session) -> None:
    s = sesion_agente
    for t in ("AAA", "BBB", "CCC"):
        s.add(Seguimiento(ticker=t, motivo="m"))
    s.flush()
    with pytest.raises(RuntimeError, match="sin precios para 3 de 3"):
        tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso({}))


def test_despertar_con_pocos_sin_precios_sigue_y_lo_anota(sesion_agente: Session) -> None:
    s = sesion_agente
    for t in ("AAA", "BBB", "CCC", "DDD"):
        s.add(Seguimiento(ticker=t, motivo="m"))
    s.flush()
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "101")],
              "BBB": [_barra(D1, "50"), _barra(D2, "51")],
              "CCC": [_barra(D1, "20"), _barra(D2, "21")]}
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras))
    assert _cuenta(s, "precios") == 6
    sin = [e for e in _eventos(s) if e.tipo == "sin_datos"]
    assert len(sin) == 1 and sin[0].datos == {"tickers": ["DDD"]}


def test_despertar_sin_cierre_de_hoy_no_guarda_valor(sesion_agente: Session) -> None:
    s = sesion_agente
    _con_posicion(s)
    barras = {"AAA": [_barra(D1, "100")]}
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras))
    ev = _eventos(s)
    pares = [(e.tipo, e.datos) for e in ev]
    assert ("sin_cierre", {"tickers": ["AAA"]}) in pares
    assert any(t == "ciclo_pendiente" for t, _ in pares)
    assert _cuenta(s, "valor_diario") == 0


def test_despertar_registra_dividendos(sesion_agente: Session) -> None:
    s = sesion_agente
    _con_posicion(s)
    dia = Barra(D2, None, None, None, Decimal("100"), 1, Decimal("0.5"), Decimal("1"))
    barras = {"AAA": [_barra(D1, "100"), dia]}
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras))
    n = s.execute(text(
        "select importe from agente.movimientos_caja where tipo = 'dividendo'")).scalar_one()
    assert n == Decimal("5.00")


def _orden_pendiente(s: Session) -> int:
    libro.abrir_libro(s, D1)
    o = libro.crear_orden(s, _decision(s), "AAA", "compra", D2, acciones=Decimal("10"))
    return o.id


def test_ejecucion_ejecuta_la_orden_con_la_apertura(sesion_agente: Session) -> None:
    s = sesion_agente
    orden_id = _orden_pendiente(s)
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "101", apertura="100")]}
    tareas.hacer_ejecucion(s, _ej(s, Tarea.EJECUCION, D2), D2, _ahora(D2, 9, 35), _falso(barras))
    estado = s.execute(text("select estado from agente.ordenes where id = :i"),
                       {"i": orden_id}).scalar_one()
    assert estado == "ejecutada"
    ev = _eventos(s)
    assert [(e.origen, e.tipo, e.ticker) for e in ev] == [("ejecutor", "orden_ejecutada", "AAA")]


def test_ejecucion_compra_fracciones_por_importe(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, D1)
    libro.crear_orden(s, _decision(s), "MSFT", "compra", D2, importe=Decimal("300"))
    barras = {"MSFT": [_barra(D1, "518"), _barra(D2, "520", apertura="517.99")]}
    tareas.hacer_ejecucion(s, _ej(s, Tarea.EJECUCION, D2), D2, _ahora(D2, 9, 35), _falso(barras))
    acciones = s.execute(text("select acciones from agente.ejecutadas")).scalar_one()
    # 300 $ menos su comisión (1 $), a 517,99: una fracción con cuatro decimales.
    assert acciones == Decimal("0.5772")


def test_preparacion_guarda_precios_y_fundamentales(sesion_agente: Session) -> None:
    s = sesion_agente
    for t in ("AAA", "BBB", "CCC"):
        s.add(Seguimiento(ticker=t, motivo="m"))
    barras = {t: [_barra(D1, "10"), _barra(D2, "11")] for t in ("AAA", "BBB", "CCC")}

    def leer(t: str) -> dict:
        if t == "CCC":
            raise TimeoutError("Yahoo no contesta")
        return {"forwardPE": 12.0, "next_earnings_date": date(2027, 1, 27)}

    tareas.hacer_preparacion(s, _ej(s, Tarea.PREPARACION, D2), D2, _falso(barras), leer)
    assert _cuenta(s, "precios") == 6
    filas = s.execute(text("select ticker, fecha_ny, datos from agente.fundamentales "
                           "order by ticker")).all()
    assert [(f.ticker, f.fecha_ny) for f in filas] == [("AAA", D2), ("BBB", D2)]
    assert filas[0].datos == {"forwardPE": 12.0, "next_earnings_date": "2027-01-27"}
    ev = [e for e in _eventos(s) if e.tipo == "preparacion"]
    assert ev[0].datos == {"empresas": 3, "fundamentales": 2, "sin_fundamentales": ["CCC"]}
    # Al día siguiente se sobrescribe: una fila por empresa, sin crecer.
    tareas.hacer_preparacion(s, _ej(s, Tarea.PREPARACION, D2 + timedelta(days=1)),
                             D2 + timedelta(days=1), _falso(barras), lambda t: {"forwardPE": 9.0})
    assert _cuenta(s, "fundamentales") == 3


def test_preparacion_sin_fundamentales_de_la_mayoria_falla(sesion_agente: Session) -> None:
    s = sesion_agente
    for t in ("AAA", "BBB"):
        s.add(Seguimiento(ticker=t, motivo="m"))
    barras = {t: [_barra(D2, "11")] for t in ("AAA", "BBB")}

    def roto(t: str) -> dict:
        raise TimeoutError("sin Yahoo")

    with pytest.raises(RuntimeError, match="sin fundamentales"):
        tareas.hacer_preparacion(s, _ej(s, Tarea.PREPARACION, D2), D2, _falso(barras), roto)


def test_preparacion_sin_lectura_deja_evento_universo(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente

    def preparar(respuesta: dict, dia: date) -> None:
        monkeypatch.setattr(universo_foto, "refrescar_si_hay_foto_nueva",
                            lambda sesion: respuesta)
        tareas.hacer_preparacion(s, _ej(s, Tarea.PREPARACION, dia), dia, _no_debe_llamarse)

    preparar({"estado": "al_dia", "fecha": D1.isoformat()}, D1)
    preparar({"estado": "sin_foto"}, D2)
    assert not [e for e in _eventos(s) if e.tipo == "universo_foto"]
    preparar({"estado": "sin_lectura"}, D2 + timedelta(days=1))
    ev = [e for e in _eventos(s) if e.tipo == "universo_foto"]
    # Sin lectura no hay refresco posible: el evento es la única señal de aviso.
    assert [(e.origen, e.datos) for e in ev] == [("sistema", {"estado": "sin_lectura"})]


def test_ejecucion_sin_apertura_de_hoy_deja_la_orden_pendiente(sesion_agente: Session) -> None:
    s = sesion_agente
    orden_id = _orden_pendiente(s)
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "101")]}
    tareas.hacer_ejecucion(s, _ej(s, Tarea.EJECUCION, D2), D2, _ahora(D2, 9, 35), _falso(barras))
    estado = s.execute(text("select estado from agente.ordenes where id = :i"),
                       {"i": orden_id}).scalar_one()
    assert estado == "pendiente"
    assert _eventos(s) == []


def test_consolidacion_borra_solo_lo_caducado(sesion_agente: Session) -> None:
    s = sesion_agente
    ahora = datetime.now(NY)
    s.add_all([
        Noticia(url="u1", titulo="t", fuente="f", resumen="r", caduca=ahora - timedelta(days=1)),
        Noticia(url="u2", titulo="t", fuente="f", resumen="r", caduca=ahora + timedelta(days=1))])
    s.flush()
    tareas.hacer_consolidacion(s, _ej(s, Tarea.CONSOLIDACION, D2), D2)
    urls = s.execute(text("select url from agente.noticias")).scalars().all()
    assert urls == ["u2"]
    assert _eventos(s)[-1].datos == {"noticias_borradas": 1}


def test_consolidacion_con_ia_juzga_las_lecciones_pendientes(sesion_agente: Session,
                                                             monkeypatch) -> None:
    s = sesion_agente
    monkeypatch.setattr(ajustes, "ia_activa", True)
    d = Decision(fecha_ny=D1, tipo="nada", propuesta={}, razonamiento="r", modelo="m")
    s.add(d)
    s.flush()
    s.add(Leccion(texto="Una lección suficientemente larga", decision_ids=[d.id]))

    class Revisor:
        usage = {"cost_usd": 0.0}

        def chat(self, system: str, user: str, **_: object) -> str:
            return '{"verdict": "approve", "reason": "ok"}'

        def chat_con_herramientas(self, mensajes: list, *_a: object, **_k: object) -> dict:
            return {"content": '{"verdict": "approve", "reason": "ok"}', "tool_calls": [],
                    "mensaje": {"role": "assistant", "content": None}}
    tareas.hacer_consolidacion(s, _ej(s, Tarea.CONSOLIDACION, D2), D2, revisor_llm=Revisor())
    datos_ev = [e.datos for e in _eventos(s) if e.tipo == "consolidacion"][0]
    assert datos_ev["lecciones_aprobadas"] == 1
    assert datos_ev["filosofias_adoptadas"] == 0 and "propuestas_en_sombra" not in datos_ev


def _extendido(ticker: str, ultimo: str, hora: int = 8, minuto: int = 44,
               volumen: int = 50_000) -> Extendido:
    return Extendido(ticker, Decimal(ultimo), volumen,
                     datetime(D2.year, D2.month, D2.day, hora, minuto, tzinfo=NY))


def _extendido_falso(por_franja: dict[Franja, dict[str, Extendido]],
                     llamadas: list | None = None):
    def pedir(tickers: list[str], franja: Franja, dia: date) -> dict[str, Extendido]:
        if llamadas is not None:
            llamadas.append((list(tickers), franja, dia))
        return por_franja.get(franja, {})
    return pedir


def _cierre_previo(s: Session, ticker: str, cierre: str) -> None:
    libro.guardar_precios(s, ticker, [(D1, None, None, None, Decimal(cierre), 1000)])


def test_vigia_previo_sin_empresas_lo_anota(sesion_agente: Session) -> None:
    s = sesion_agente
    tareas.hacer_vigia_previo(s, _ej(s, Tarea.VIGIA_PREVIO, D2), D2, _no_debe_llamarse)
    assert [(e.origen, e.tipo, e.datos) for e in _eventos(s)] == [
        ("sistema", "premarket", {"empresas": 0})]


def test_vigia_previo_registra_el_premarket_fuerte_sin_decidir(sesion_agente: Session) -> None:
    s = sesion_agente
    _con_posicion(s)
    s.add(Seguimiento(ticker="BBB", motivo="m"))
    _cierre_previo(s, "AAA", "100")
    _cierre_previo(s, "BBB", "50")
    llamadas: list = []
    pedir = _extendido_falso({Franja.PREMARKET: {
        "AAA": _extendido("AAA", "91"), "BBB": _extendido("BBB", "51")}}, llamadas)
    antes = (_cuenta(s, "ordenes"), _cuenta(s, "decisiones"))
    tareas.hacer_vigia_previo(s, _ej(s, Tarea.VIGIA_PREVIO, D2), D2, pedir)

    assert llamadas == [(["AAA", "BBB"], Franja.PREMARKET, D2)]
    ev = [e for e in _eventos(s) if e.tipo in ("movimiento_premarket", "premarket")]
    assert [(e.origen, e.tipo, e.ticker) for e in ev] == [
        ("vigia", "movimiento_premarket", "AAA"), ("sistema", "premarket", None)]
    assert ev[0].datos["valor"] == "-0.0900" and ev[0].datos["referencia"] == "100"
    assert ev[1].datos == {"empresas": 2, "con_precio": 2, "movimientos": 1}
    # Solo se registra: ni órdenes ni decisiones.
    assert (_cuenta(s, "ordenes"), _cuenta(s, "decisiones")) == antes


def test_vigia_previo_usa_el_umbral_menor_con_resultados_de_hoy(sesion_agente: Session) -> None:
    s = sesion_agente
    s.add(Seguimiento(ticker="AAA", motivo="m"))
    s.add(Fundamentales(ticker="AAA", fecha_ny=D1, datos={"next_earnings_date": "2026-11-18"}))
    _cierre_previo(s, "AAA", "100")
    pedir = _extendido_falso({Franja.PREMARKET: {"AAA": _extendido("AAA", "104")}})
    tareas.hacer_vigia_previo(s, _ej(s, Tarea.VIGIA_PREVIO, D2), D2, pedir)
    mov = next(e for e in _eventos(s) if e.tipo == "movimiento_premarket")
    assert mov.datos["resultados"] is True


def test_correr_vigia_previo_pasa_el_horario_extendido(base_real: None) -> None:
    with base.sesion() as s:
        s.add(Seguimiento(ticker="AAA", motivo="m"))
        _cierre_previo(s, "AAA", "100")
    pedir = _extendido_falso({Franja.PREMARKET: {"AAA": _extendido("AAA", "85")}})
    assert tareas.correr(Tarea.VIGIA_PREVIO, D2, _ahora(D2, 8, 45), _no_debe_llamarse,
                         pedir) is True
    with base.sesion() as s:
        tipos = s.execute(text("select tipo from agente.eventos order by id")).scalars().all()
    assert tipos == ["movimiento_premarket", "premarket"]


def test_despertar_registra_el_postmarket_y_lo_cuenta_como_alerta(
        sesion_agente: Session) -> None:
    s = sesion_agente
    _con_posicion(s)
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "100")]}
    pedir = _extendido_falso({Franja.POSTMARKET: {"AAA": _extendido("AAA", "90", 17, 29)}})
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras), pedir)

    ev = _eventos(s)
    post = next(e for e in ev if e.tipo == "movimiento_postmarket")
    assert (post.origen, post.ticker, post.datos["valor"]) == ("vigia", "AAA", "-0.1000")
    pendiente = next(e for e in ev if e.tipo == "ciclo_pendiente")
    assert pendiente.datos["alerts"] is True


def test_despertar_sin_movimiento_fuera_de_sesion_no_marca_alertas(
        sesion_agente: Session) -> None:
    s = sesion_agente
    _con_posicion(s)
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "100")]}
    pedir = _extendido_falso({Franja.POSTMARKET: {"AAA": _extendido("AAA", "101", 17, 29)}})
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras), pedir)
    ev = _eventos(s)
    assert not [e for e in ev if e.tipo == "movimiento_postmarket"]
    assert next(e for e in ev if e.tipo == "postmarket").datos == {
        "empresas": 1, "con_precio": 1, "movimientos": 0}
    assert next(e for e in ev if e.tipo == "ciclo_pendiente").datos["alerts"] is False


def test_despertar_sigue_aunque_falle_el_postmarket(sesion_agente: Session) -> None:
    s = sesion_agente
    _con_posicion(s)
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "100")]}

    def roto(tickers: list[str], franja: Franja, dia: date) -> dict[str, Extendido]:
        raise RuntimeError("yahoo raro")

    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras), roto)
    ev = _eventos(s)
    assert "yahoo raro" in next(e for e in ev if e.tipo == "sin_postmarket").datos["error"]
    assert any(e.tipo == "ciclo_pendiente" for e in ev)
    assert _cuenta(s, "valor_diario") == 1


def test_despertar_alerta_de_resultados_con_la_fecha_del_calendario(
        sesion_agente: Session) -> None:
    s = sesion_agente
    _con_posicion(s)
    s.add(Fundamentales(ticker="AAA", fecha_ny=D1, datos={"next_earnings_date": "2026-11-21"}))
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "100")]}
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras))
    proximo = next(e for e in _eventos(s) if e.tipo == "evento_proximo")
    assert (proximo.origen, proximo.ticker, proximo.datos) == ("vigia", "AAA", {"valor": "3"})


def test_fechas_de_resultados_ignora_lo_que_no_es_fecha(sesion_agente: Session) -> None:
    s = sesion_agente
    s.add_all([
        Fundamentales(ticker="AAA", fecha_ny=D1, datos={"next_earnings_date": "2026-11-21"}),
        Fundamentales(ticker="BBB", fecha_ny=D1, datos={"next_earnings_date": None}),
        Fundamentales(ticker="CCC", fecha_ny=D1, datos={"next_earnings_date": "n/a"}),
        Fundamentales(ticker="DDD", fecha_ny=D1, datos={}),
        Fundamentales(ticker="EEE", fecha_ny=D1,
                      datos={"next_earnings_date": "2026-12-01 00:00:00"}),
    ])
    s.flush()
    assert tareas._fechas_de_resultados(s, ["AAA", "BBB", "CCC", "DDD", "EEE", "FFF"]) == {
        "AAA": date(2026, 11, 21), "EEE": date(2026, 12, 1)}


def test_correr_fallida_no_deja_nada_a_medias(base_real: None) -> None:
    with base.sesion() as s:
        s.add(Seguimiento(ticker="AAA", motivo="m"))
    assert tareas.correr(Tarea.DESPERTAR, D2, _ahora(D2), _caida) is False
    with base.sesion() as s:
        fila = s.execute(text("select estado, error, terminada from agente.ejecuciones")).one()
        assert fila.estado == "fallida"
        assert "sin red" in fila.error
        assert fila.terminada is not None
        assert _cuenta(s, "precios") == 0
        assert _cuenta(s, "movimientos_caja") == 0
        assert _cuenta(s, "ejecuciones") == 1
    # Un único reintento: el segundo fallo se queda marcado y no se reclama más.
    assert tareas.correr(Tarea.DESPERTAR, D2, _ahora(D2), _caida) is False
    assert tareas.correr(Tarea.DESPERTAR, D2, _ahora(D2), _no_debe_llamarse) is False
    with base.sesion() as s:
        assert s.execute(text("select estado from agente.ejecuciones")).scalar_one() == "fallida"


def _con_nivel_y_posicion(s: Session) -> None:
    _con_posicion(s)
    s.add(Seguimiento(ticker="AAA", motivo="m", niveles=[
        {"precio": "105", "direccion": "arriba", "motivo": "ruptura"}]))
    s.flush()


def test_ciclo_pendiente_sobrevive_al_rollback_tras_dos_fallos_tecnicos(
        base_real: None, monkeypatch: pytest.MonkeyPatch) -> None:
    with base.sesion() as s:
        _con_nivel_y_posicion(s)

    def modelos_rotos():  # noqa: ANN202 - fallo tecnico tras guardar el ciclo pendiente
        raise RuntimeError("modelo roto")

    monkeypatch.setattr(ajustes, "ia_activa", True)
    monkeypatch.setattr(tareas, "_modelos", modelos_rotos)
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "106")]}
    assert tareas.correr(Tarea.DESPERTAR, D2, _ahora(D2), _falso(barras)) is False
    assert tareas.correr(Tarea.DESPERTAR, D2, _ahora(D2), _falso(barras)) is False
    assert tareas.correr(Tarea.DESPERTAR, D2, _ahora(D2), _no_debe_llamarse) is False
    with base.sesion() as s:
        assert _cuenta(s, "ejecuciones") == 1
        fila = s.execute(text(
            "select estado, error from agente.ejecuciones")).one()
        assert fila.estado == "fallida" and fila.error.startswith("reintento: ")
        pendientes = s.execute(text(
            "select datos from agente.eventos where tipo = 'ciclo_pendiente' "
            "order by id desc")).all()
        # Un rescate por intento tecnico; la lectura toma el ultimo.
        assert len(pendientes) == 2
        assert pendientes[0].datos["despertar"] is True
        assert pendientes[0].datos["motivos"] == ["nivel_cruzado"]
        # El resto de la tarea si se deshizo: ni precios, ni sesiones ni ordenes nuevas.
        assert _cuenta(s, "precios") == 0 and _cuenta(s, "movimientos_caja") == 1
        assert _cuenta(s, "decisiones") == 1 and _cuenta(s, "ordenes") == 1
        dia3 = D2 + timedelta(days=1)
        ej3 = Ejecucion(tarea=Tarea.DESPERTAR.value, fecha_ny=dia3)
        s.add(ej3)
        s.flush()
        r = despertares.razones(s, dia3, ej3.id, False)
        assert r["reintento_de"] == D2.isoformat()
        assert "nivel_cruzado" in r["motivos"]


def test_el_reintento_del_mismo_dia_no_duplica_la_sesion(
        base_real: None, monkeypatch: pytest.MonkeyPatch) -> None:
    with base.sesion() as s:
        _con_nivel_y_posicion(s)
        _filosofia_vigente(s)
    agente = _ModeloFalso([_NADA_JSON])
    revisiones = _ModeloFalso([])
    intentos = {"n": 0}

    def modelos_con_un_fallo():  # noqa: ANN202 - el primer intento muere antes de decidir
        intentos["n"] += 1
        if intentos["n"] == 1:
            raise RuntimeError("modelo roto")
        return agente, revisiones

    monkeypatch.setattr(ajustes, "ia_activa", True)
    monkeypatch.setattr(tareas, "_modelos", modelos_con_un_fallo)
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "106")]}
    assert tareas.correr(Tarea.DESPERTAR, D2, _ahora(D2), _falso(barras)) is False
    assert tareas.correr(Tarea.DESPERTAR, D2, _ahora(D2), _falso(barras)) is True
    assert intentos["n"] == 2 and len(agente.llamadas) == 1
    with base.sesion() as s:
        assert _cuenta(s, "decisiones") == 2 and _cuenta(s, "ordenes") == 1
        assert s.execute(text(
            "select count(*) from agente.eventos where tipo = 'ciclo_pendiente'"
        )).scalar_one() == 2
        dia3 = D2 + timedelta(days=1)
        ej3 = Ejecucion(tarea=Tarea.DESPERTAR.value, fecha_ny=dia3)
        s.add(ej3)
        s.flush()
        r = despertares.razones(s, dia3, ej3.id, False)
        assert r["reintento_de"] is None and r["despertar"] is False


def test_el_ciclo_pendiente_sobrevive_a_una_transaccion_abortada(
        base_real: None, monkeypatch: pytest.MonkeyPatch) -> None:
    with base.sesion() as s:
        _con_nivel_y_posicion(s)
        _filosofia_vigente(s)
    agente = _ModeloFalso([])
    revisor = _ModeloFalso([])
    monkeypatch.setattr(ajustes, "ia_activa", True)
    monkeypatch.setattr(tareas, "_modelos", lambda: (agente, revisor))

    def ciclo_con_error_de_base(s: Session, hoy: date, **_kw: object) -> None:
        s.execute(text("select * from agente.tabla_que_no_existe"))

    monkeypatch.setattr(ciclo, "despertar", ciclo_con_error_de_base)
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "106")]}
    assert tareas.correr(Tarea.DESPERTAR, D2, _ahora(D2), _falso(barras)) is False
    with base.sesion() as s:
        fila = s.execute(text(
            "select estado, error from agente.ejecuciones")).one()
        assert fila.estado == "fallida" and "ProgrammingError" in fila.error
        pendientes = s.execute(text(
            "select datos from agente.eventos where tipo = 'ciclo_pendiente'")).all()
        assert len(pendientes) == 1
        assert pendientes[0].datos["despertar"] is True
        assert pendientes[0].datos["motivos"] == ["nivel_cruzado"]
        assert _cuenta(s, "precios") == 0
        dia3 = D2 + timedelta(days=1)
        ej3 = Ejecucion(tarea=Tarea.DESPERTAR.value, fecha_ny=dia3)
        s.add(ej3)
        s.flush()
        r = despertares.razones(s, dia3, ej3.id, False)
        assert r["reintento_de"] == D2.isoformat()
        assert "nivel_cruzado" in r["motivos"]


def test_la_presentacion_sec_gastada_tras_dos_rollbacks_no_revive(
        base_real: None, monkeypatch: pytest.MonkeyPatch) -> None:
    f1, f2 = date(2026, 11, 18), date(2026, 11, 19)
    f4, f5 = date(2026, 11, 24), date(2026, 11, 25)
    with base.sesion() as s:
        _con_posicion(s)
        _filosofia_vigente(s)
    monkeypatch.setattr(sec, "configurada", lambda: True)
    filing = {"ticker": "AAA", "formulario": "8-K", "fecha": f1.isoformat(),
              "accesion": "SEC-ROLL", "url": "https://www.sec.gov/x.htm"}

    def recientes(_ticker: str) -> list[dict]:
        return [filing]

    def barras(dia: date):
        return _falso({"AAA": [_barra(D1, "100"), _barra(dia, "100")]})

    def modelos_rotos():  # noqa: ANN202 - cada intento muere tras guardar el ciclo
        raise RuntimeError("modelo roto")

    monkeypatch.setattr(ajustes, "ia_activa", True)
    monkeypatch.setattr(tareas, "_modelos", modelos_rotos)
    assert tareas.correr(Tarea.DESPERTAR, f1, _ahora(f1), barras(f1),
                         sec_recientes=recientes) is False
    assert tareas.correr(Tarea.DESPERTAR, f2, _ahora(f2), barras(f2),
                         sec_recientes=recientes) is False
    _modelo_en_tareas(monkeypatch, [_NADA_JSON])
    assert tareas.correr(Tarea.DESPERTAR, f4, _ahora(f4), barras(f4),
                         sec_recientes=recientes) is True
    with base.sesion() as s:
        assert _cuenta(s, "decisiones") == 2
        assert s.execute(text(
            "select manejada from agente.presentaciones_sec where accesion = 'SEC-ROLL'"
        )).scalar_one() is True
    monkeypatch.setattr(ajustes, "ia_activa", False)
    assert tareas.correr(Tarea.DESPERTAR, f5, _ahora(f5), barras(f5),
                         sec_recientes=recientes) is True
    with base.sesion() as s:
        ultimo = s.execute(text(
            "select datos from agente.eventos where tipo = 'ciclo_pendiente' "
            "order by id desc limit 1")).scalar_one()
        assert ultimo["despertar"] is False and ultimo["motivos"] == []


def test_la_decision_cierra_todos_los_vencidos_aunque_esten_gastados(
        base_real: None, monkeypatch: pytest.MonkeyPatch) -> None:
    f1, f2 = date(2026, 11, 18), date(2026, 11, 19)
    f4, f5 = date(2026, 11, 24), date(2026, 11, 25)
    with base.sesion() as s:
        _con_posicion(s)
        _filosofia_vigente(s)
        d_id = despertares.programar(s, D1, f1, "mirar", None).id

    def barras(dia: date):
        return _falso({"AAA": [_barra(D1, "100"), _barra(dia, "100")]})

    def modelos_rotos():  # noqa: ANN202 - cada intento muere tras guardar el ciclo
        raise RuntimeError("modelo roto")

    monkeypatch.setattr(ajustes, "ia_activa", True)
    monkeypatch.setattr(tareas, "_modelos", modelos_rotos)
    assert tareas.correr(Tarea.DESPERTAR, f1, _ahora(f1), barras(f1)) is False
    assert tareas.correr(Tarea.DESPERTAR, f2, _ahora(f2), barras(f2)) is False
    _modelo_en_tareas(monkeypatch, [_NADA_JSON])
    assert tareas.correr(Tarea.DESPERTAR, f4, _ahora(f4), barras(f4)) is True
    with base.sesion() as s:
        assert s.execute(text(
            "select estado from agente.despertares where id = :i"), {"i": d_id}
        ).scalar_one() == "hecho"
    monkeypatch.setattr(ajustes, "ia_activa", False)
    assert tareas.correr(Tarea.DESPERTAR, f5, _ahora(f5), barras(f5)) is True
    with base.sesion() as s:
        ultimo = s.execute(text(
            "select datos from agente.eventos where tipo = 'ciclo_pendiente' "
            "order by id desc limit 1")).scalar_one()
        assert ultimo["despertar"] is False and ultimo["motivos"] == []


def test_tarea_fallida_avisa_y_el_aviso_espera_a_que_vennett_responda(
        base_real: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(ajustes, "vennett_url", "http://vennett.test")
    monkeypatch.setattr(ajustes, "vennett_clave_servicio", "clave")
    enviados: list[tuple[str, dict]] = []
    caido = {"si": True}

    def enviar(tipo: str, datos: dict) -> None:
        if caido["si"]:
            raise ConnectionError("vennett caído")
        enviados.append((tipo, datos))
    monkeypatch.setattr(avisos, "enviar_http", enviar)

    with base.sesion() as s:
        s.add(Seguimiento(ticker="AAA", motivo="m"))
    assert tareas.correr(Tarea.DESPERTAR, D2, _ahora(D2), _caida) is False
    with base.sesion() as s:
        assert len(avisos.pendientes(s)) == 1
    # Vennett vuelve: la siguiente tarea entrega lo pendiente, aunque no tenga nada que ver.
    caido["si"] = False
    assert tareas.correr(Tarea.VIGIA_PREVIO, D2, _ahora(D2, 8, 45), _no_debe_llamarse) is True
    assert [t for t, _ in enviados] == ["agente_tarea_fallida"]
    assert enviados[0][1]["tarea"] == "despertar"
    with base.sesion() as s:
        assert avisos.pendientes(s) == []


def test_correr_hecha_y_no_se_repite(base_real: None) -> None:
    assert tareas.correr(Tarea.DESPERTAR, D2, _ahora(D2), _no_debe_llamarse) is True
    assert tareas.correr(Tarea.DESPERTAR, D2, _ahora(D2), _no_debe_llamarse) is False
    with base.sesion() as s:
        assert s.execute(text("select estado from agente.ejecuciones")).scalar_one() == "hecha"
        assert _cuenta(s, "valor_diario") == 1


def test_debe_reintentar_solo_tareas_ia_en_hora_punta() -> None:
    madrugada = datetime(D2.year, D2.month, D2.day, 2, 30, tzinfo=UTC)
    assert servicio.debe_reintentar(Tarea.DESPERTAR, madrugada) is True
    assert servicio.debe_reintentar(Tarea.EJECUCION, madrugada) is False
    assert servicio.debe_reintentar(Tarea.DESPERTAR, _ahora(D2, 17, 30)) is False


def test_correr_en_hora_punta_deepseek_no_reclama_ni_llama(base_real: None) -> None:
    # 03:00 en Nueva York de un miércoles es 08:00 UTC, hora punta de DeepSeek.
    assert tareas.correr(Tarea.DESPERTAR, D2, _ahora(D2, 3, 0), _no_debe_llamarse) is False
    with base.sesion() as s:
        assert _cuenta(s, "ejecuciones") == 0
    assert tareas.correr(Tarea.DESPERTAR, D2, _ahora(D2, 17, 30), _no_debe_llamarse) is True
    with base.sesion() as s:
        fila = s.execute(text("select tarea, estado from agente.ejecuciones")).one()
        assert (fila.tarea, fila.estado) == ("despertar", "hecha")


def test_recuperar_perdidas_llama_solo_lo_que_falta(
        base_real: None, monkeypatch: pytest.MonkeyPatch) -> None:
    llamadas: list = []
    monkeypatch.setattr(servicio, "correr", lambda t, f, a: llamadas.append((t, f)) or True)
    with base.sesion() as s:
        s.add_all([Ejecucion(tarea=t.value, fecha_ny=D1, estado="hecha")
                   for t in (Tarea.VIGIA_PREVIO, Tarea.EJECUCION, Tarea.PREPARACION,
                             Tarea.DESPERTAR)])
    ahora = _ahora(D1, 18, 0)
    servicio.recuperar_perdidas(ahora)
    assert llamadas == [(Tarea.EXPLORACION, date(2026, 11, 13)),
                        (Tarea.CONSOLIDACION, date(2026, 11, 16))]

    llamadas.clear()
    with base.sesion() as s:
        s.add_all([
            Ejecucion(tarea=Tarea.CONSOLIDACION.value, fecha_ny=date(2026, 11, 16),
                      estado="hecha"),
            Ejecucion(tarea=Tarea.EXPLORACION.value, fecha_ny=date(2026, 11, 13),
                      estado="hecha"),
        ])
    servicio.recuperar_perdidas(ahora)
    assert llamadas == []


def test_recuperar_perdidas_reclama_la_tarea_que_murio_en_curso(
        base_real: None, monkeypatch: pytest.MonkeyPatch) -> None:
    llamadas: list = []
    monkeypatch.setattr(servicio, "correr", lambda t, f, a: llamadas.append((t, f)) or True)
    with base.sesion() as s:
        s.add_all([Ejecucion(tarea=t.value, fecha_ny=D1, estado="hecha")
                   for t in (Tarea.VIGIA_PREVIO, Tarea.EJECUCION, Tarea.PREPARACION)])
        s.add(Ejecucion(tarea=Tarea.DESPERTAR.value, fecha_ny=D1, estado="en_curso",
                        empezada=_ahora(D1, 9, 0) - timedelta(hours=3)))
    servicio.recuperar_perdidas(_ahora(D1, 18, 0))
    assert (Tarea.DESPERTAR, D1) in llamadas
    with base.sesion() as s:
        fila = s.execute(text(
            "select estado, error from agente.ejecuciones where tarea = 'despertar'")).one()
    assert fila.estado == "fallida" and fila.error.startswith("interrumpida")
    # Marcada así, el reintento único la admite.
    with base.sesion() as s:
        assert tareas.reclamar(s, Tarea.DESPERTAR, D1) is not None


def test_liberar_huerfanas_respeta_las_recientes(base_real: None) -> None:
    with base.sesion() as s:
        s.add(Ejecucion(tarea=Tarea.DESPERTAR.value, fecha_ny=D1, estado="en_curso"))
    with base.sesion() as s:
        assert tareas.liberar_huerfanas(s) == 0
    with base.sesion() as s:
        assert s.execute(text("select estado from agente.ejecuciones")).scalar_one() == "en_curso"


def test_planificador_un_trabajo_por_tarea() -> None:
    planificador = servicio.crear_planificador()
    ids = sorted(j.id for j in planificador.get_jobs())
    assert ids == sorted(f"agente_{t.value}" for t in Tarea)


def test_salud_forma_correcta(base_real: None, monkeypatch: pytest.MonkeyPatch) -> None:
    class _Falso:
        def start(self) -> None: ...
        def shutdown(self, wait: bool = True) -> None: ...

    monkeypatch.setattr(servicio, "crear_planificador", lambda: _Falso())
    monkeypatch.setattr(servicio, "recuperar_perdidas", lambda ahora: None)
    with base.sesion() as s:
        s.add_all([Ejecucion(tarea="despertar", fecha_ny=D1, estado="hecha"),
                   Ejecucion(tarea="ejecucion", fecha_ny=D2, estado="fallida")])
    r = TestClient(servicio.app).get("/salud")
    assert r.status_code == 200
    cuerpo = r.json()
    assert cuerpo["ok"] is True
    assert cuerpo["parada"] is False
    assert cuerpo["ia"] == "cerrado"
    assert cuerpo["ultimas"] == [
        {"tarea": "ejecucion", "fecha_ny": "2026-11-18", "estado": "fallida"},
        {"tarea": "despertar", "fecha_ny": "2026-11-17", "estado": "hecha"}]


def test_salud_sin_base_da_503(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(ajustes, "database_url", "")
    base.motor.cache_clear()
    try:
        r = TestClient(servicio.app).get("/salud")
    finally:
        base.motor.cache_clear()
    assert r.status_code == 503
    assert r.json() == {"ok": False}


# Sesión diaria del modelo solo con novedad

_NADA_JSON = '{"decision": {"tipo": "nada", "razonamiento": "sin novedades"}}'


class _ModeloFalso:
    def __init__(self, respuestas: list[str]) -> None:
        self.respuestas = list(respuestas)
        self.llamadas: list = []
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


def _filosofia_vigente(s: Session) -> None:
    s.add(PlaybookVersion(version=1, contenido="Filosofia de prueba", motivo="prueba",
                          estado="vigente"))
    s.flush()


def _con_posicion_y_ultima(s: Session, hace_dias: int) -> None:
    libro.abrir_libro(s, D1)
    d = Decision(fecha_ny=D2 - timedelta(days=hace_dias), tipo="operar", propuesta={},
                 razonamiento="r", modelo="m")
    s.add(d)
    s.flush()
    o = libro.crear_orden(s, d.id, "AAA", "compra", D1, acciones=Decimal("10"))
    s.add(Ejecutada(orden_id=o.id, ejecutada_en=_ahora(D1, 9, 35), acciones=Decimal("10"),
                    precio=Decimal("100"), comision=Decimal("1")))
    o.estado = "ejecutada"
    s.flush()


def _modelo_en_tareas(monkeypatch: pytest.MonkeyPatch, respuestas: list[str]):
    agente = _ModeloFalso(respuestas)
    revisor = _ModeloFalso([])
    monkeypatch.setattr(ajustes, "ia_activa", True)
    monkeypatch.setattr(tareas, "_modelos", lambda: (agente, revisor))
    return agente, revisor


def _pendiente(s: Session):
    return next(e for e in _eventos(s) if e.tipo == "ciclo_pendiente")


def test_sin_novedad_no_llama_al_modelo_y_deja_constancia(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    _filosofia_vigente(s)
    _con_posicion_y_ultima(s, 3)
    agente, revisor = _modelo_en_tareas(monkeypatch, [_NADA_JSON])
    llamadas_sec: list[str] = []

    def sec_recientes(ticker: str) -> list[dict]:
        llamadas_sec.append(ticker)
        return []

    monkeypatch.setattr(sec, "configurada", lambda: False)
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "100")]}
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras),
                           sec_recientes=sec_recientes)
    assert agente.llamadas == [] and revisor.llamadas == []
    assert llamadas_sec == []
    assert _cuenta(s, "decisiones") == 1 and _cuenta(s, "precios") == 2
    assert _cuenta(s, "valor_diario") == 1
    sin = next(e for e in _eventos(s) if e.tipo == "sin_novedad")
    assert sin.origen == "vigia"
    pend = _pendiente(s)
    assert pend.datos["despertar"] is False and pend.datos["sin_novedad"] is True
    assert pend.datos["motivos"] == [] and pend.datos["dias_desde_ultima_sesion"] == 3
    assert pend.datos["ultima_sesion"] == (D2 - timedelta(days=3)).isoformat()
    assert not [e for e in _eventos(s) if e.tipo == "ia_apagada"]


def test_nivel_cruzado_abre_una_sesion_con_ese_motivo(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    _filosofia_vigente(s)
    _con_posicion_y_ultima(s, 3)
    s.add(Seguimiento(ticker="AAA", motivo="m", niveles=[
        {"precio": "105", "direccion": "arriba", "motivo": "ruptura"}]))
    s.flush()
    agente, _ = _modelo_en_tareas(monkeypatch, [_NADA_JSON])
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "106")]}
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras))
    assert len(agente.llamadas) == 1 and _cuenta(s, "decisiones") == 2
    pend = _pendiente(s)
    assert pend.datos["despertar"] is True
    assert pend.datos["motivos"] == ["nivel_cruzado"]
    assert pend.datos["nivel_cruzado"] == [{"ticker": "AAA", "valor": "105"}]
    assert "nivel_cruzado" in agente.llamadas[0][1]
    assert not [e for e in _eventos(s) if e.tipo == "sin_novedad"]


def test_siete_dias_sin_sesion_abre_sesion_aunque_no_haya_novedad(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    _filosofia_vigente(s)
    _con_posicion_y_ultima(s, 7)
    agente, _ = _modelo_en_tareas(monkeypatch, [_NADA_JSON])
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "100")]}
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras))
    assert len(agente.llamadas) == 1 and _cuenta(s, "decisiones") == 2
    pend = _pendiente(s)
    assert pend.datos["motivos"] == ["periodo"]
    assert pend.datos["dias_desde_ultima_sesion"] == 7


def test_movimiento_fuerte_abre_sesion(sesion_agente: Session,
                                       monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    _filosofia_vigente(s)
    _con_posicion_y_ultima(s, 3)
    agente, _ = _modelo_en_tareas(monkeypatch, [_NADA_JSON])
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "108")]}
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras))
    assert len(agente.llamadas) == 1
    pend = _pendiente(s)
    assert pend.datos["motivos"] == ["movimiento_fuerte"]
    assert pend.datos["movimiento_fuerte"] == [{"ticker": "AAA", "valor": "0.08"}]


def test_resultados_de_hoy_en_cartera_abren_sesion(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    _filosofia_vigente(s)
    _con_posicion_y_ultima(s, 3)
    s.add(Fundamentales(ticker="AAA", fecha_ny=D1,
                        datos={"next_earnings_date": D2.isoformat()}))
    s.flush()
    agente, _ = _modelo_en_tareas(monkeypatch, [_NADA_JSON])
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "100")]}
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras))
    assert len(agente.llamadas) == 1
    pend = _pendiente(s)
    assert pend.datos["motivos"] == ["resultados"]
    assert pend.datos["resultados"] == [{"ticker": "AAA", "valor": "0"}]


def test_presentacion_sec_nueva_abre_sesion(sesion_agente: Session,
                                            monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    _filosofia_vigente(s)
    _con_posicion_y_ultima(s, 3)
    agente, _ = _modelo_en_tareas(monkeypatch, [_NADA_JSON])
    monkeypatch.setattr(sec, "configurada", lambda: True)

    def sec_recientes(ticker: str) -> list[dict]:
        return [{"ticker": ticker, "formulario": "10-K", "fecha": D2.isoformat(),
                 "accesion": "0001", "documento": "a.htm",
                 "url": "https://www.sec.gov/Archives/edgar/data/1/0001/a.htm"}]

    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "100")]}
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras),
                           sec_recientes=sec_recientes)
    assert len(agente.llamadas) == 1
    pend = _pendiente(s)
    assert pend.datos["motivos"] == ["presentacion_sec"]
    assert pend.datos["presentaciones_sec"][0]["ticker"] == "AAA"
    assert pend.datos["presentaciones_sec"][0]["formulario"] == "10-K"


def test_despertar_programado_abre_sesion(sesion_agente: Session,
                                          monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    _filosofia_vigente(s)
    _con_posicion_y_ultima(s, 3)
    d = despertares.programar(s, D1, D2, "mirar resultados", None)
    agente, _ = _modelo_en_tareas(monkeypatch, [_NADA_JSON])
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "100")]}
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras))
    assert len(agente.llamadas) == 1
    pend = _pendiente(s)
    assert pend.datos["motivos"] == ["despertar_programado"]
    assert pend.datos["scheduled"][0]["reason"] == "mirar resultados"
    assert d.estado == "hecho" and d.cerrado_en_ejecucion is not None


def test_despertar_programado_no_se_cierra_si_la_sesion_falla(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    _filosofia_vigente(s)
    _con_posicion_y_ultima(s, 3)
    d = despertares.programar(s, D1, D2, "mirar resultados", None)
    _modelo_en_tareas(monkeypatch, ["no json", "no json"])
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "100")]}
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras))
    assert _cuenta(s, "decisiones") == 1
    assert d.estado == "pendiente" and d.cerrado_en_ejecucion is None


def test_tope_diario_bloquea_la_sesion_aunque_haya_nivel(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    _filosofia_vigente(s)
    _con_posicion_y_ultima(s, 3)
    s.add(Seguimiento(ticker="AAA", motivo="m", niveles=[
        {"precio": "105", "direccion": "arriba", "motivo": "ruptura"}]))
    s.add(Gasto(fecha_ny=D2, tipo="ia", proveedor="deepseek", modelo="m",
                coste_usd=Decimal("0.49")))
    s.flush()
    monkeypatch.setattr(ajustes, "coste_estimado_llamada_usd", Decimal("0.02"))
    agente, _ = _modelo_en_tareas(monkeypatch, [_NADA_JSON])
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "106")]}
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras))
    assert agente.llamadas == []
    assert _cuenta(s, "decisiones") == 1 and _cuenta(s, "precios") == 2
    assert "presupuesto_agotado" in [e.tipo for e in _eventos(s)]


def test_ejecucion_no_se_bloquea_con_el_tope_diario_agotado(
        sesion_agente: Session) -> None:
    s = sesion_agente
    orden_id = _orden_pendiente(s)
    s.add(Gasto(fecha_ny=D2, tipo="ia", proveedor="deepseek", modelo="m",
                coste_usd=Decimal("0.49")))
    s.flush()
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "101", apertura="100")]}
    tareas.hacer_ejecucion(s, _ej(s, Tarea.EJECUCION, D2), D2, _ahora(D2, 9, 35),
                           _falso(barras))
    estado = s.execute(text("select estado from agente.ordenes where id = :i"),
                       {"i": orden_id}).scalar_one()
    assert estado == "ejecutada"


class _ModeloInforme:
    """Modelo falso del informe: anota la llamada y suma un coste fijo o falla."""

    def __init__(self, texto: str = "", *, falla: bool = False) -> None:
        self.texto = texto
        self.falla = falla
        self.llamadas: list[tuple[str, str]] = []
        self._acumulado = 0.0

    @property
    def usage(self) -> dict:
        return {"cost_usd": self._acumulado}

    def chat(self, system: str, user: str, **_: object) -> str:
        self.llamadas.append((system, user))
        if self.falla:
            raise RuntimeError("proveedor caído")
        self._acumulado += 0.02
        return self.texto

    def chat_con_herramientas(self, mensajes: list, *_a: object, **_k: object) -> dict:
        self.llamadas.append((mensajes[0]["content"], mensajes[1]["content"]))
        if self.falla:
            raise RuntimeError("proveedor caído")
        self._acumulado += 0.02
        return {"content": self.texto, "tool_calls": [], "mensaje": {}}


def _modelo_informe(monkeypatch: pytest.MonkeyPatch, modelo: _ModeloInforme) -> _ModeloInforme:
    monkeypatch.setattr(ajustes, "ia_activa", True)
    monkeypatch.setattr(tareas, "_modelos", lambda: (modelo, modelo))
    return modelo


def _precios_aaa(s: Session) -> None:
    libro.guardar_precios(s, "AAA", [(D1, None, None, None, Decimal("100"), 1000),
                                     (D2, None, None, None, Decimal("101"), 1000)])
    libro.guardar_precios(s, "SPY", [(D1, None, None, None, Decimal("500"), 1000),
                                     (D2, None, None, None, Decimal("500"), 1000)])


def test_sesion_sin_ordenes_genera_el_informe_sin_llamar_al_modelo(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    _filosofia_vigente(s)
    _con_posicion_y_ultima(s, 3)
    agente, _ = _modelo_en_tareas(monkeypatch, [_NADA_JSON])
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "108")]}
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras))
    assert _cuenta(s, "decisiones") == 2
    inf = s.execute(text("select estado, modelo, cuerpo from agente.informes")).one()
    assert (inf.estado, inf.modelo) == ("publicado", None)
    assert "no ejecuté ninguna operación" in inf.cuerpo
    # Una sola llamada: la del ciclo. La nota sin operaciones no llama al modelo.
    assert len(agente.llamadas) == 1
    assert s.execute(text("select count(*) from agente.llamadas_modelo "
                          "where etapa = 'informe'")).scalar_one() == 0


def test_sin_sesion_de_modelo_deja_informe_de_codigo(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    _filosofia_vigente(s)
    _con_posicion_y_ultima(s, 3)
    agente, _ = _modelo_en_tareas(monkeypatch, [_NADA_JSON])
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "100")]}
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras))
    assert agente.llamadas == []
    inf = s.execute(text(
        "select tipo, fecha_ny, decision_id, estado, modelo, cuerpo from agente.informes")).one()
    assert (inf.tipo, inf.fecha_ny, inf.decision_id, inf.estado, inf.modelo) == (
        "parte_diario", D2, None, "publicado", None)
    assert "No hubo motivo para actuar" in inf.cuerpo


def test_ejecucion_genera_el_informe_tras_ejecutar_la_orden(
        base_real: None, monkeypatch: pytest.MonkeyPatch) -> None:
    with base.sesion() as s:
        _orden_pendiente(s)
        _precios_aaa(s)
    modelo = _modelo_informe(monkeypatch, _ModeloInforme(
        "Compré 10 acciones de AAA a 100,00 $ por un importe de 1.000,00 $."))
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "101", apertura="100")]}
    assert tareas.correr(Tarea.EJECUCION, D2, _ahora(D2, 9, 35), _falso(barras)) is True
    with base.sesion() as s:
        assert s.execute(text("select estado from agente.ordenes")).scalar_one() == "ejecutada"
        inf = s.execute(text("select estado, cuerpo, modelo from agente.informes")).one()
        assert (inf.estado, inf.modelo) == ("publicado", ajustes.modelo)
        assert "Compré 10 acciones de AAA" in inf.cuerpo
        llamada = s.execute(text("select etapa, coste_usd from agente.llamadas_modelo "
                                 "where etapa = 'informe'")).one()
        gasto = s.execute(text("select coste_usd from agente.gasto where tipo = 'ia'")).one()
    assert len(modelo.llamadas) == 1 and modelo.llamadas[0][0] == informes.SYSTEM_INFORME
    assert (llamada.etapa, llamada.coste_usd) == ("informe", Decimal("0.02"))
    assert gasto.coste_usd == Decimal("0.02")


def test_ejecucion_con_el_tope_agotado_ejecuta_sin_llamar_al_modelo(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    _orden_pendiente(s)
    _precios_aaa(s)
    modelo = _modelo_informe(monkeypatch, _ModeloInforme("no se debe llamar"))
    s.add(Gasto(fecha_ny=D2, tipo="ia", proveedor="deepseek", modelo="m",
                coste_usd=Decimal("0.49")))
    s.flush()
    monkeypatch.setattr(ajustes, "coste_estimado_llamada_usd", Decimal("0.02"))
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "101", apertura="100")]}
    tareas.hacer_ejecucion(s, _ej(s, Tarea.EJECUCION, D2), D2, _ahora(D2, 9, 35),
                           _falso(barras))
    assert s.execute(text("select estado from agente.ordenes")).scalar_one() == "ejecutada"
    assert modelo.llamadas == [] and _cuenta(s, "informes") == 0


def test_si_el_modelo_del_informe_falla_la_orden_queda_ejecutada(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    _orden_pendiente(s)
    _precios_aaa(s)
    modelo = _modelo_informe(monkeypatch, _ModeloInforme(falla=True))
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "101", apertura="100")]}
    tareas.hacer_ejecucion(s, _ej(s, Tarea.EJECUCION, D2), D2, _ahora(D2, 9, 35),
                           _falso(barras))
    assert s.execute(text("select estado from agente.ordenes")).scalar_one() == "ejecutada"
    assert len(modelo.llamadas) == 1
    # Sin redacción del modelo queda la nota de código en borrador, nunca sin informe.
    inf = s.execute(text("select estado, cuerpo from agente.informes")).one()
    assert inf.estado == "borrador" and "acciones de AAA" in inf.cuerpo


def test_una_ficha_sin_posicion_ni_seguimiento_se_consulta_en_sec_y_despierta(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    """Con la cartera vacía y sin vigilados, una empresa con ficha se pregunta en EDGAR en
    el cierre y su presentación nueva entra en las razones del ciclo."""
    s = sesion_agente
    _filosofia_vigente(s)
    ej = _ej(s, Tarea.DESPERTAR, D1)
    s.add(Decision(fecha_ny=D1, tipo="nada", propuesta={}, razonamiento="r", modelo="m",
                   ejecucion_id=ej.id))
    s.add(Ficha(ticker="DDD", contenido={"tesis": "t"}))
    s.flush()
    monkeypatch.setattr(sec, "configurada", lambda: True)
    _modelo_en_tareas(monkeypatch, [_NADA_JSON])
    llamadas: list[str] = []

    def sec_recientes(ticker: str) -> list[dict]:
        llamadas.append(ticker)
        if ticker != "DDD":
            return []
        return [{"ticker": "DDD", "formulario": "8-K", "fecha": D2.isoformat(),
                 "accesion": "DDD-8K", "url": "https://www.sec.gov/x.htm"}]

    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso({}),
                           sec_recientes=sec_recientes)
    assert llamadas == ["DDD"]
    pend = _pendiente(s)
    assert [f["accesion"] for f in pend.datos["presentaciones_sec"]] == ["DDD-8K"]


def test_preparacion_con_divisas_distintas_no_toca_la_bd_de_divisas(
        sesion_agente: Session) -> None:
    """Esta base no tiene tabla de tipos de cambio: una empresa que cotiza en una divisa
    y reporta en otra se prepara igual, sin los ratios mezclados y sin romperse."""
    s = sesion_agente
    s.add(Seguimiento(ticker="SKHY", motivo="m"))
    barras = {"SKHY": [_barra(D2, "100")]}

    def leer(t: str) -> dict:
        return {"currency": "USD", "financialCurrency": "KRW", "marketCap": 899e9,
                "freeCashflow": 60_000_000_000_000.0, "priceToBook": 3.9,
                "trailingPE": 6.6, "next_earnings_date": date(2027, 1, 27)}

    tareas.hacer_preparacion(s, _ej(s, Tarea.PREPARACION, D2), D2, _falso(barras), leer)
    fila = s.execute(text(
        "select datos from agente.fundamentales where ticker = 'SKHY'")).one()
    assert "priceToBook" not in fila.datos
    assert fila.datos["trailingPE"] == 6.6
    assert fila.datos["currency"] == "USD"
