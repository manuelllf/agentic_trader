"""Revisión diaria del cierre y despertares que se programa el agente: topes y vencimiento."""

from __future__ import annotations

from dataclasses import replace
from datetime import date

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agente import despertares, herramientas, prompts, sec, tareas
from app.agente.config import ajustes
from app.agente.models import Decision, Despertar, Ejecucion, Evento
from app.agente.reloj import Tarea

LUNES = date(2026, 11, 16)
MARTES = date(2026, 11, 17)
JUEVES_FESTIVO = date(2026, 11, 26)  # Acción de Gracias


def _ej(s: Session, dia: date, tarea: Tarea = Tarea.DESPERTAR) -> Ejecucion:
    ej = Ejecucion(tarea=tarea.value, fecha_ny=dia)
    s.add(ej)
    s.flush()
    return ej


def _ciclo_lanzado(s: Session, dia: date) -> None:
    tareas.evento(s, "vigia", "ciclo_pendiente", ejecucion_id=_ej(s, dia).id)


def _programar(s: Session, fecha: date, hoy: date = LUNES, motivo: str = "mirar") -> Despertar:
    return despertares.programar(s, hoy, fecha, motivo, None)


@pytest.mark.parametrize(("fecha", "error"), [
    (LUNES, "future trading day"),
    (date(2026, 11, 21), "not a trading day"),
    (JUEVES_FESTIVO, "not a trading day"),
    (date(2027, 6, 1), "beyond the horizon"),
])
def test_programar_rechaza_fechas_fuera_de_regla(sesion_agente: Session, fecha: date,
                                                 error: str) -> None:
    with pytest.raises(ValueError, match=error):
        _programar(sesion_agente, fecha)


def test_horizonte_cuenta_dias_de_bolsa() -> None:
    # 60 sesiones desde el martes 17-nov, con Acción de Gracias, Navidad, Año Nuevo y MLK fuera.
    assert despertares.horizonte(LUNES) == date(2027, 2, 12)


def test_programar_rechaza_motivo_vacio_y_dia_repetido(sesion_agente: Session) -> None:
    s = sesion_agente
    with pytest.raises(ValueError, match="reason"):
        _programar(s, MARTES, motivo="  ")
    d = _programar(s, MARTES)
    with pytest.raises(ValueError, match=f"wake-up {d.id} is already scheduled"):
        _programar(s, MARTES, motivo="otro")


def test_cupo_semanal_cuenta_los_cancelados(sesion_agente: Session,
                                            monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    monkeypatch.setattr(ajustes, "despertares_semana_max", 2)
    a = _programar(s, MARTES)
    despertares.cancelar(s, a.id, "ya no hace falta")
    _programar(s, date(2026, 11, 18))
    with pytest.raises(ValueError, match="weekly limit of 2"):
        _programar(s, date(2026, 11, 19))
    # La semana siguiente el cupo vuelve a empezar.
    _programar(s, date(2026, 11, 30), hoy=date(2026, 11, 23))


def test_tope_de_pendientes(sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    monkeypatch.setattr(ajustes, "despertares_pendientes_max", 2)
    _programar(s, MARTES)
    _programar(s, date(2026, 11, 18))
    with pytest.raises(ValueError, match="already 2 pending"):
        _programar(s, date(2026, 11, 19))


def test_cancelar_solo_pendientes(sesion_agente: Session) -> None:
    s = sesion_agente
    with pytest.raises(ValueError, match="no pending wake-up"):
        despertares.cancelar(s, 999_999, "x")
    d = _programar(s, MARTES)
    despertares.cancelar(s, d.id, "cambio de plan")
    assert (d.estado, d.cancelado_motivo) == ("cancelado", "cambio de plan")
    with pytest.raises(ValueError, match="no pending wake-up"):
        despertares.cancelar(s, d.id, "otra vez")


def test_sin_alertas_ni_sesion_previa_la_revision_llama_al_modelo(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    monkeypatch.setattr(ajustes, "ia_activa", False)
    _ciclo_lanzado(s, LUNES)
    ej = _ej(s, MARTES)
    tareas.hacer_despertar(s, ej, MARTES, lambda t, desde: {})
    razones = despertares.razones_de(s, ej.id)
    assert razones["daily_review"] is True and razones["alerts"] is False
    assert razones["scheduled"] == [] and razones["ultima_sesion"] is None
    assert razones["dias_desde_ultima_sesion"] is None
    assert razones["despertar"] is True and razones["motivos"] == ["periodo"]
    assert razones["sin_novedad"] is False


def test_vencer_cierra_los_de_hoy_y_los_atrasados(sesion_agente: Session) -> None:
    s = sesion_agente
    a = _programar(s, MARTES, motivo="resultados")
    b = _programar(s, date(2026, 11, 18), motivo="después")
    c = _programar(s, date(2026, 11, 19), motivo="más tarde")
    # El miércoles no hubo revisión: el jueves vence también el atrasado del martes.
    ej = _ej(s, date(2026, 11, 18))
    r = despertares.razones(s, date(2026, 11, 18), ej.id, False)
    assert [x["id"] for x in r["scheduled"]] == [a.id, b.id]
    # Vencidos no es hecho: se cierran solo cuando una decisión quedó guardada.
    assert (a.estado, a.cerrado_en_ejecucion, c.estado) == ("pendiente", None, "pendiente")
    despertares.cerrar(s, [a.id, b.id], ej.id)
    assert (a.estado, a.cerrado_en_ejecucion, b.estado) == ("hecho", ej.id, "hecho")


def test_revision_de_cierre_despierta_por_un_despertar_propio(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    monkeypatch.setattr(ajustes, "ia_activa", False)
    _ciclo_lanzado(s, LUNES)
    d = _programar(s, MARTES, motivo="ver si el precio aguanta")
    ej = _ej(s, MARTES)
    tareas.hacer_despertar(s, ej, MARTES, lambda t, desde: {})
    ev = list(s.execute(select(Evento).where(Evento.ejecucion_id == ej.id)
                        .order_by(Evento.id)).scalars())
    assert [e.tipo for e in ev] == ["ciclo_pendiente", "ia_apagada"]
    assert ev[0].datos["scheduled"][0]["reason"] == "ver si el precio aguanta"
    assert despertares.razones_de(s, ej.id) == ev[0].datos
    # Sin IA no hubo decisión: el despertar sigue pendiente para el día siguiente.
    assert d.estado == "pendiente"


def test_herramientas_programan_y_cancelan(sesion_agente: Session) -> None:
    s = sesion_agente
    ctx = herramientas.Contexto(hoy=LUNES, ejecucion_id=_ej(s, LUNES).id)
    r = herramientas.ejecutar(s, "schedule_wakeup", {"date": "2026-11-18", "reason": "mirar"}, ctx)
    assert r["date"] == "2026-11-18" and r["limits"]["new_this_week"] == 1
    assert [p["id"] for p in r["pending"]] == [r["wakeup_id"]]
    mal = herramientas.ejecutar(s, "schedule_wakeup", {"date": "18/11", "reason": "x"}, ctx)
    assert mal == {"error": "ValueError: date must be YYYY-MM-DD"}
    c = herramientas.ejecutar(s, "cancel_wakeup", {"wakeup_id": r["wakeup_id"],
                                                   "reason": "no hace falta"}, ctx)
    assert c == {"wakeup_id": r["wakeup_id"], "status": "cancelled", "pending": []}
    solo = herramientas.ejecutar(s, "schedule_wakeup", {"date": "2026-11-18", "reason": "x"},
                                 replace(ctx, solo_lectura=True))
    assert "read-only" in solo["error"]


def test_prompt_lleva_razones_despertares_y_topes(sesion_agente: Session) -> None:
    s = sesion_agente
    _programar(s, MARTES, motivo="resultados de AAA")
    texto = prompts.usuario_ciclo(LUNES, "f", {}, [], [], "", None, None,
                                  {"daily_review": True, "alerts": False, "scheduled": []},
                                  despertares.pendientes(s, LUNES), despertares.topes(s, LUNES))
    assert '"daily_review": true' in texto
    assert "resultados de AAA" in texto
    assert '"latest_date": "2027-02-12"' in texto


def _decision(s: Session, fecha: date, tarea: Tarea) -> None:
    ej = _ej(s, fecha, tarea)
    s.add(Decision(fecha_ny=fecha, tipo="nada", propuesta={}, razonamiento="r",
                   modelo="m", ejecucion_id=ej.id))
    s.flush()


def test_la_ultima_sesion_no_cuenta_la_exploracion_del_viernes(sesion_agente: Session) -> None:
    s = sesion_agente
    _decision(s, LUNES, Tarea.DESPERTAR)
    _decision(s, date(2026, 11, 20), Tarea.EXPLORACION)
    assert despertares.ultima_sesion(s, date(2026, 11, 23)) == LUNES
    ej = _ej(s, date(2026, 11, 23))
    r = despertares.razones(s, date(2026, 11, 23), ej.id, False)
    assert r["ultima_sesion"] == LUNES.isoformat()
    assert r["dias_desde_ultima_sesion"] == 7 and "periodo" in r["motivos"]


def _recientes(fila: dict):
    return lambda ticker: [fila]


def test_presentacion_indexada_tarde_no_se_pierde(sesion_agente: Session,
                                                  monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    monkeypatch.setattr(sec, "configurada", lambda: True)
    _decision(s, LUNES, Tarea.DESPERTAR)
    fila = {"ticker": "AAA", "formulario": "10-K", "fecha": "2026-11-13",
            "accesion": "TARDE-1", "url": "https://www.sec.gov/Archives/edgar/data/1/x/a.htm"}
    out = despertares.presentaciones_nuevas(s, date(2026, 11, 18), ["AAA"],
                                            recientes=_recientes(fila))
    assert [f["accesion"] for f in out] == ["TARDE-1"]


def test_presentacion_manejada_no_vuelve_a_despertar(sesion_agente: Session,
                                                     monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    monkeypatch.setattr(sec, "configurada", lambda: True)
    fila = {"ticker": "AAA", "formulario": "10-K", "fecha": MARTES.isoformat(),
            "accesion": "0001", "url": "https://www.sec.gov/Archives/edgar/data/1/x/a.htm"}
    hoy = MARTES
    recientes = _recientes(fila)
    assert len(despertares.presentaciones_nuevas(s, hoy, ["AAA"], recientes=recientes)) == 1
    _decision(s, hoy, Tarea.DESPERTAR)
    manana = date(2026, 11, 18)
    assert despertares.presentaciones_nuevas(s, manana, ["AAA"], recientes=recientes) == []


def test_presentacion_tras_sesion_fallida_solo_una_vez_al_dia(sesion_agente: Session,
                                                              monkeypatch: pytest.MonkeyPatch
                                                              ) -> None:
    s = sesion_agente
    monkeypatch.setattr(sec, "configurada", lambda: True)
    fila = {"ticker": "AAA", "formulario": "8-K", "fecha": LUNES.isoformat(),
            "accesion": "0002", "url": "https://www.sec.gov/Archives/edgar/data/1/x/a.htm"}
    recientes = _recientes(fila)
    assert len(despertares.presentaciones_nuevas(s, LUNES, ["AAA"], recientes=recientes)) == 1
    assert despertares.presentaciones_nuevas(s, LUNES, ["AAA"], recientes=recientes) == []
    assert len(despertares.presentaciones_nuevas(s, MARTES, ["AAA"],
                                                 recientes=recientes)) == 1


def test_alerta_de_cartera_nueva_despierta_y_repetida_no(sesion_agente: Session) -> None:
    from decimal import Decimal

    from app.agente.limites import Alerta

    s = sesion_agente
    alerta = Alerta("revision_caida_posicion", "AAA", Decimal("-0.35"))
    ej = _ej(s, MARTES)
    r = despertares.razones(s, MARTES, ej.id, True, alertas=[alerta], posiciones={"AAA"})
    assert "cartera" in r["motivos"]
    assert r["cartera"] == [{"codigo": "revision_caida_posicion", "ticker": "AAA",
                             "valor": "-0.35"}]
    # La revisión del martes grabó la alerta: el miércoles ya no es una entrada nueva.
    s.add(Evento(origen="vigia", tipo="revision_caida_posicion", ticker="AAA",
                 datos={"valor": "-0.35"}, ejecucion_id=ej.id))
    ej.estado = "hecha"
    s.add(Decision(fecha_ny=MARTES, tipo="nada", propuesta={}, razonamiento="r",
                   modelo="m", ejecucion_id=ej.id))
    s.flush()
    ej2 = _ej(s, date(2026, 11, 18))
    r2 = despertares.razones(s, date(2026, 11, 18), ej2.id, True, alertas=[alerta],
                             posiciones={"AAA"})
    assert "cartera" not in r2["motivos"] and r2["cartera"] == []


def test_los_vencidos_no_cuentan_como_pendientes_ni_para_el_tope(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    # El de hoy ya venció y se maneja en este ciclo: no es un pendiente futuro.
    s.add(Despertar(fecha_ny=LUNES, motivo="hoy", programado_el=date(2026, 11, 13)))
    s.flush()
    futuro = _programar(s, MARTES, hoy=LUNES, motivo="mañana")
    assert [p["id"] for p in despertares.pendientes(s, LUNES)] == [futuro.id]
    monkeypatch.setattr(ajustes, "despertares_pendientes_max", 2)
    _programar(s, date(2026, 11, 18), hoy=LUNES, motivo="pasado")
    with pytest.raises(ValueError, match="already 2 pending"):
        _programar(s, date(2026, 11, 19), hoy=LUNES, motivo="tarde")


def test_el_estado_previo_solo_cuenta_la_ultima_ejecucion_hecha(
        sesion_agente: Session) -> None:
    from decimal import Decimal

    from app.agente.limites import Alerta

    s = sesion_agente
    ej_hecha = _ej(s, LUNES)
    ej_hecha.estado = "hecha"
    s.add(Evento(origen="vigia", tipo="revision_peso", ticker="AAA",
                 datos={"valor": "0.5"}, ejecucion_id=ej_hecha.id))
    ej_fallida = _ej(s, MARTES)
    ej_fallida.estado = "fallida"
    s.add(Evento(origen="vigia", tipo="revision_caida_posicion", ticker="AAA",
                 datos={"valor": "-0.35"}, ejecucion_id=ej_fallida.id))
    s.flush()
    alerta = Alerta("revision_caida_posicion", "AAA", Decimal("-0.35"))
    ej = _ej(s, date(2026, 11, 18))
    r = despertares.razones(s, date(2026, 11, 18), ej.id, True, alertas=[alerta],
                            posiciones={"AAA"})
    # La fallida del martes no fija el estado previo: la alerta sigue siendo nueva.
    assert "cartera" in r["motivos"]


def _sesion_fallida(s: Session, dia: date, motivos: list[str]) -> Ejecucion:
    ej = _ej(s, dia)
    ej.estado = "hecha"
    s.add(Evento(origen="vigia", tipo="ciclo_pendiente", ejecucion_id=ej.id, datos={
        "despertar": True, "motivos": motivos,
        "nivel_cruzado": [{"ticker": "AAA", "valor": "100"}] if "nivel_cruzado" in motivos else [],
        "cartera": [{"codigo": "revision_caida_posicion", "ticker": "AAA", "valor": "-0.35"}]
        if "cartera" in motivos else []}))
    s.flush()
    return ej


def test_la_sesion_con_motivos_que_fallo_se_repita_al_dia_siguiente(
        sesion_agente: Session) -> None:
    s = sesion_agente
    _sesion_fallida(s, LUNES, ["nivel_cruzado", "cartera"])
    ej = _ej(s, MARTES)
    r = despertares.razones(s, MARTES, ej.id, False)
    assert r["despertar"] is True and r["reintento_de"] == LUNES.isoformat()
    assert {"nivel_cruzado", "cartera"} <= set(r["motivos"])
    assert r["nivel_cruzado"] == [{"ticker": "AAA", "valor": "100"}]
    assert r["cartera"] == [{"codigo": "revision_caida_posicion", "ticker": "AAA",
                             "valor": "-0.35"}]


def test_el_reintento_no_se_carga_tras_una_decision(sesion_agente: Session) -> None:
    s = sesion_agente
    _sesion_fallida(s, LUNES, ["nivel_cruzado"])
    _decision(s, MARTES, Tarea.DESPERTAR)
    ej = _ej(s, date(2026, 11, 18))
    r = despertares.razones(s, date(2026, 11, 18), ej.id, False)
    assert r["reintento_de"] is None and r["despertar"] is False and r["motivos"] == []


def test_la_alerta_de_una_sesion_sin_decision_no_queda_vista(sesion_agente: Session) -> None:
    from decimal import Decimal

    from app.agente.limites import Alerta

    s = sesion_agente
    ej = _ej(s, MARTES)
    ej.estado = "hecha"
    s.add(Evento(origen="vigia", tipo="revision_caida_posicion", ticker="AAA",
                 datos={"valor": "-0.35"}, ejecucion_id=ej.id))
    s.flush()
    alerta = Alerta("revision_caida_posicion", "AAA", Decimal("-0.35"))
    ej2 = _ej(s, date(2026, 11, 18))
    r = despertares.razones(s, date(2026, 11, 18), ej2.id, True, alertas=[alerta],
                            posiciones={"AAA"})
    assert "cartera" in r["motivos"]
