"""Avisos guardados, lectura por cuenta, caducidad y zona horaria."""
from datetime import UTC, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import text
from test_premio_edad import URL, api  # noqa: F401
from test_procesos_integracion import _estrategia, fabrica  # noqa: F401

from app import push
from app.liga import avisos, resumenes


@pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")
def test_lista_y_marcar_leidos(request):
    cliente, cab, usuario, cx, _ = request.getfixturevalue("api")
    a, b = usuario(), usuario()
    cx.execute("""
        insert into liga.avisos (usuario_id, tipo, datos, caduca) values
        (%s, 'cartera_lista', '{"jornada_id": 1}', now() + interval '1 day'),
        (%s, 'empieza', '{}', now() - interval '1 hour'),
        (%s, 'cartera_lista', '{}', now() + interval '1 day')
    """, (a, a, b))
    respuesta = cliente.get("/liga/avisos/lista", headers=cab(a))
    assert respuesta.status_code == 200
    datos = respuesta.json()
    assert datos["sin_leer"] == 1
    assert len(datos["avisos"]) == 1
    assert datos["avisos"][0]["tipo"] == "cartera_lista"
    assert datos["avisos"][0]["datos"] == {"jornada_id": 1}
    assert datos["avisos"][0]["leido"] is False
    respuesta = cliente.post("/liga/avisos/leidos", headers=cab(a))
    assert respuesta.status_code == 200
    assert respuesta.json()["sin_leer"] == 0
    assert respuesta.json()["avisos"][0]["leido"] is True
    respuesta = cliente.get("/liga/avisos/lista", headers=cab(b))
    assert respuesta.status_code == 200
    assert respuesta.json()["sin_leer"] == 1
    assert cliente.get("/liga/avisos/lista").status_code == 401
    assert cliente.post("/liga/avisos/leidos").status_code == 401


@pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")
def test_zona_horaria(request):
    cliente, cab, usuario, cx, _ = request.getfixturevalue("api")
    uid = usuario()
    respuesta = cliente.put("/liga/yo/zona-horaria", headers=cab(uid),
                            json={"zona": "America/Mexico_City"})
    assert respuesta.status_code == 200
    assert respuesta.json() == {"zona": "America/Mexico_City"}
    fila = cx.execute("select zona_horaria from liga.perfiles_privados where id = %s",
                      (uid,)).fetchone()
    assert fila[0] == "America/Mexico_City"
    respuesta = cliente.put("/liga/yo/zona-horaria", headers=cab(uid),
                            json={"zona": "Marte/Base"})
    assert respuesta.status_code == 422


@pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")
def test_el_resumen_de_cierre_se_guarda_una_vez_por_cuenta_y_jornada(request, monkeypatch):
    _, _, usuario, _, _ = request.getfixturevalue("api")
    uid = usuario()
    crear_fabrica = request.getfixturevalue("fabrica")
    with crear_fabrica() as db:
        temporada = db.execute(text("insert into liga.temporadas (nombre, n_jornadas, cuenta) "
                                    "values ('Resumen', 12, false) returning id")).scalar_one()
        jornada = db.execute(text("""
            insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, dia_fin,
                                       cierre_inscripcion)
            values (:t, 1, '2030-01-31', '2030-02-01', '2030-02-28', '2030-01-31')
            returning id
        """), {"t": temporada}).scalar_one()
        estrategia = _estrategia(db, uid, "Resumen")
        receta = db.execute(text("select receta_id from liga.estrategias where id = :e"),
                            {"e": estrategia}).scalar_one()
        db.execute(text("""
            insert into liga.inscripciones (jornada_id, estrategia_id, receta_id, estado)
            values (:j, :e, :r, 'formada')
        """), {"j": jornada, "e": estrategia, "r": receta})
        monkeypatch.setattr(resumenes, "contenido", lambda db, u, tipo, j: {
            "numero": 1, "total": 52, "estrategia": "Resumen", "rentabilidad": Decimal("1.5"),
            "sp": Decimal("0.9"), "puesto_general": 2, "provisional": False,
            "estrategia_id": str(estrategia)})
        assert resumenes.guardar_avisos(db, "mensual", jornada) == 1
        assert resumenes.guardar_avisos(db, "mensual", jornada) == 0
        filas = db.execute(text("""
            select tipo, datos->>'puesto_general' as puesto, datos->>'total' as total,
                   datos->>'estrategia_id' as estrategia_id,
                   caduca from liga.avisos where usuario_id = cast(:u as uuid)
        """), {"u": uid}).all()
        assert len(filas) == 1
        fila = filas[0]
        assert fila.tipo == "resumen_cierre"
        assert fila.puesto == "2"
        assert fila.total == "52"
        assert fila.estrategia_id == str(estrategia)
        assert fila.caduca == datetime(2030, 3, 1, 17, 30,
                                      tzinfo=ZoneInfo("America/New_York"))


@pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")
def test_cartera_lista_guarda_cierra_en_datos(request, monkeypatch):
    _, _, usuario, _, _ = request.getfixturevalue("api")
    crear_fabrica = request.getfixturevalue("fabrica")
    monkeypatch.setattr(push, "enviar", lambda *a: "error")
    cierra = datetime(2026, 12, 28, 14, 0, tzinfo=UTC)
    uid = usuario()
    datos = {"jornada_id": 14}
    with crear_fabrica() as db:
        avisos.avisar(db, uid, "cartera_lista", cierra=cierra, caduca=cierra, datos=datos)
    assert datos == {"jornada_id": 14}
    with crear_fabrica() as db:
        fila = db.execute(text("""
            select datos from liga.avisos where usuario_id = cast(:u as uuid)
        """), {"u": uid}).one()
    assert fila[0]["cierra"] == cierra.isoformat()
    assert fila[0]["jornada_id"] == 14


@pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")
def test_cartera_lista_con_cambios_guarda_cierra_sin_tocar_el_dict(request, monkeypatch):
    _, _, usuario, _, _ = request.getfixturevalue("api")
    crear_fabrica = request.getfixturevalue("fabrica")
    monkeypatch.setattr(push, "enviar", lambda *a: "error")
    cierra = datetime(2026, 12, 28, 14, 0, tzinfo=UTC)
    uid = usuario()
    datos = {"jornada_id": 14, "entran": ["XOM"], "salen": ["AAPL"]}
    with crear_fabrica() as db:
        avisos.avisar(db, uid, "cartera_lista", cierra=cierra, caduca=cierra, datos=datos,
                      clave="cartera_lista_cambios", entran="XOM", salen="AAPL")
    assert datos == {"jornada_id": 14, "entran": ["XOM"], "salen": ["AAPL"]}
    with crear_fabrica() as db:
        fila = db.execute(text("""
            select datos from liga.avisos where usuario_id = cast(:u as uuid)
        """), {"u": uid}).one()
    assert fila[0]["cierra"] == cierra.isoformat()
    assert fila[0]["entran"] == ["XOM"]
    assert fila[0]["salen"] == ["AAPL"]


@pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")
def test_cambios_cierran_no_guarda_cierra_para_apps_instaladas(request, monkeypatch):
    _, _, usuario, _, _ = request.getfixturevalue("api")
    crear_fabrica = request.getfixturevalue("fabrica")
    monkeypatch.setattr(push, "enviar", lambda *a: "error")
    cierra = datetime(2026, 12, 28, 14, 0, tzinfo=UTC)
    uid = usuario()
    with crear_fabrica() as db:
        avisos.avisar(db, uid, "cambios_cierran", cierra=cierra, caduca=cierra,
                      datos={"jornada_id": 14})
    with crear_fabrica() as db:
        fila = db.execute(text("""
            select datos, caduca from liga.avisos where usuario_id = cast(:u as uuid)
        """), {"u": uid}).one()
    assert fila[0] == {"jornada_id": 14}
    assert fila[1] == cierra


@pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")
def test_avisar_no_sobrescribe_un_cierra_ya_presente(request, monkeypatch):
    _, _, usuario, _, _ = request.getfixturevalue("api")
    crear_fabrica = request.getfixturevalue("fabrica")
    monkeypatch.setattr(push, "enviar", lambda *a: "error")
    cierra = datetime(2026, 12, 28, 14, 0, tzinfo=UTC)
    uid = usuario()
    with crear_fabrica() as db:
        avisos.avisar(db, uid, "cartera_lista", cierra=cierra, caduca=cierra,
                      datos={"jornada_id": 14, "cierra": "2030-01-01T00:00:00+00:00"})
    with crear_fabrica() as db:
        fila = db.execute(text("""
            select datos from liga.avisos where usuario_id = cast(:u as uuid)
        """), {"u": uid}).one()
    assert fila[0]["cierra"] == "2030-01-01T00:00:00+00:00"


def _guardar_con_contenido(request, monkeypatch, contenido):
    _, _, usuario, _, _ = request.getfixturevalue("api")
    uid = usuario()
    crear_fabrica = request.getfixturevalue("fabrica")
    monkeypatch.setattr(push, "enviar", lambda *a: "error")
    with crear_fabrica() as db:
        temporada = db.execute(text("insert into liga.temporadas (nombre, n_jornadas, cuenta) "
                                    "values ('Hitos', 12, false) returning id")).scalar_one()
        jornada = db.execute(text("""
            insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, dia_fin,
                                       cierre_inscripcion)
            values (:t, 1, '2030-01-31', '2030-02-01', '2030-02-28', '2030-01-31')
            returning id
        """), {"t": temporada}).scalar_one()
        estrategia = _estrategia(db, uid, "Hitos")
        receta = db.execute(text("select receta_id from liga.estrategias where id = :e"),
                            {"e": estrategia}).scalar_one()
        db.execute(text("""
            insert into liga.inscripciones (jornada_id, estrategia_id, receta_id, estado)
            values (:j, :e, :r, 'formada')
        """), {"j": jornada, "e": estrategia, "r": receta})
        contenido = {**contenido, "estrategia_id": str(estrategia)}
        monkeypatch.setattr(resumenes, "contenido", lambda db_, u, tipo, j: contenido)
        assert resumenes.guardar_avisos(db, "mensual", jornada) == 1
    with crear_fabrica() as db:
        return db.execute(text("""
            select tipo, datos,
                   (select e.id::text from liga.estrategias e
                     where e.dueno_id = cast(:u as uuid) order by e.creada desc limit 1)
                     as estrategia_semilla
            from liga.avisos where usuario_id = cast(:u as uuid)
        """), {"u": uid}).one()


@pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")
def test_primer_resultado_guarda_nombre_y_conserva_estrategia(request, monkeypatch):
    fila = _guardar_con_contenido(request, monkeypatch, {
        "numero": 1, "total": 12, "estrategia": "Foso de calidad",
        "rentabilidad": Decimal("1.50"), "sp": Decimal("0.90"), "puesto_general": 3,
        "provisional": False, "hito": "primer_resultado", "hito_datos": {}})
    assert fila.tipo == "primer_resultado"
    assert fila.datos["estrategia"] == "Foso de calidad"
    assert fila.datos["nombre"] == "Foso de calidad"
    assert fila.datos["estrategia_id"] == fila.estrategia_semilla


@pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")
def test_informe_guarda_nombre(request, monkeypatch):
    fila = _guardar_con_contenido(request, monkeypatch, {
        "numero": 13, "total": 52, "estrategia": "Foso de calidad",
        "rentabilidad": Decimal("1.50"), "sp": Decimal("0.90"), "puesto_general": 3,
        "provisional": False, "hito": "informe_tres_meses",
        "hito_datos": {"total": 5.0, "total_sp": 1.0, "jornadas": 13,
                       "por_encima": 8, "mejor": 1.0, "peor": -1.0}})
    assert fila.tipo == "informe_tres_meses"
    assert fila.datos["estrategia_id"] == fila.estrategia_semilla
    assert fila.datos["nombre"] == "Foso de calidad"
    assert fila.datos["estrategia"] == "Foso de calidad"


@pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")
def test_hito_sin_estrategia_no_falla_ni_inventa_nombre(request, monkeypatch):
    fila = _guardar_con_contenido(request, monkeypatch, {
        "numero": 1, "total": 12, "estrategia": None,
        "rentabilidad": Decimal("1.50"), "sp": Decimal("0.90"), "puesto_general": 3,
        "provisional": False, "hito": "primer_resultado", "hito_datos": {}})
    assert fila.tipo == "primer_resultado"
    assert fila.datos["estrategia"] is None
    assert "nombre" not in fila.datos


@pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")
def test_avisar_guarda_aunque_el_push_falle(request, monkeypatch):
    _, _, usuario, _, _ = request.getfixturevalue("api")
    uid = usuario()
    crear_fabrica = request.getfixturevalue("fabrica")
    with crear_fabrica() as db:
        db.execute(text("""
            insert into liga.suscripciones_push (usuario_id, endpoint, p256dh, auth)
            values (cast(:u as uuid), 'https://fcm.googleapis.com/fcm/send/x', 'p', 'a')
        """), {"u": uid})
        monkeypatch.setattr(push, "enviar", lambda *a: "error")
        cierra = datetime(2030, 2, 1, 14, 0, tzinfo=UTC)
        avisos.avisar(db, uid, "cartera_lista", cierra=cierra, caduca=cierra,
                      datos={"jornada_id": 9})
        cantidad = db.execute(text("""
            select count(*) from liga.avisos
            where usuario_id = cast(:u as uuid) and tipo = 'cartera_lista'
        """), {"u": uid}).scalar_one()
        assert cantidad == 1
