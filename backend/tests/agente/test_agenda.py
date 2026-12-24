"""Agenda de preguntas abiertas del agente: topes, duplicados, cierre y descarte."""

from __future__ import annotations

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.agente import agenda
from app.agente.agenda import Pregunta


def _anadir(s: Session, **kw: object) -> Pregunta:
    datos: dict[str, object] = {
        "pregunta": "¿Sube el margen?",
        "motivo": "margen en mínimos",
        "criterio_cierre": "resultados del trimestre",
    }
    datos.update(kw)
    return agenda.anadir(s, **datos)  # type: ignore[arg-type]


def test_anadir_y_listar_abiertas_por_prioridad(sesion_agente: Session) -> None:
    s = sesion_agente
    baja = _anadir(s, pregunta="Baja", prioridad=4, ticker="aaa")
    alta = _anadir(s, pregunta="Alta", prioridad=1)
    media = _anadir(s, pregunta="Media", prioridad=3, ticker="bbb")
    vista = agenda.listar(s)
    assert [p["id"] for p in vista["abiertas"]] == [alta.id, media.id, baja.id]
    assert vista["cerradas"] == []
    primera = vista["abiertas"][0]
    assert primera["pregunta"] == "Alta"
    assert primera["ticker"] is None
    assert primera["prioridad"] == 1
    assert primera["motivo"] == "margen en mínimos"
    assert primera["criterio_cierre"] == "resultados del trimestre"
    assert primera["estado"] == "abierta"
    assert primera["respuesta"] is None
    assert primera["cerrada_en"] is None
    assert primera["creado"] is not None
    assert vista["abiertas"][2]["ticker"] == "AAA"


def test_valida_textos_ticker_y_prioridad(sesion_agente: Session) -> None:
    s = sesion_agente
    with pytest.raises(ValueError, match="pregunta"):
        _anadir(s, pregunta="   ")
    with pytest.raises(ValueError, match="motivo"):
        _anadir(s, motivo="")
    with pytest.raises(ValueError, match="criterio de cierre"):
        _anadir(s, criterio_cierre="  ")
    with pytest.raises(ValueError, match="prioridad"):
        _anadir(s, prioridad=0)
    with pytest.raises(ValueError, match="prioridad"):
        _anadir(s, prioridad=6)
    with pytest.raises(ValueError, match="prioridad"):
        _anadir(s, prioridad=True)
    with pytest.raises(ValueError, match="ticker"):
        _anadir(s, ticker="mal ticker")
    assert _anadir(s, ticker="").ticker is None


def test_tope_de_doce_abiertas(sesion_agente: Session) -> None:
    s = sesion_agente
    primeras = [_anadir(s, pregunta=f"Pregunta {i}") for i in range(12)]
    with pytest.raises(ValueError, match="12"):
        _anadir(s, pregunta="La trece")
    agenda.cerrar(s, primeras[0].id, "contestada")
    trece = _anadir(s, pregunta="La trece")
    assert trece.id is not None
    with pytest.raises(ValueError, match="12"):
        _anadir(s, pregunta="La catorce")
    agenda.descartar(s, primeras[1].id, "ya no aplica")
    assert _anadir(s, pregunta="La catorce").id is not None


def test_no_duplica_pregunta_abierta_identica(sesion_agente: Session) -> None:
    s = sesion_agente
    primera = _anadir(s, pregunta="¿Sube el margen?", ticker="aaa")
    with pytest.raises(ValueError, match="duplicada"):
        _anadir(s, pregunta="  ¿sube el margen?  ", ticker="AAA")
    con_ticker = _anadir(s, pregunta="¿Sube el margen?", ticker="BBB")
    assert con_ticker.id != primera.id
    # Sin ticker también se compara ignorando espacios y mayúsculas.
    sin = _anadir(s, pregunta="¿Baja la deuda?", ticker=None)
    with pytest.raises(ValueError, match="duplicada"):
        _anadir(s, pregunta=" ¿Baja la deuda? ", ticker="")
    assert sin.ticker is None
    agenda.cerrar(s, primera.id, "sí")
    assert _anadir(s, pregunta="¿Sube el margen?", ticker="AAA").id is not None


def test_cerrar_exige_respuesta_escrita(sesion_agente: Session) -> None:
    s = sesion_agente
    p = _anadir(s)
    with pytest.raises(ValueError, match="respuesta"):
        agenda.cerrar(s, p.id, "   ")
    with pytest.raises(ValueError, match="no existe"):
        agenda.cerrar(s, 999_999, "respuesta")
    cerrada = agenda.cerrar(s, p.id, "  margen del 42%  ")
    assert cerrada.estado == "cerrada"
    assert cerrada.respuesta == "margen del 42%"
    assert cerrada.cerrada_en is not None
    assert cerrada.motivo_descarte is None
    with pytest.raises(ValueError, match="abierta"):
        agenda.cerrar(s, p.id, "otra")
    vista = agenda.listar(s)
    assert vista["abiertas"] == []
    assert [x["estado"] for x in vista["cerradas"]] == ["cerrada"]
    assert vista["cerradas"][0]["respuesta"] == "margen del 42%"


def test_descartar_exige_motivo(sesion_agente: Session) -> None:
    s = sesion_agente
    p = _anadir(s)
    with pytest.raises(ValueError, match="motivo"):
        agenda.descartar(s, p.id, "  ")
    with pytest.raises(ValueError, match="no existe"):
        agenda.descartar(s, 999_999, "motivo")
    descartada = agenda.descartar(s, p.id, "  ya no hace falta  ")
    assert descartada.estado == "descartada"
    assert descartada.motivo_descarte == "ya no hace falta"
    assert descartada.respuesta is None
    assert descartada.cerrada_en is not None
    with pytest.raises(ValueError, match="abierta"):
        agenda.descartar(s, p.id, "otra vez")
    assert [x["estado"] for x in agenda.listar(s)["cerradas"]] == ["descartada"]


def test_actualizar_prioridad_cambia_el_orden(sesion_agente: Session) -> None:
    s = sesion_agente
    a = _anadir(s, pregunta="A", prioridad=5)
    b = _anadir(s, pregunta="B", prioridad=3)
    assert [x["id"] for x in agenda.listar(s)["abiertas"]] == [b.id, a.id]
    assert agenda.actualizar_prioridad(s, a.id, 1).prioridad == 1
    assert [x["id"] for x in agenda.listar(s)["abiertas"]] == [a.id, b.id]
    with pytest.raises(ValueError, match="prioridad"):
        agenda.actualizar_prioridad(s, a.id, 0)
    with pytest.raises(ValueError, match="no existe"):
        agenda.actualizar_prioridad(s, 999_999, 2)
    agenda.cerrar(s, b.id, "hecha")
    with pytest.raises(ValueError, match="abierta"):
        agenda.actualizar_prioridad(s, b.id, 2)
    s.flush()
    s.refresh(a)
    assert a.actualizado_por == "agente"
    assert a.actualizado_en is not None


def test_listar_limita_y_ordena_las_recientes(sesion_agente: Session) -> None:
    s = sesion_agente
    for i in range(12):
        p = _anadir(s, pregunta=f"Pregunta {i}")
        agenda.cerrar(s, p.id, f"respuesta {i}")
    cerradas = agenda.listar(s)["cerradas"]
    assert len(cerradas) == agenda.RECIENTES_MAX == 10
    assert [x["pregunta"] for x in cerradas] == [f"Pregunta {i}" for i in range(11, 1, -1)]


def test_la_base_rechaza_cierres_duplicados_y_audita(sesion_agente: Session) -> None:
    s = sesion_agente
    p = _anadir(s)
    s.flush()
    with pytest.raises(IntegrityError), s.begin_nested():
        s.execute(text(
            "update agente.preguntas set estado = 'cerrada', cerrada_en = now() "
            "where id = :i"), {"i": p.id})
    with pytest.raises(IntegrityError), s.begin_nested():
        s.execute(text(
            "insert into agente.preguntas (pregunta, motivo, criterio_cierre) "
            "values ('¿Sube el margen?', 'm', 'c')"))
    with pytest.raises(IntegrityError), s.begin_nested():
        s.execute(text(
            "insert into agente.preguntas (pregunta, motivo, criterio_cierre, estado, "
            "cerrada_en) values ('Otra', 'm', 'c', 'descartada', now())"))
