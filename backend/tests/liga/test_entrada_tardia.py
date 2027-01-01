"""Entrada tardía en la jornada ya formada: del corte (viernes 18:00 NY) al lunes 09:00 NY
también entra lo creado o apuntado después. Ronda 1 de 2027: corte 2026-12-31T23:00Z,
plazo 2027-01-04T14:00Z."""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime

import pytest
from fastapi import HTTPException
from sqlalchemy import text
from test_procesos_integracion import (  # noqa: F401
    CORTE_ENERO,
    ENERO,
    URL,
    _cerrar_mes,
    _cuenta,
    _dar_por_jugadas_las_anteriores,
    _dueno,
    _estrategia,
    _formar_mes,
    _inscripciones,
    _receta_con,
    _usuario,
    fabrica,
    mercado,
    mundo,
)

from app.liga import cambios
from app.liga.procesos import comun

pytestmark = pytest.mark.skipif(
    not URL, reason="Sin BD de pruebas de la liga (LIGA_TEST_DATABASE_URL)")

VENTANA = datetime(2027, 1, 3, 12, tzinfo=UTC)            # tras el corte, antes del plazo
BORDE_OK = datetime(2027, 1, 4, 13, 59, 59, tzinfo=UTC)   # un segundo antes de las 09:00 NY
PLAZO = datetime(2027, 1, 4, 14, 0, tzinfo=UTC)           # las 09:00 NY del día de inicio
ABIERTA = datetime(2027, 1, 4, 14, 5, tzinfo=UTC)         # ya empezó la semana


def _tarde(fabrica, uid, nombre="La tardía", **kw):  # noqa: ANN001, F811, ANN003, ANN202
    """Una estrategia creada a mano tras el corte (2027-01-01), todavía en borrador."""
    with comun.sesion(fabrica) as db:
        eid = db.execute(text(
            "insert into liga.estrategias (dueno_id, nombre, forma, dibujo, color1, color2, "
            "cada_dia_1, estado) values (:u, :n, 'escudo', 'liso', '#0B6E68', '#FFFFFF', "
            "'revisar', 'borrador') returning id"), {"u": uid, "n": nombre}).scalar()
        rid = db.execute(text(
            "insert into liga.recetas (estrategia_id, reglas, catalogo_version, pregunta, "
            "peso_negocio, peso_precio, peso_deuda, peso_pronto, peso_pregunta, n_empresas, "
            "reparto, max_por_sector, creada) values (:e, "
            "'[{\"clave\": \"sin_tabaco\", \"params\": {}}]', 1, null, 30, 20, 20, 0, 0, 5, "
            "'igual', 2, '2027-01-01') returning id"), {"e": eid}).scalar()
        db.execute(text("update liga.estrategias set receta_id = :r where id = :e"),
                   {"r": rid, "e": eid})
        db.commit()
    return eid


def _n_inscripciones(fabrica, jornada_id: int, eid) -> int:  # noqa: ANN001, F811
    return _cuenta(fabrica, "select count(*) from liga.inscripciones "
                            "where jornada_id = :j and estrategia_id = :e",
                   j=jornada_id, e=eid)


def _formada(fabrica, mercado, mundo):  # noqa: ANN001, F811, ANN202
    _dar_por_jugadas_las_anteriores(fabrica, mundo["enero"])
    _formar_mes(fabrica, mercado, mundo["enero"], ENERO)
    return mundo["enero"]


def test_a_creada_tras_el_corte_entra_como_si_hubiera_llegado_antes(
        fabrica, mercado, mundo) -> None:  # noqa: ANN001, F811
    uid = _dueno(fabrica, mundo["reglas"])
    tarde = _tarde(fabrica, uid)
    ene = _formada(fabrica, mercado, mundo)

    salida = cambios.apuntar(uid, tarde, fabrica=fabrica, ahora=VENTANA)

    assert salida.estado == "jugando"
    assert _n_inscripciones(fabrica, ene, tarde) == 1
    # Misma cartera que la gemela formada a su hora, y sin la empresa sin precio de compra.
    assert _inscripciones(fabrica, ene)[tarde]["pos"] == \
        _inscripciones(fabrica, ene)[mundo["reglas"]]["pos"]
    assert "ZQL" not in _inscripciones(fabrica, ene)[tarde]["pos"]
    with comun.sesion(fabrica) as db:
        fila = db.execute(text(
            "select optaba_premio from liga.inscripciones where jornada_id = :j "
            "and estrategia_id = :e"), {"j": ene, "e": tarde}).one()
        auditada = db.execute(text(
            "select count(*) from liga.auditoria where accion = 'cambios.entrar' "
            "and objeto = :o"), {"o": f"estrategia:{tarde}"}).scalar()
    assert fila.optaba_premio is False
    assert auditada == 1


def test_b_el_plazo_es_las_0900_de_nueva_york(fabrica, mercado, mundo) -> None:  # noqa: ANN001, F811
    uid = _dueno(fabrica, mundo["reglas"])
    a_tiempo = _tarde(fabrica, uid, "Justo a tiempo")
    tarde = _tarde(fabrica, uid, "Demasiado tarde")
    ene = _formada(fabrica, mercado, mundo)

    cambios.apuntar(uid, a_tiempo, fabrica=fabrica, ahora=BORDE_OK)
    fuera = cambios.apuntar(uid, tarde, fabrica=fabrica, ahora=PLAZO)

    assert _n_inscripciones(fabrica, ene, a_tiempo) == 1
    assert fuera is None                                  # no entra: irá a la siguiente
    assert _n_inscripciones(fabrica, ene, tarde) == 0
    # El barrido tampoco la mete pasada la hora, ni repite a la que ya entró.
    cambios.barrido(fabrica=fabrica, ahora=PLAZO)
    assert _n_inscripciones(fabrica, ene, a_tiempo) == 1
    assert _n_inscripciones(fabrica, ene, tarde) == 0


def test_c_creada_antes_del_corte_no_cambia_y_apuntar_es_idempotente(
        fabrica, mercado, mundo) -> None:  # noqa: ANN001, F811
    ene = _formada(fabrica, mercado, mundo)
    uid, eid = _dueno(fabrica, mundo["reglas"]), mundo["reglas"]
    antes = _inscripciones(fabrica, ene)[eid]["pos"]

    salida = cambios.apuntar(uid, eid, fabrica=fabrica, ahora=VENTANA)

    assert salida.estado == "jugando"
    assert _n_inscripciones(fabrica, ene, eid) == 1
    assert _inscripciones(fabrica, ene)[eid]["pos"] == antes


def test_d_editar_la_receta_en_la_ventana_rehace_y_volver_restaura(
        fabrica, mercado, mundo) -> None:  # noqa: ANN001, F811
    ene = _formada(fabrica, mercado, mundo)
    uid, eid = _dueno(fabrica, mundo["reglas"]), mundo["reglas"]
    original, formada = _inscripciones(fabrica, ene)[eid]["fila"].receta_id, \
        _inscripciones(fabrica, ene)[eid]["pos"]
    nueva = _receta_con(fabrica, eid, quitadas=[], n_empresas=3)

    cambios.reconstruir(uid, eid, nueva, fabrica=fabrica, ahora=VENTANA)

    rehecha = _inscripciones(fabrica, ene)[eid]
    assert rehecha["fila"].receta_id == nueva
    assert len(rehecha["pos"]) == 3 and rehecha["pos"] != formada

    receta = cambios.volver_a_la_formacion(uid, eid, fabrica=fabrica, ahora=VENTANA)

    assert receta["id"] == original
    assert _inscripciones(fabrica, ene)[eid]["pos"] == formada
    assert _inscripciones(fabrica, ene)[eid]["fila"].receta_id == original


def test_e_el_barrido_recoge_apuntadas_antes_del_despliegue_y_no_duplica(
        fabrica, mercado, mundo) -> None:  # noqa: ANN001, F811
    uid = _dueno(fabrica, mundo["reglas"])
    previa = _tarde(fabrica, uid, "Previa al despliegue")
    with comun.sesion(fabrica) as db:
        db.execute(text("update liga.estrategias set estado = 'apuntada' where id = :e"),
                   {"e": previa})
        db.commit()
    ene = _formada(fabrica, mercado, mundo)
    assert _n_inscripciones(fabrica, ene, previa) == 0

    cambios.barrido(fabrica=fabrica, ahora=VENTANA)
    cambios.barrido(fabrica=fabrica, ahora=VENTANA)

    assert _n_inscripciones(fabrica, ene, previa) == 1
    assert _inscripciones(fabrica, ene)[previa]["pos"] == \
        _inscripciones(fabrica, ene)[mundo["reglas"]]["pos"]


def test_f_doble_pulsacion_y_apuntar_tras_editar_no_duplican(
        fabrica, mercado, mundo) -> None:  # noqa: ANN001, F811
    uid = _dueno(fabrica, mundo["reglas"])
    tarde = _tarde(fabrica, uid)
    ene = _formada(fabrica, mercado, mundo)

    cambios.apuntar(uid, tarde, fabrica=fabrica, ahora=VENTANA)
    cambios.apuntar(uid, tarde, fabrica=fabrica, ahora=VENTANA)
    nueva = _receta_con(fabrica, tarde, quitadas=["ZQA"], n_empresas=5)
    cambios.reconstruir(uid, tarde, nueva, fabrica=fabrica, ahora=VENTANA)
    cambios.apuntar(uid, tarde, fabrica=fabrica, ahora=VENTANA)

    assert _n_inscripciones(fabrica, ene, tarde) == 1
    assert "ZQA" not in _inscripciones(fabrica, ene)[tarde]["pos"]


def test_g_apuntar_una_ajena_es_404(fabrica, mercado, mundo) -> None:  # noqa: ANN001, F811
    tarde = _tarde(fabrica, _dueno(fabrica, mundo["reglas"]))
    _formada(fabrica, mercado, mundo)

    with pytest.raises(HTTPException) as e:
        cambios.apuntar(str(_usuario_tarjeta(fabrica)), tarde, fabrica=fabrica, ahora=VENTANA)
    assert e.value.status_code == 404


def _usuario_tarjeta(fabrica) -> uuid.UUID:  # noqa: ANN001, F811
    with comun.sesion(fabrica) as db:
        uid = _usuario(db)
        db.commit()
    return uid


def test_h_entre_semana_apuntar_sigue_yendo_a_la_siguiente(
        fabrica, mercado, mundo) -> None:  # noqa: ANN001, F811
    uid = _dueno(fabrica, mundo["reglas"])
    tarde = _tarde(fabrica, uid)
    ene = _formada(fabrica, mercado, mundo)

    assert cambios.apuntar(uid, tarde, fabrica=fabrica, ahora=ABIERTA) is None
    assert _n_inscripciones(fabrica, ene, tarde) == 0


def test_i_sin_foto_no_entra_y_no_deja_nada_a_medias(
        fabrica, mercado, mundo) -> None:  # noqa: ANN001, F811
    uid = _dueno(fabrica, mundo["reglas"])
    tarde = _tarde(fabrica, uid)
    ene = _formada(fabrica, mercado, mundo)
    with comun.sesion(fabrica) as db:
        db.execute(text("update liga.jornadas set foto_id = null, scan_run_id = null "
                        "where id = :j"), {"j": ene})
        db.commit()

    with pytest.raises(HTTPException) as e:
        cambios.apuntar(uid, tarde, fabrica=fabrica, ahora=VENTANA)

    assert e.value.status_code == 422
    assert _n_inscripciones(fabrica, ene, tarde) == 0
    with comun.sesion(fabrica) as db:
        assert db.execute(text("select estado from liga.estrategias where id = :e"),
                          {"e": tarde}).scalar() == "borrador"


def test_j_sin_precio_base_la_empresa_se_salta_como_en_la_formacion(
        fabrica, mercado, mundo) -> None:  # noqa: ANN001, F811
    uid = _dueno(fabrica, mundo["reglas"])
    tarde = _tarde(fabrica, uid)
    ene = _formada(fabrica, mercado, mundo)

    cambios.apuntar(uid, tarde, fabrica=fabrica, ahora=VENTANA)

    pos = _inscripciones(fabrica, ene)[tarde]["pos"]
    assert "ZQL" not in pos and len(pos) == 5


def test_k_el_cierre_puntua_la_entrada_tardia(fabrica, mercado, mundo) -> None:  # noqa: ANN001, F811
    uid = _dueno(fabrica, mundo["reglas"])
    tarde = _tarde(fabrica, uid)
    ene = _formada(fabrica, mercado, mundo)
    cambios.apuntar(uid, tarde, fabrica=fabrica, ahora=VENTANA)

    _cerrar_mes(fabrica, mercado, ene)

    assert _cuenta(fabrica, "select count(*) from liga.resultados r "
                            "join liga.inscripciones i on i.id = r.inscripcion_id "
                            "where i.jornada_id = :j and i.estrategia_id = :e",
                   j=ene, e=tarde) == 1


def test_hasta_que_se_forme_apuntar_queda_apuntada_y_el_barrido_la_recoge(
        fabrica, mercado, mundo) -> None:  # noqa: ANN001, F811
    """Req. 4: con la jornada aún programada tras el corte, apuntar no entra al momento;
    queda apuntada, la formación la omite (su receta es posterior al corte) y el barrido
    la mete ya formada."""
    from app.liga.procesos import foto

    ene = mundo["enero"]
    _dar_por_jugadas_las_anteriores(fabrica, ene)
    foto.ejecutar(ene, fabrica=fabrica)
    uid = _dueno(fabrica, mundo["reglas"])
    tarde = _tarde(fabrica, uid)
    with comun.sesion(fabrica) as db:
        db.execute(text("update liga.estrategias set estado = 'apuntada' where id = :e"),
                   {"e": tarde})
        db.commit()

    formando = CORTE_ENERO + _delta_minutos(5)
    with comun.sesion(fabrica) as db:
        assert cambios.apuntar(uid, tarde, fabrica=fabrica, ahora=formando) is None

    _formar_mes(fabrica, mercado, ene, ENERO)
    assert _n_inscripciones(fabrica, ene, tarde) == 0

    cambios.barrido(fabrica=fabrica, ahora=VENTANA)
    assert _n_inscripciones(fabrica, ene, tarde) == 1
    assert _inscripciones(fabrica, ene)[tarde]["pos"] == \
        _inscripciones(fabrica, ene)[mundo["reglas"]]["pos"]
    assert date(2027, 1, 4)  # el plazo es el día de inicio, lunes


def _delta_minutos(minutos: int):  # noqa: ANN202
    from datetime import timedelta

    return timedelta(minutes=minutos)


def _reloj_dos_tiempos(antes: datetime, despues: datetime):  # noqa: ANN202
    """Reloj inyectable: devuelve `antes` antes del bloqueo y `despues` al volver a leerlo."""
    tiempos = iter([antes, despues])
    ultimo = despues

    def leer() -> datetime:
        nonlocal ultimo
        try:
            ultimo = next(tiempos)
        except StopIteration:
            pass
        return ultimo

    return leer


def _tarde_con_receta(fabrica, uid, nombre, *, reglas=None, excluidas=None,  # noqa: ANN001, F811, ANN202
                      pregunta=None, peso_pregunta=0, n_empresas=5, max_por_sector=2,
                      cada_dia_1="revisar", estado="borrador", creada="2027-01-01"):
    import json

    with comun.sesion(fabrica) as db:
        eid = db.execute(text(
            "insert into liga.estrategias (dueno_id, nombre, forma, dibujo, color1, color2, "
            "cada_dia_1, estado) values (:u, :n, 'escudo', 'liso', '#0B6E68', '#FFFFFF', "
            ":c, :s) returning id"),
            {"u": uid, "n": nombre, "c": cada_dia_1, "s": estado}).scalar()
        rid = db.execute(text(
            "insert into liga.recetas (estrategia_id, reglas, excluidas, catalogo_version, "
            "pregunta, peso_negocio, peso_precio, peso_deuda, peso_pronto, peso_pregunta, "
            "n_empresas, reparto, max_por_sector, creada) values (:e, cast(:reg as jsonb), :ex, "
            "1, :p, 30, 20, 20, 0, :pp, :n, 'igual', :m, :cr) returning id"),
            {"e": eid, "reg": json.dumps(reglas or [{"clave": "sin_tabaco", "params": {}}]),
             "ex": list(excluidas or []), "p": pregunta, "pp": peso_pregunta,
             "n": n_empresas, "m": max_por_sector, "cr": creada}).scalar()
        db.execute(text("update liga.estrategias set receta_id = :r where id = :e"),
                   {"r": rid, "e": eid})
        db.commit()
    return eid, rid


# --- Punto 1: reloj fresco tras adquirir el bloqueo ---------------------------------------------


def test_p1_reloj_cruza_plazo_tras_bloqueo_no_entra_ni_rehace(
        fabrica, mercado, mundo) -> None:  # noqa: ANN001, F811
    uid = _dueno(fabrica, mundo["reglas"])
    tarde = _tarde(fabrica, uid, "Reloj tarde")
    tarde_ok = _tarde(fabrica, uid, "Reloj ok")
    ene = _formada(fabrica, mercado, mundo)

    assert cambios.apuntar(uid, tarde, fabrica=fabrica,
                           ahora=_reloj_dos_tiempos(BORDE_OK, PLAZO)) is None
    assert _n_inscripciones(fabrica, ene, tarde) == 0
    with comun.sesion(fabrica) as db:
        assert db.execute(text("select estado from liga.estrategias where id = :e"),
                          {"e": tarde}).scalar() == "borrador"
    assert _cuenta(fabrica, "select count(*) from liga.auditoria "
                            "where accion = 'cambios.entrar' and objeto = :o",
                   o=f"estrategia:{tarde}") == 0

    salida_ok = cambios.apuntar(uid, tarde_ok, fabrica=fabrica,
                                ahora=_reloj_dos_tiempos(BORDE_OK, BORDE_OK))
    assert salida_ok is not None and salida_ok.estado == "jugando"
    assert _n_inscripciones(fabrica, ene, tarde_ok) == 1

    # Reconstruir también relee el reloj tras bloquear la jornada.
    eid = mundo["reglas"]
    antes = _inscripciones(fabrica, ene)[eid]
    nueva = _receta_con(fabrica, eid, quitadas=[], n_empresas=3)
    with pytest.raises(HTTPException) as exc:
        cambios.reconstruir(uid, eid, nueva, fabrica=fabrica,
                            ahora=_reloj_dos_tiempos(BORDE_OK, PLAZO))
    assert exc.value.status_code == 409
    despues = _inscripciones(fabrica, ene)[eid]
    assert despues["fila"].receta_id == antes["fila"].receta_id
    assert despues["pos"] == antes["pos"]
    assert _cuenta(fabrica, "select count(*) from liga.auditoria "
                            "where accion = 'cambios.editar' and objeto = :o",
                   o=f"estrategia:{eid}") == 0


def test_p1_barrido_no_mete_si_el_reloj_cruza_plazo_al_bloquear(
        fabrica, mercado, mundo) -> None:  # noqa: ANN001, F811
    uid = _dueno(fabrica, mundo["reglas"])
    previa, _ = _tarde_con_receta(fabrica, uid, "Barrido plazo", estado="apuntada")
    ene = _formada(fabrica, mercado, mundo)

    cambios.barrido(fabrica=fabrica, ahora=_reloj_dos_tiempos(BORDE_OK, PLAZO))
    assert _n_inscripciones(fabrica, ene, previa) == 0


# --- Punto 2: estado comprobado bajo bloqueo ----------------------------------------------------


def test_p2_barrido_no_mete_si_pasa_a_borrador_o_oculta_antes_del_bloqueo(
        fabrica, mercado, mundo, monkeypatch) -> None:  # noqa: ANN001, F811
    uid = _dueno(fabrica, mundo["reglas"])
    en_borrador, _ = _tarde_con_receta(fabrica, uid, "Vuelve a borrador", estado="apuntada")
    oculta, _ = _tarde_con_receta(fabrica, uid, "Se oculta", estado="apuntada")
    ene = _formada(fabrica, mercado, mundo)
    original_bloqueo = cambios.jornada_bloqueada

    def cambiar_antes_de_bloquear(db, jornada_id):  # noqa: ANN001, ANN202
        with comun.sesion(fabrica) as otra:
            otra.execute(text("update liga.estrategias set estado = 'borrador' where id = :e"),
                         {"e": en_borrador})
            otra.execute(text("update liga.estrategias set oculta = true where id = :e"),
                         {"e": oculta})
            otra.commit()
        return original_bloqueo(db, jornada_id)

    monkeypatch.setattr(cambios, "jornada_bloqueada", cambiar_antes_de_bloquear)
    res = cambios.barrido(fabrica=fabrica, ahora=VENTANA)
    assert res["entradas"] == []
    assert _n_inscripciones(fabrica, ene, en_borrador) == 0
    assert _n_inscripciones(fabrica, ene, oculta) == 0
    with comun.sesion(fabrica) as db:
        assert db.execute(text("select estado from liga.estrategias where id = :e"),
                          {"e": en_borrador}).scalar() == "borrador"
        assert db.execute(text("select estado from liga.estrategias where id = :e"),
                          {"e": oculta}).scalar() == "apuntada"


def test_p2_apuntar_no_mete_si_se_retira_antes_del_bloqueo(
        fabrica, mercado, mundo, monkeypatch) -> None:  # noqa: ANN001, F811
    uid = _dueno(fabrica, mundo["reglas"])
    tarde = _tarde(fabrica, uid, "Retirada en vuelo")
    ene = _formada(fabrica, mercado, mundo)
    original_bloqueo = cambios.jornada_bloqueada

    def retirar_antes_de_bloquear(db, jornada_id):  # noqa: ANN001, ANN202
        with comun.sesion(fabrica) as otra:
            otra.execute(text("update liga.estrategias set estado = 'retirada' where id = :e"),
                         {"e": tarde})
            otra.commit()
        return original_bloqueo(db, jornada_id)

    monkeypatch.setattr(cambios, "jornada_bloqueada", retirar_antes_de_bloquear)
    assert cambios.apuntar(uid, tarde, fabrica=fabrica, ahora=VENTANA) is None
    assert _n_inscripciones(fabrica, ene, tarde) == 0
    with comun.sesion(fabrica) as db:
        assert db.execute(text("select estado from liga.estrategias where id = :e"),
                          {"e": tarde}).scalar() == "retirada"


# --- Punto 4: caché de preguntas y pregunta acorde a la receta final ----------------------------


def test_p4_mantener_nueva_con_pregunta_sin_cache_iguala_formacion(
        fabrica, mercado, mundo) -> None:  # noqa: ANN001, F811
    uid = _dueno(fabrica, mundo["reglas"])
    pregunta = "¿Tiene cuota creciente sin cache?"
    antes, _ = _tarde_con_receta(
        fabrica, uid, "Mantener antes", pregunta=pregunta, peso_pregunta=30,
        cada_dia_1="mantener", estado="apuntada", creada="2026-12-01")
    tarde, _ = _tarde_con_receta(
        fabrica, uid, "Mantener tarde", pregunta=pregunta, peso_pregunta=30,
        cada_dia_1="mantener", estado="borrador", creada="2027-01-01")
    ene = _formada(fabrica, mercado, mundo)

    cambios.apuntar(uid, tarde, fabrica=fabrica, ahora=VENTANA)

    ins = _inscripciones(fabrica, ene)
    assert ins[tarde]["pos"] == ins[antes]["pos"]
    assert ins[tarde]["fila"].n_pasan == ins[antes]["fila"].n_pasan
    assert ins[tarde]["fila"].estado == ins[antes]["fila"].estado
    with comun.sesion(fabrica) as db:
        deg = lambda e: list(db.execute(text(  # noqa: E731
            "select d.motivo from liga.formaciones_degradadas d "
            "join liga.inscripciones i on i.id = d.inscripcion_id "
            "where i.jornada_id = :j and i.estrategia_id = :e order by d.motivo"),
            {"j": ene, "e": e}).scalars())
        assert deg(tarde) == deg(antes) == ["sin_ia"]


def test_p4_entrar_tarde_repregunta_si_la_receta_cambia_en_vuelo(
        fabrica, mercado, mundo, monkeypatch) -> None:  # noqa: ANN001, F811
    uid = _dueno(fabrica, mundo["reglas"])
    tarde, _ = _tarde_con_receta(
        fabrica, uid, "Cambia pregunta", pregunta="¿Pregunta A?", peso_pregunta=30,
        cada_dia_1="revisar", estado="borrador")
    ene = _formada(fabrica, mercado, mundo)
    preguntas_vistas: list[str] = []

    def falso_motivo(fab, ctx, fila, receta, *, tiene_anterior=False):  # noqa: ANN001, ANN202
        preguntas_vistas.append(receta.pregunta)
        if len(preguntas_vistas) == 1:
            with comun.sesion(fab) as db:
                rid2 = db.execute(text(
                    "insert into liga.recetas (estrategia_id, reglas, catalogo_version, pregunta, "
                    "peso_negocio, peso_precio, peso_deuda, peso_pronto, peso_pregunta, "
                    "n_empresas, reparto, max_por_sector, creada) values (:e, "
                    "'[{\"clave\": \"sin_tabaco\", \"params\": {}}]', 1, '¿Pregunta B?', "
                    "30, 20, 20, 0, 30, 5, 'igual', 2, '2027-01-02') returning id"),
                    {"e": tarde}).scalar()
                db.execute(text("update liga.estrategias set receta_id = :r where id = :e"),
                           {"r": rid2, "e": tarde})
                db.commit()
            return "sin_ia"
        return "tiempo"

    monkeypatch.setattr(cambios, "_motivo_preguntas", falso_motivo)
    cambios.apuntar(uid, tarde, fabrica=fabrica, ahora=VENTANA)

    assert preguntas_vistas == ["¿Pregunta A?", "¿Pregunta B?"]
    with comun.sesion(fabrica) as db:
        motivo = db.execute(text(
            "select d.motivo from liga.formaciones_degradadas d "
            "join liga.inscripciones i on i.id = d.inscripcion_id "
            "where i.jornada_id = :j and i.estrategia_id = :e"),
            {"j": ene, "e": tarde}).scalar()
    assert motivo == "tiempo"


# --- Punto 5: paridad exacta (excluidas, tope de sector, sin precio base) -----------------------


def test_p5_paridad_con_excluidas_tope_sector_y_sin_precio_base(
        fabrica, mercado, mundo) -> None:  # noqa: ANN001, F811
    uid = _dueno(fabrica, mundo["reglas"])
    reglas = [{"clave": "sin_tabaco", "params": {}}]
    antes, _ = _tarde_con_receta(
        fabrica, uid, "Paridad antes", reglas=reglas, excluidas=["ZQA"],
        n_empresas=5, max_por_sector=1, estado="apuntada", creada="2026-12-01")
    tarde, _ = _tarde_con_receta(
        fabrica, uid, "Paridad tarde", reglas=reglas, excluidas=["ZQA"],
        n_empresas=5, max_por_sector=1, estado="borrador", creada="2027-01-01")
    ene = _formada(fabrica, mercado, mundo)

    cambios.apuntar(uid, tarde, fabrica=fabrica, ahora=VENTANA)

    ins = _inscripciones(fabrica, ene)
    assert ins[tarde]["pos"] == ins[antes]["pos"]
    assert ins[tarde]["fila"].n_pasan == ins[antes]["fila"].n_pasan
    assert ins[tarde]["fila"].estado == ins[antes]["fila"].estado == "formada"
    pos = ins[tarde]["pos"]
    # ZQL sin precio base, ZQA excluida, ZQC/ZQE/ZQG cortadas por tope de sector 1.
    assert "ZQL" not in pos and "ZQA" not in pos
    assert set(pos) == {"ZQB", "ZQD", "ZQF", "ZQH", "ZQI"}


# --- Punto 6: etapas posteriores (serie diaria, liga privada, premio, avisos) -------------------


def test_p6_etapas_posteriores_diario_liga_premio_y_avisos(
        fabrica, mercado, mundo) -> None:  # noqa: ANN001, F811
    from app.liga.procesos import diario

    # Usuario nuevo sin estrategias previas: su entrada tardía debe optar al premio.
    nuevo_uid = _usuario_tarjeta(fabrica)
    tarde1, _ = _tarde_con_receta(fabrica, nuevo_uid, "Primera tardía")
    tarde2, _ = _tarde_con_receta(fabrica, nuevo_uid, "Segunda tardía")
    # Usuario existente con estrategia ya formada: no debe duplicar aviso cartera_lista.
    dueno_existente = _dueno(fabrica, mundo["reglas"])
    tarde_dup, _ = _tarde_con_receta(fabrica, dueno_existente, "Extra del existente")
    ene = _formada(fabrica, mercado, mundo)

    # Liga privada con la estrategia tardía antes de cerrar (el trigger ya metió al dueño).
    with comun.sesion(fabrica) as db:
        lid = db.execute(text(
            "insert into liga.ligas_privadas (dueno_id, nombre, codigo) "
            "values (:u, 'Liga Test', 'ABCD2345') returning id"), {"u": nuevo_uid}).scalar()
        db.execute(text(
            "update liga.miembros_liga set estrategia_id = :e "
            "where liga_id = :l and usuario_id = :u"),
            {"l": lid, "u": nuevo_uid, "e": tarde1})
        db.commit()

    cambios.apuntar(str(nuevo_uid), tarde1, fabrica=fabrica, ahora=VENTANA)
    cambios.apuntar(str(nuevo_uid), tarde2, fabrica=fabrica, ahora=VENTANA)
    cambios.apuntar(dueno_existente, tarde_dup, fabrica=fabrica, ahora=VENTANA)

    # Premio: la primera opta, la segunda no.
    with comun.sesion(fabrica) as db:
        filas = dict(db.execute(text(
            "select i.estrategia_id, i.optaba_premio from liga.inscripciones i "
            "where i.jornada_id = :j and i.estrategia_id = any(:ids)"),
            {"j": ene, "ids": [tarde1, tarde2]}).all())
        assert filas[tarde1] is True and filas[tarde2] is False
        # Avisos: nuevo usuario recibe cartera_lista una vez; el existente no recibe duplicado.
        n_nuevo = db.execute(text(
            "select count(*) from liga.avisos where usuario_id = :u and tipo = 'cartera_lista' "
            "and datos->>'jornada_id' = :j"), {"u": nuevo_uid, "j": str(ene)}).scalar()
        n_existente = db.execute(text(
            "select count(*) from liga.avisos where usuario_id = :u and tipo = 'cartera_lista' "
            "and datos->>'jornada_id' = :j"), {"u": dueno_existente, "j": str(ene)}).scalar()
        assert n_nuevo == 1
        assert n_existente == 1

    # Serie diaria y cierre incluyen la entrada tardía.
    mercado.hasta = date(2027, 1, 8)
    with comun.sesion(fabrica) as db:
        j = db.get(cambios.Jornada, ene)
        from app import precios
        precios.al_dia(db, dict.fromkeys(
            sorted(set(_inscripciones(fabrica, ene)[tarde1]["pos"]) | {"SPY"}), j.dia_base))
        calc = diario.calcular(db, j, date(2027, 1, 8))
        ids_diario = {f["estrategia_id"] for f in calc["filas"]}
        assert tarde1 in ids_diario and tarde2 in ids_diario
        # La liga privada sigue apuntando a tarde1 y tiene su inscripción en la jornada.
        assert db.execute(text(
            "select count(*) from liga.miembros_liga m join liga.inscripciones i "
            "on i.estrategia_id = m.estrategia_id where m.liga_id = :l and i.jornada_id = :j"),
            {"l": lid, "j": ene}).scalar() == 1

    _cerrar_mes(fabrica, mercado, ene)
    assert _cuenta(fabrica, "select count(*) from liga.resultados r "
                            "join liga.inscripciones i on i.id = r.inscripcion_id "
                            "where i.jornada_id = :j and i.estrategia_id = :e",
                   j=ene, e=tarde1) == 1



def test_apuntar_un_borrador_ya_inscrito_sigue_la_via_normal(
        fabrica, mercado, mundo) -> None:  # noqa: ANN001, F811
    """Ya dentro de la jornada pero en borrador: None, para que la ruta la deje apuntada."""
    uid = _dueno(fabrica, mundo["reglas"])
    tarde = _tarde(fabrica, uid, "Borrador inscrito")
    ene = _formada(fabrica, mercado, mundo)
    assert cambios.apuntar(uid, tarde, fabrica=fabrica, ahora=VENTANA).estado == "jugando"
    with comun.sesion(fabrica) as db:
        db.execute(text("update liga.estrategias set estado = 'borrador' where id = :e"),
                   {"e": tarde})
        db.commit()
    assert cambios.apuntar(uid, tarde, fabrica=fabrica, ahora=VENTANA) is None
    assert _n_inscripciones(fabrica, ene, tarde) == 1
