"""Dispositivos de la app nativa: alta, puesta al día, tope por cuenta, token ajeno, baja y la
configuración pública. Contra Postgres real (RLS y tope de la migración 074)."""
import pytest
from test_premio_edad import URL, api  # noqa: F401

sin_bd = pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")


def _token(n: int) -> str:
    return f"ExponentPushToken[abcdefghijkl{n}]"


@sin_bd
def test_alta_y_puesta_al_dia(request):
    cliente, cab, usuario, cx, _ = request.getfixturevalue("api")
    uid = usuario()
    cuerpo = {"plataforma": "ios", "token": _token(1)}
    primera = cliente.post("/liga/dispositivos", headers=cab(uid), json=cuerpo)
    assert primera.status_code == 201
    assert primera.json()["plataforma"] == "ios"
    segunda = cliente.post("/liga/dispositivos", headers=cab(uid), json=cuerpo)
    assert segunda.status_code == 200
    filas = cx.execute(
        "select count(*) from liga.dispositivos where usuario_id = %s", (uid,),
    ).fetchone()[0]
    assert filas == 1


@sin_bd
def test_token_de_otra_cuenta_no_se_roba(request):
    cliente, cab, usuario, cx, _ = request.getfixturevalue("api")
    a, b = usuario(), usuario()
    assert cliente.post("/liga/dispositivos", headers=cab(a),
                        json={"plataforma": "android", "token": _token(2)}).status_code == 201
    intento = cliente.post("/liga/dispositivos", headers=cab(b),
                           json={"plataforma": "android", "token": _token(2)})
    assert intento.status_code == 409
    dueno = cx.execute(
        "select usuario_id::text from liga.dispositivos where token = %s", (_token(2),),
    ).fetchone()[0]
    assert dueno == a


@sin_bd
def test_tope_de_cinco_por_cuenta(request):
    cliente, cab, usuario, cx, _ = request.getfixturevalue("api")
    uid = usuario()
    for n in range(10, 15):
        r = cliente.post("/liga/dispositivos", headers=cab(uid),
                         json={"plataforma": "ios", "token": _token(n)})
        assert r.status_code == 201, r.text
    sexto = cliente.post("/liga/dispositivos", headers=cab(uid),
                         json={"plataforma": "ios", "token": _token(15)})
    assert sexto.status_code == 409
    assert "máximo" in sexto.json()["detail"]


@sin_bd
def test_baja_solo_de_lo_propio_e_idempotente(request):
    cliente, cab, usuario, cx, _ = request.getfixturevalue("api")
    a, b = usuario(), usuario()
    cliente.post(
        "/liga/dispositivos", headers=cab(a), json={"plataforma": "ios", "token": _token(20)},
    )
    ajena = cliente.delete(f"/liga/dispositivos/{_token(20)}", headers=cab(b))
    assert ajena.status_code == 204
    quedan = cx.execute(
        "select count(*) from liga.dispositivos where usuario_id = %s", (a,),
    ).fetchone()[0]
    assert quedan == 1
    propia = cliente.delete(f"/liga/dispositivos/{_token(20)}", headers=cab(a))
    assert propia.status_code == 204
    assert cliente.delete(f"/liga/dispositivos/{_token(20)}", headers=cab(a)).status_code == 204
    quedan = cx.execute(
        "select count(*) from liga.dispositivos where usuario_id = %s", (a,),
    ).fetchone()[0]
    assert quedan == 0


@sin_bd
def test_sin_sesion_y_formato_invalido(request):
    cliente, cab, usuario, _cx, _ = request.getfixturevalue("api")
    uid = usuario()
    sin_ses = cliente.post(
        "/liga/dispositivos", json={"plataforma": "ios", "token": _token(30)},
    )
    assert sin_ses.status_code == 401
    malo = cliente.post("/liga/dispositivos", headers=cab(uid),
                        json={"plataforma": "ios", "token": "no-es-un-token"})
    assert malo.status_code == 422
    assert cliente.post("/liga/dispositivos", headers=cab(uid),
                        json={"plataforma": "windows", "token": _token(31)}).status_code == 422


@sin_bd
def test_configuracion_publica_sin_sesion(request):
    cliente, _cab, _usuario, _cx, _ = request.getfixturevalue("api")
    respuesta = cliente.get("/liga/app/config")
    assert respuesta.status_code == 200
    datos = respuesta.json()
    assert datos["version_minima"] == "1.0.0"
    assert datos["interruptores"] == {"avisos": True}
