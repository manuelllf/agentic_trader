"""Avisos a la app nativa por Expo: canal por tipo, preferencias de la cuenta y bajas de Expo.
Contra Postgres real (las mismas fixtures que la batería de procesos); Expo se simula."""
import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy import text
from test_procesos_integracion import fabrica, mercado, mundo  # noqa: F401

from app.liga import avisos, expo_push
from app.liga.procesos import comun

CIERRA = datetime(2027, 1, 4, 14, 0, tzinfo=UTC)


@pytest.fixture
def expo(monkeypatch):  # noqa: ANN001, ANN201
    """Captura los mensajes que irían a Expo y decide qué tokens da de baja."""
    estado = {"mensajes": [], "bajas": []}

    def falso(mensajes):  # noqa: ANN001, ANN202
        estado["mensajes"].extend(mensajes)
        return len(mensajes), list(estado["bajas"])

    monkeypatch.setattr(expo_push, "enviar", falso)
    return estado


def _usuario(fabrica) -> str:  # noqa: ANN001, F811
    uid = str(uuid.uuid4())
    with comun.sesion(fabrica) as db:
        db.execute(text("insert into auth.users (id, email, email_confirmed_at) "
                        "values (:i, :e, now())"), {"i": uid, "e": f"{uid[:12]}@prueba.local"})
        db.commit()
    return uid


def _dispositivo(fabrica, uid: str, token: str) -> None:  # noqa: ANN001, F811
    with comun.sesion(fabrica) as db:
        db.execute(text("insert into liga.dispositivos (usuario_id, plataforma, token) "
                        "values (:u, 'ios', :t)"), {"u": uid, "t": token})
        db.commit()


def test_manda_al_dispositivo_con_su_canal_y_su_ruta(fabrica, expo) -> None:  # noqa: ANN001, F811
    uid = _usuario(fabrica)
    token = "ExponentPushToken[aaaaaaaaaaaa1]"
    _dispositivo(fabrica, uid, token)
    with comun.sesion(fabrica) as db:
        assert avisos.avisar(db, uid, "cartera_lista", cierra=CIERRA) == 1
    assert len(expo["mensajes"]) == 1
    mensaje = expo["mensajes"][0]
    assert mensaje["to"] == token
    assert mensaje["channelId"] == "tu-cartera"
    assert mensaje["data"] == {"url": "/mias", "tipo": "cartera_lista"}


def test_preferencia_apagada_no_manda_por_la_app(fabrica, expo) -> None:  # noqa: ANN001, F811
    uid = _usuario(fabrica)
    _dispositivo(fabrica, uid, "ExponentPushToken[bbbbbbbbbbbb2]")
    with comun.sesion(fabrica) as db:
        db.execute(text("insert into liga.preferencias_avisos (usuario_id, cartera_lista) "
                        "values (:u, false)"), {"u": uid})
        db.commit()
    with comun.sesion(fabrica) as db:
        avisos.avisar(db, uid, "cartera_lista", cierra=CIERRA)
    assert expo["mensajes"] == []


def test_tipo_sin_canal_de_app_no_sale_por_la_app(fabrica, expo) -> None:  # noqa: ANN001, F811
    uid = _usuario(fabrica)
    _dispositivo(fabrica, uid, "ExponentPushToken[cccccccccccc3]")
    with comun.sesion(fabrica) as db:
        avisos.avisar(db, uid, "solo_web", clave="empieza")
    assert expo["mensajes"] == []


def test_quita_el_token_que_expo_da_por_baja(fabrica, expo) -> None:  # noqa: ANN001, F811
    uid = _usuario(fabrica)
    token = "ExponentPushToken[dddddddddddd4]"
    _dispositivo(fabrica, uid, token)
    expo["bajas"] = [token]
    with comun.sesion(fabrica) as db:
        avisos.avisar(db, uid, "cartera_lista", cierra=CIERRA)
    with comun.sesion(fabrica) as db:
        quedan = db.execute(text("select count(*) from liga.dispositivos where token = :t"),
                            {"t": token}).scalar()
    assert quedan == 0



def test_cambios_cierran_sale_una_hora_antes_una_sola_vez(
    fabrica, mercado, mundo, expo,  # noqa: ANN001, F811
) -> None:
    from datetime import timedelta

    from sqlalchemy import text as sql
    from test_procesos_integracion import ENERO, _dueno, _formar_mes

    from app.liga import avisos

    uid = _dueno(fabrica, mundo["reglas"])
    token = "ExponentPushToken[ffffffffffff6]"
    _dispositivo(fabrica, uid, token)
    _formar_mes(fabrica, mercado, mundo["enero"], ENERO)
    with comun.sesion(fabrica) as db:
        dia = db.execute(sql("select dia_inicio from liga.jornadas where id = :j"),
                         {"j": mundo["enero"]}).scalar()
    cierra = avisos._cierre_de_cambios(dia)
    expo["mensajes"].clear()
    avisos.job_cambios_cierran(fabrica, ahora=cierra - timedelta(hours=2))
    assert [m for m in expo["mensajes"] if m["to"] == token] == []
    avisos.job_cambios_cierran(fabrica, ahora=cierra - timedelta(minutes=30))
    avisos.job_cambios_cierran(fabrica, ahora=cierra - timedelta(minutes=20))
    avisos_de_cierre = [
        m for m in expo["mensajes"]
        if m["to"] == token and m["data"]["tipo"] == "cambios_cierran"
    ]
    assert len(avisos_de_cierre) == 1
    assert avisos_de_cierre[0]["channelId"] == "resultados"


def test_precios_en_lote_apagados_no_tocan_nada_y_solo_en_mercado(monkeypatch) -> None:  # noqa: ANN001
    from datetime import datetime as dt

    from app.liga import gestion
    from app.liga.procesos import diario

    llamadas: list = []
    monkeypatch.setattr(diario, "vivo", lambda jid, *a, **kw: llamadas.append(jid))
    monkeypatch.setattr(diario, "sesion", lambda *a, **kw: _SesionFalsa())
    ahora_mercado = dt(2027, 1, 5, 15, 0, tzinfo=UTC)          # martes, 10:00 en Nueva York
    monkeypatch.setattr(gestion, "_ajuste_booleano", lambda clave, por_defecto: False)
    assert diario.job_precios_en_lote(ahora=ahora_mercado) == 0
    assert llamadas == []
    monkeypatch.setattr(gestion, "_ajuste_booleano", lambda clave, por_defecto: True)
    assert diario.job_precios_en_lote(ahora=dt(2027, 1, 2, 15, 0, tzinfo=UTC)) == 0   # sábado
    assert diario.job_precios_en_lote(ahora=dt(2027, 1, 5, 23, 0, tzinfo=UTC)) == 0   # de noche
    assert diario._horario_de_mercado(ahora_mercado)


class _SesionFalsa:
    def __enter__(self):  # noqa: ANN204
        return self

    def __exit__(self, *a):  # noqa: ANN002, ANN204
        return False

    def execute(self, *a, **kw):  # noqa: ANN002, ANN003, ANN204
        return _Filas([1, 2])


class _Filas:
    def __init__(self, ids):  # noqa: ANN001
        self._ids = ids

    def scalars(self):  # noqa: ANN201
        return self._ids
