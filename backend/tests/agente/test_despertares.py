"""Revisión diaria del cierre y despertares que se programa el agente: topes y vencimiento."""

from __future__ import annotations

from dataclasses import replace
from datetime import date, datetime

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agente import despertares, herramientas, prompts, sec, tareas, vigia
from app.agente.config import ajustes
from app.agente.models import Decision, Despertar, Ejecucion, Evento
from app.agente.reloj import Tarea
from app.mercado.calendario import dias_de_bolsa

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
    assert despertares.razones_de(s, ej.id) == {
        k: v for k, v in ev[0].datos.items() if k != "presentes"}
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


def _sesion_fallida(s: Session, dia: date, motivos: list[str],
                    reintento_de: date | None = None,
                    nivel: list[dict] | None = None, cartera: list[dict] | None = None,
                    sec: list[dict] | None = None,
                    programados: list[dict] | None = None) -> Ejecucion:
    ej = _ej(s, dia)
    ej.estado = "hecha"
    datos: dict[str, object] = {
        "despertar": True, "motivos": motivos,
        "nivel_cruzado": nivel if nivel is not None else (
            [{"ticker": "AAA", "valor": "100"}] if "nivel_cruzado" in motivos else []),
        "movimiento_fuerte": [], "resultados": [], "movimientos_extendidos": [],
        "cartera": cartera if cartera is not None else (
            [{"codigo": "revision_caida_posicion", "ticker": "AAA", "valor": "-0.35"}]
            if "cartera" in motivos else []),
        "presentaciones_sec": sec or [], "scheduled": programados or []}
    if reintento_de is not None:
        datos["reintento_de"] = reintento_de.isoformat()
    s.add(Evento(origen="vigia", tipo="ciclo_pendiente", ejecucion_id=ej.id, datos=datos))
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


def _cadena_reintento_agotado(s: Session) -> None:
    _decision(s, LUNES, Tarea.DESPERTAR)
    _sesion_fallida(s, MARTES, ["nivel_cruzado"])
    _sesion_fallida(s, date(2026, 11, 18), ["nivel_cruzado"], reintento_de=MARTES)


def test_el_reintento_agotado_no_se_vuelve_a_cargar(sesion_agente: Session) -> None:
    s = sesion_agente
    _cadena_reintento_agotado(s)
    ej = _ej(s, date(2026, 11, 19))
    r = despertares.razones(s, date(2026, 11, 19), ej.id, False)
    assert r["reintento_de"] is None and r["despertar"] is False and r["motivos"] == []


def test_una_novedad_nueva_despierta_tras_agotar_el_reintento(
        sesion_agente: Session) -> None:
    from decimal import Decimal

    from app.agente.limites import Alerta

    s = sesion_agente
    _cadena_reintento_agotado(s)
    alerta = Alerta("nivel_cruzado", "BBB", Decimal("200"))
    ej = _ej(s, date(2026, 11, 19))
    r = despertares.razones(s, date(2026, 11, 19), ej.id, True, alertas=[alerta],
                            posiciones={"BBB"})
    assert r["reintento_de"] is None and r["despertar"] is True
    assert r["motivos"] == ["nivel_cruzado"]
    assert r["nivel_cruzado"] == [{"ticker": "BBB", "valor": "200"}]


def test_el_periodo_sigue_tras_agotar_el_reintento(sesion_agente: Session) -> None:
    s = sesion_agente
    _cadena_reintento_agotado(s)
    ej = _ej(s, date(2026, 11, 23))
    r = despertares.razones(s, date(2026, 11, 23), ej.id, False)
    assert "periodo" in r["motivos"] and r["despertar"] is True
    assert r["reintento_de"] is None


def test_la_cartera_persistente_no_repite_a_diario_y_se_ve_en_el_periodo(
        sesion_agente: Session) -> None:
    from decimal import Decimal

    from app.agente.limites import Alerta

    s = sesion_agente
    _decision(s, LUNES, Tarea.DESPERTAR)
    _sesion_fallida(s, MARTES, ["cartera"])
    _sesion_fallida(s, date(2026, 11, 18), ["cartera"], reintento_de=MARTES)
    alerta = Alerta("revision_caida_posicion", "AAA", Decimal("-0.35"))
    ej = _ej(s, date(2026, 11, 19))
    r = despertares.razones(s, date(2026, 11, 19), ej.id, True, alertas=[alerta],
                            posiciones={"AAA"})
    assert r["despertar"] is False and r["motivos"] == [] and r["cartera"] == []
    ej2 = _ej(s, date(2026, 11, 23))
    r2 = despertares.razones(s, date(2026, 11, 23), ej2.id, True, alertas=[alerta],
                             posiciones={"AAA"})
    assert "periodo" in r2["motivos"] and r2["reintento_de"] is None
    assert r2["cartera"] == [{"codigo": "revision_caida_posicion", "ticker": "AAA",
                              "valor": "-0.35"}]


def test_el_despertar_programado_gastado_no_despierta_a_diario(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    monkeypatch.setattr(ajustes, "ia_activa", False)
    _decision(s, LUNES, Tarea.DESPERTAR)
    d = _programar(s, MARTES)
    for dia in (MARTES, date(2026, 11, 18), date(2026, 11, 19), date(2026, 11, 20)):
        ej = _ej(s, dia)
        tareas.hacer_despertar(s, ej, dia, lambda t, desde: {})
        r = despertares.razones_de(s, ej.id)
        esperado = dia in (MARTES, date(2026, 11, 18))
        assert r["despertar"] is esperado, dia
        if esperado:
            assert "despertar_programado" in r["motivos"]
        else:
            assert r["motivos"] == []
    assert d.estado == "hecho"


def test_el_periodo_gastado_espera_siete_dias_desde_el_ultimo_intento(
        sesion_agente: Session) -> None:
    s = sesion_agente
    _decision(s, LUNES, Tarea.DESPERTAR)
    _sesion_fallida(s, date(2026, 11, 23), ["periodo"])
    _sesion_fallida(s, date(2026, 11, 24), ["periodo"], reintento_de=date(2026, 11, 23))
    for dia in (date(2026, 11, 25), date(2026, 11, 26), date(2026, 11, 27),
                date(2026, 11, 30)):
        ej = _ej(s, dia)
        r = despertares.razones(s, dia, ej.id, False)
        assert r["despertar"] is False and r["motivos"] == [], dia
    ej = _ej(s, date(2026, 12, 1))
    r = despertares.razones(s, date(2026, 12, 1), ej.id, False)
    assert r["motivos"] == ["periodo"] and r["despertar"] is True
    assert r["reintento_de"] is None


def test_la_presentacion_sec_gastada_no_despierta_a_diario(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    monkeypatch.setattr(sec, "configurada", lambda: True)
    _decision(s, LUNES, Tarea.DESPERTAR)
    url = "https://www.sec.gov/Archives/edgar/data/1/x/a.htm"
    fila = {"ticker": "AAA", "formulario": "8-K", "fecha": MARTES.isoformat(),
            "accesion": "SEC-1", "url": url}
    item = {"ticker": "AAA", "formulario": "8-K", "fecha": MARTES.isoformat(),
            "accesion": "SEC-1", "url": url}
    recientes = _recientes(fila)
    assert [f["accesion"] for f in despertares.presentaciones_nuevas(
        s, MARTES, ["AAA"], recientes=recientes)] == ["SEC-1"]
    _sesion_fallida(s, MARTES, ["presentacion_sec"], sec=[item])
    miercoles = date(2026, 11, 18)
    assert [f["accesion"] for f in despertares.presentaciones_nuevas(
        s, miercoles, ["AAA"], recientes=recientes)] == ["SEC-1"]
    _sesion_fallida(s, miercoles, ["presentacion_sec"], reintento_de=MARTES, sec=[item])
    jueves = date(2026, 11, 19)
    assert despertares.presentaciones_nuevas(s, jueves, ["AAA"], recientes=recientes) == []
    ej = _ej(s, jueves)
    r = despertares.razones(s, jueves, ej.id, False, sec_nuevos=[item])
    assert r["despertar"] is False and r["motivos"] == [] and r["presentaciones_sec"] == []
    viernes = date(2026, 11, 20)
    ej2 = _ej(s, viernes)
    r2 = despertares.razones(s, viernes, ej2.id, False, sec_nuevos=[item])
    assert r2["despertar"] is False and r2["motivos"] == []


def test_la_novedad_del_dia_del_reintento_conserva_su_propio_reintento(
        sesion_agente: Session) -> None:
    from decimal import Decimal

    from app.agente.limites import Alerta

    s = sesion_agente
    _decision(s, LUNES, Tarea.DESPERTAR)
    _sesion_fallida(s, MARTES, ["nivel_cruzado"], nivel=[{"ticker": "AAA", "valor": "105"}])
    _sesion_fallida(s, date(2026, 11, 18), ["nivel_cruzado"], reintento_de=MARTES,
                    nivel=[{"ticker": "AAA", "valor": "105"},
                           {"ticker": "BBB", "valor": "105"}])
    alerta_a = Alerta("nivel_cruzado", "AAA", Decimal("105"))
    alerta_b = Alerta("nivel_cruzado", "BBB", Decimal("105"))
    ej = _ej(s, date(2026, 11, 19))
    r = despertares.razones(s, date(2026, 11, 19), ej.id, True,
                            alertas=[alerta_a, alerta_b], posiciones={"AAA", "BBB"})
    assert r["despertar"] is True and r["reintento_de"] == date(2026, 11, 18).isoformat()
    assert r["motivos"] == ["nivel_cruzado"]
    assert r["nivel_cruzado"] == [{"ticker": "BBB", "valor": "105"}]
    s.add(Evento(origen="vigia", tipo="ciclo_pendiente", ejecucion_id=ej.id, datos=r))
    s.flush()
    ej2 = _ej(s, date(2026, 11, 20))
    r2 = despertares.razones(s, date(2026, 11, 20), ej2.id, True,
                             alertas=[alerta_a, alerta_b], posiciones={"AAA", "BBB"})
    assert r2["despertar"] is False and r2["motivos"] == [] and r2["nivel_cruzado"] == []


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


def _dia(s: Session, dia: date, alertas=None, movimientos=None, sec_nuevos=None,
         posiciones=None):
    ej = _ej(s, dia)
    ej.estado = "hecha"
    r = despertares.razones(s, dia, ej.id, bool(alertas or movimientos), alertas=alertas,
                            movimientos=movimientos,
                            posiciones=posiciones or {"AAA", "BBB", "CCC", "DDD"},
                            sec_nuevos=sec_nuevos)
    s.add(Evento(origen="vigia", tipo="ciclo_pendiente", ejecucion_id=ej.id, datos=r))
    s.flush()
    return r


def test_nivel_que_vuelve_a_cruzar_tras_agotarse_despierta_de_nuevo(
        sesion_agente: Session) -> None:
    from decimal import Decimal

    from app.agente.limites import Alerta

    s = sesion_agente
    _decision(s, LUNES, Tarea.DESPERTAR)
    alerta = Alerta("nivel_cruzado", "AAA", Decimal("105"))
    r1 = _dia(s, MARTES, alertas=[alerta])
    assert r1["despertar"] is True and r1["motivos"] == ["nivel_cruzado"]
    r2 = _dia(s, date(2026, 11, 18))
    assert r2["despertar"] is True and r2["reintento_de"] == MARTES.isoformat()
    r3 = _dia(s, date(2026, 11, 19))
    assert r3["despertar"] is False and r3["motivos"] == []
    r4 = _dia(s, date(2026, 11, 20), alertas=[alerta])
    assert r4["despertar"] is True and r4["motivos"] == ["nivel_cruzado"]
    assert r4["reintento_de"] is None
    assert r4["nivel_cruzado"] == [{"ticker": "AAA", "valor": "105"}]


def test_cartera_que_sale_y_vuelve_a_entrar_despierta_de_nuevo(
        sesion_agente: Session) -> None:
    from decimal import Decimal

    from app.agente.limites import Alerta

    s = sesion_agente
    _decision(s, LUNES, Tarea.DESPERTAR)
    alerta = Alerta("revision_caida_posicion", "AAA", Decimal("-0.35"))
    r1 = _dia(s, MARTES, alertas=[alerta])
    assert r1["despertar"] is True and "cartera" in r1["motivos"]
    r2 = _dia(s, date(2026, 11, 18), alertas=[alerta])
    assert r2["despertar"] is True and "cartera" in r2["motivos"]
    assert r2["reintento_de"] == MARTES.isoformat()
    r3 = _dia(s, date(2026, 11, 19))
    assert r3["despertar"] is False and r3["motivos"] == []
    r4 = _dia(s, date(2026, 11, 20), alertas=[alerta])
    assert r4["despertar"] is True and r4["motivos"] == ["cartera"]
    assert r4["reintento_de"] is None


def test_el_segundo_periodo_tiene_su_reintento(sesion_agente: Session) -> None:
    s = sesion_agente
    _decision(s, LUNES, Tarea.DESPERTAR)
    r1 = _dia(s, date(2026, 11, 23))
    assert r1["motivos"] == ["periodo"]
    r2 = _dia(s, date(2026, 11, 24))
    assert r2["motivos"] == ["periodo"] and r2["reintento_de"] == "2026-11-23"
    r3 = _dia(s, date(2026, 11, 25))
    assert r3["despertar"] is False
    r4 = _dia(s, date(2026, 12, 1))
    assert r4["motivos"] == ["periodo"] and r4["reintento_de"] is None
    r5 = _dia(s, date(2026, 12, 2))
    assert r5["motivos"] == ["periodo"] and r5["reintento_de"] == "2026-12-01"
    r6 = _dia(s, date(2026, 12, 3))
    assert r6["despertar"] is False and r6["motivos"] == []


def test_el_despertar_gastado_se_cierra_y_no_revive_tras_una_decision(
        sesion_agente: Session) -> None:
    s = sesion_agente
    _decision(s, LUNES, Tarea.DESPERTAR)
    d = _programar(s, MARTES)
    r1 = _dia(s, MARTES)
    assert "despertar_programado" in r1["motivos"]
    r2 = _dia(s, date(2026, 11, 18))
    assert "despertar_programado" in r2["motivos"]
    r3 = _dia(s, date(2026, 11, 19))
    assert r3["despertar"] is False and r3["motivos"] == []
    assert d.estado == "hecho"
    _decision(s, date(2026, 11, 23), Tarea.DESPERTAR)
    r4 = _dia(s, date(2026, 11, 24))
    assert r4["despertar"] is False and r4["motivos"] == []
    assert d.estado == "hecho"


def test_cada_motivo_gastado_vuelve_a_despertar_al_reaparecer(
        sesion_agente: Session) -> None:
    from decimal import Decimal

    from app.agente.limites import Alerta

    s = sesion_agente
    _decision(s, LUNES, Tarea.DESPERTAR)
    nivel = Alerta("nivel_cruzado", "AAA", Decimal("105"))
    cartera = Alerta("revision_caida_posicion", "AAA", Decimal("-0.35"))
    url = "https://www.sec.gov/Archives/edgar/data/1/x/a.htm"
    sec1 = {"ticker": "AAA", "formulario": "8-K", "fecha": "2026-12-02",
            "accesion": "SEC-1", "url": url}
    sec2 = {"ticker": "AAA", "formulario": "10-Q", "fecha": "2026-12-07",
            "accesion": "SEC-2", "url": url}
    assert _dia(s, date(2026, 11, 17), alertas=[nivel])["motivos"] == ["nivel_cruzado"]
    _dia(s, date(2026, 11, 18))
    assert _dia(s, date(2026, 11, 19))["despertar"] is False
    r = _dia(s, date(2026, 11, 20), alertas=[nivel])
    assert r["motivos"] == ["nivel_cruzado"] and r["reintento_de"] is None
    r = _dia(s, date(2026, 11, 23))
    assert "nivel_cruzado" in r["motivos"]
    r = _dia(s, date(2026, 11, 24), alertas=[cartera])
    assert "cartera" in r["motivos"]
    r = _dia(s, date(2026, 11, 25), alertas=[cartera])
    assert "cartera" in r["motivos"] and r["reintento_de"] == "2026-11-24"
    assert _dia(s, date(2026, 11, 27), alertas=[cartera])["despertar"] is False
    assert _dia(s, date(2026, 11, 30))["despertar"] is False
    r = _dia(s, date(2026, 12, 1), alertas=[cartera])
    assert "cartera" in r["motivos"] and r["reintento_de"] is None
    r = _dia(s, date(2026, 12, 2), sec_nuevos=[sec1])
    assert "presentacion_sec" in r["motivos"]
    r = _dia(s, date(2026, 12, 3), sec_nuevos=[sec1])
    assert "presentacion_sec" in r["motivos"] and r["reintento_de"] == "2026-12-02"
    assert _dia(s, date(2026, 12, 4), sec_nuevos=[sec1])["despertar"] is False
    r = _dia(s, date(2026, 12, 7), sec_nuevos=[sec2])
    assert r["presentaciones_sec"][0]["accesion"] == "SEC-2"
    d1 = _programar(s, date(2026, 12, 8), hoy=date(2026, 12, 7))
    r = _dia(s, date(2026, 12, 8))
    assert "despertar_programado" in r["motivos"]
    r = _dia(s, date(2026, 12, 9))
    assert "despertar_programado" in r["motivos"]
    r = _dia(s, date(2026, 12, 10))
    assert "despertar_programado" not in r["motivos"] and d1.estado == "hecho"
    _programar(s, date(2026, 12, 14), hoy=date(2026, 12, 10), motivo="otra")
    r = _dia(s, date(2026, 12, 14))
    assert r["motivos"] == ["despertar_programado"]
    mov1 = Alerta("movimiento_fuerte", "BBB", Decimal("0.09"))
    mov2 = Alerta("movimiento_fuerte", "BBB", Decimal("0.10"))
    r = _dia(s, date(2026, 12, 15), alertas=[mov1])
    assert r["movimiento_fuerte"] == [{"ticker": "BBB", "valor": "0.09"}]
    r = _dia(s, date(2026, 12, 16))
    assert r["movimiento_fuerte"] == [{"ticker": "BBB", "valor": "0.09"}]
    r = _dia(s, date(2026, 12, 17), alertas=[mov2])
    assert {"ticker": "BBB", "valor": "0.10"} in r["movimiento_fuerte"]
    r = _dia(s, date(2026, 12, 18))
    assert {"ticker": "BBB", "valor": "0.10"} in r["movimiento_fuerte"]
    res = Alerta("evento_proximo", "CCC", Decimal("0"))
    r = _dia(s, date(2026, 12, 21), alertas=[res])
    assert "resultados" in r["motivos"]
    r = _dia(s, date(2026, 12, 22))
    assert "resultados" in r["motivos"] and r["reintento_de"] == "2026-12-21"
    assert _dia(s, date(2026, 12, 23))["despertar"] is False
    r = _dia(s, date(2026, 12, 28), alertas=[res])
    assert "resultados" in r["motivos"]
    ext1 = vigia.Movimiento("DDD", "postmarket", Decimal("0.10"), Decimal("110"),
                            Decimal("100"), 50_000, datetime(2026, 12, 29, 17, 29), False)
    ext2 = vigia.Movimiento("DDD", "postmarket", Decimal("-0.12"), Decimal("88"),
                            Decimal("100"), 50_000, datetime(2027, 1, 4, 17, 29), False)
    r = _dia(s, date(2026, 12, 29), movimientos=[ext1])
    assert r["movimientos_extendidos"][0]["ticker"] == "DDD"
    r = _dia(s, date(2026, 12, 30))
    assert r["movimientos_extendidos"][0]["ticker"] == "DDD"
    assert _dia(s, date(2026, 12, 31))["despertar"] is False
    r = _dia(s, date(2027, 1, 4), movimientos=[ext2])
    assert r["movimientos_extendidos"] == [
        {"ticker": "DDD", "valor": "-0.1200", "resultados": False}]


def test_treinta_dias_fallando_respetan_el_tope_exacto(sesion_agente: Session) -> None:
    from decimal import Decimal

    from app.agente.limites import Alerta

    s = sesion_agente
    _decision(s, LUNES, Tarea.DESPERTAR)
    d = _programar(s, date(2026, 11, 17), hoy=LUNES)
    dias = dias_de_bolsa(date(2026, 11, 17), date(2027, 1, 31))[:30]
    nivel = Alerta("nivel_cruzado", "AAA", Decimal("105"))
    cartera = Alerta("revision_caida_posicion", "AAA", Decimal("-0.35"))
    mov = Alerta("movimiento_fuerte", "BBB", Decimal("0.09"))
    res = Alerta("evento_proximo", "CCC", Decimal("0"))
    ext = vigia.Movimiento("DDD", "postmarket", Decimal("0.10"), Decimal("110"),
                           Decimal("100"), 50_000, datetime(2026, 11, 24, 17, 29), False)
    sec_item = {"ticker": "AAA", "formulario": "8-K", "fecha": "2026-11-17",
                "accesion": "SEC-30", "url": "https://www.sec.gov/x.htm"}
    por_dia = {
        1: {"alertas": [nivel, cartera], "sec": [sec_item]},
        2: {"alertas": [cartera], "sec": [sec_item]},
        3: {"alertas": [cartera, mov], "sec": [sec_item]},
        4: {"alertas": [cartera, res]},
        6: {"movimientos": [ext]},
        7: {"alertas": [cartera]},
        8: {"alertas": [cartera]},
        9: {"alertas": [nivel, cartera]},
        10: {"alertas": [cartera]}}
    sesiones: list[int] = []
    for i, dia in enumerate(dias, start=1):
        datos = por_dia.get(i, {})
        r = _dia(s, dia, alertas=datos.get("alertas"), movimientos=datos.get("movimientos"),
                 sec_nuevos=datos.get("sec"))
        if r["despertar"]:
            sesiones.append(i)
    assert sesiones == [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 16, 17, 22, 23, 28, 29]
    assert len(sesiones) == 17
    assert d.estado == "hecho"


def test_sec_que_falla_una_vez_y_se_decide_no_vuelve_a_despertar(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    monkeypatch.setattr(sec, "configurada", lambda: True)
    _decision(s, LUNES, Tarea.DESPERTAR)
    item = {"ticker": "AAA", "formulario": "8-K", "fecha": MARTES.isoformat(), "accesion": "SEC-1",
            "url": "https://www.sec.gov/Archives/edgar/data/1/x/a.htm"}
    r1 = _dia(s, MARTES, sec_nuevos=[item])
    assert r1["motivos"] == ["presentacion_sec"]
    miercoles = date(2026, 11, 18)
    r2 = _dia(s, miercoles)
    assert r2["motivos"] == ["presentacion_sec"]
    ej = s.scalars(select(Ejecucion).where(Ejecucion.fecha_ny == miercoles)).one()
    s.add(Decision(fecha_ny=miercoles, tipo="nada", propuesta={}, razonamiento="r",
                   modelo="m", ejecucion_id=ej.id))
    s.flush()
    r3 = _dia(s, date(2026, 11, 19))
    assert r3["despertar"] is False and r3["motivos"] == []


def test_alerta_de_cartera_ya_vista_sin_presentes_no_despierta_otra_vez(
        sesion_agente: Session) -> None:
    from decimal import Decimal

    from app.agente.limites import Alerta

    s = sesion_agente
    ej = _ej(s, LUNES)
    ej.estado = "hecha"
    s.add(Evento(origen="vigia", tipo="revision_caida_posicion", ticker="AAA",
                 datos={"valor": "-0.35"}, ejecucion_id=ej.id))
    s.add(Evento(origen="vigia", tipo="ciclo_pendiente", ejecucion_id=ej.id,
                 datos={"motivos": ["cartera"]}))
    s.add(Decision(fecha_ny=LUNES, tipo="nada", propuesta={}, razonamiento="r",
                   modelo="m", ejecucion_id=ej.id))
    s.flush()
    r = _dia(s, MARTES, alertas=[Alerta("revision_caida_posicion", "AAA", Decimal("-0.35"))])
    assert r["despertar"] is False and r["motivos"] == []
