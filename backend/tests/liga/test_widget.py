"""Widget de la app: sus estrategias en la jornada en juego, la ventana y la cuenta sin estrategias.
La lógica se prueba sobre la sesión del mundo de pruebas (su transacción no es visible desde la
API), fijando el dueño como lo haría Supabase con `request.jwt.claims`."""
import json
from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import text
from test_premio_edad import URL, api  # noqa: F401
from test_procesos_integracion import (
    ENERO,
    _dueno,
    _formar_mes,
    fabrica,  # noqa: F401
    mercado,  # noqa: F401
    mundo,  # noqa: F401
)

from app.liga import widget
from app.liga.procesos import comun, diario

sin_bd = pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")


def _como(db, uid: str) -> None:  # noqa: ANN001
    db.execute(text("select set_config('request.jwt.claims', :c, true)"),
               {"c": json.dumps({"sub": uid, "role": "authenticated"})})


@sin_bd
def test_widget_muestra_mis_estrategias_en_juego(
    fabrica, mercado, mundo, monkeypatch,  # noqa: ANN001, F811
) -> None:
    dueno = _dueno(fabrica, mundo["reglas"])
    _formar_mes(fabrica, mercado, mundo["enero"], ENERO)
    with comun.sesion(fabrica) as db:
        ids = [str(i) for (i,) in db.execute(
            text("select id from liga.inscripciones where jornada_id = :j"),
            {"j": mundo["enero"]},
        ).all()]
    # La foto del día no depende del mercado de prueba: se fija con las inscripciones formadas.
    foto = {"dia": date(2027, 1, 4), "sp": Decimal("1.2"),
            "por_inscripcion": {i: {"rentabilidad": 2.5, "puntos": 1} for i in ids}}
    monkeypatch.setattr(diario, "vivo", lambda jornada_id, *a, **kw: foto)

    with comun.sesion(fabrica) as db:
        _como(db, dueno)
        datos = widget.widget(db).model_dump(mode="json")
    assert datos["version"] == 1
    assert datos["dato_del"] == "2027-01-04"
    assert datos["sp_semana"] is not None
    nombres = [e["nombre"] for e in datos["estrategias"]]
    assert "Solo notas" in nombres
    assert len(datos["estrategias"]) <= widget.MAX_ESTRATEGIAS
    assert all(e["puesto"] is not None for e in datos["estrategias"])
    assert set(datos["ventana"]) == {"abierta", "cierra_en"}


@sin_bd
def test_cuenta_sin_estrategias_recibe_lista_vacia_y_sin_sesion_401(request):  # noqa: ANN001
    cliente, cab, usuario, _cx, _ = request.getfixturevalue("api")
    datos = cliente.get("/liga/yo/widget", headers=cab(usuario())).json()
    assert datos["estrategias"] == []
    assert cliente.get("/liga/yo/widget").status_code == 401
