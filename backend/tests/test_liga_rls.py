"""RLS de la liga, persona a persona (plan §7.5). Contra un Postgres con el esquema de producción y
`backend/sql/liga/*` aplicado (la copia local en Docker): cada test corre en una transacción que se
deshace al final, así que no deja nada. Sin `LIGA_TEST_DATABASE_URL`, se salta.

Cada persona entra como en el backend: `SET LOCAL ROLE anon|authenticated` + los claims del JWT en
`request.jwt.claims`. El sistema es `postgres` (dueño, BYPASSRLS).
"""

from __future__ import annotations

import json
import os
import uuid

import pytest

psycopg = pytest.importorskip("psycopg")

from app.liga.registro import VERSION_TERMINOS  # noqa: E402

URL = os.environ.get("LIGA_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(
    not URL, reason="Sin BD de pruebas de la liga (LIGA_TEST_DATABASE_URL)")


@pytest.fixture
def cx():
    conn = psycopg.connect(URL)
    try:
        yield conn
    finally:
        conn.rollback()
        conn.close()


# ---- personas ----------------------------------------------------------------------------------

def _sistema(cx) -> None:
    cx.execute("reset role")
    cx.execute("select set_config('request.jwt.claims', '', true)")


def test_registro_mvp_confirmado_conserva_alias_consentimientos_y_bienvenida(cx):
    _sistema(cx)
    cx.execute("insert into liga.ajustes (clave, valor) values ('liga.registro.abierto', 'true') "
               "on conflict (clave) do update set valor = excluded.valor")
    cx.execute("insert into liga.ajustes (clave, valor) values ('creditos.bienvenida', '15') "
               "on conflict (clave) do update set valor = excluded.valor")
    uid = uuid.uuid4()
    alias = "mvp_" + uid.hex[:10]
    cx.execute("insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) "
               "values (%s, %s, now(), %s)",
               (uid, f"{uid.hex}@prueba.local",
                json.dumps({"alias": alias, "terminos_version": VERSION_TERMINOS, "edad": 30})))
    assert _filas(cx, "select alias from liga.perfiles where id = %s", (uid,)) == [(alias,)]
    assert _filas(cx, "select count(*) from liga.consentimientos where usuario_id = %s", (uid,)) == [(2,)]
    assert _filas(cx, "select rol::text from liga.roles_usuario where usuario_id = %s", (uid,)) == [("usuario",)]
    assert _filas(cx, "select count(*) from liga.creditos_movimientos where usuario_id = %s "
                 "and idempotencia = 'bienvenida'", (uid,)) == [(1,)]
    cx.execute("update auth.users set email_confirmed_at = now() where id = %s", (uid,))
    assert _filas(cx, "select count(*) from liga.creditos_movimientos where usuario_id = %s "
                 "and idempotencia = 'bienvenida'", (uid,)) == [(1,)]


def test_idioma_privado_solo_admite_es_en_y_no_modifica_otras_cuentas(cx):
    owner, other = _usuario(cx), _usuario(cx)
    _como(cx, owner)
    assert _filas(cx, "update liga.perfiles_privados set idioma = 'en' where id = %s returning idioma", (owner,)) == [("en",)]
    assert _filas(cx, "update liga.perfiles_privados set idioma = 'es' where id = %s returning id", (other,)) == []
    _falla(cx, "update liga.perfiles_privados set idioma = 'fr' where id = %s", (owner,))
    _sistema(cx)
    assert _filas(cx, "select idioma from liga.perfiles_privados where id = %s", (other,)) == [(None,)]


def _como(cx, uid: uuid.UUID | None, aal: str = "aal1") -> None:
    _sistema(cx)
    if uid is None:
        cx.execute("set local role anon")
        return
    claims = json.dumps({"sub": str(uid), "role": "authenticated", "aal": aal})
    cx.execute("select set_config('request.jwt.claims', %s, true)", (claims,))
    cx.execute("set local role authenticated")


def _usuario(cx, rol: str | None = "usuario", pro: bool = False) -> uuid.UUID:
    """Alta como la haría Supabase Auth: el disparador crea perfil y rol `usuario`."""
    _sistema(cx)
    uid = uuid.uuid4()
    cx.execute("insert into auth.users (id, email, email_confirmed_at) values (%s, %s, now())",
               (uid, f"{uid.hex[:12]}@prueba.local"))
    if rol is None:
        cx.execute("delete from liga.roles_usuario where usuario_id = %s", (uid,))
    elif rol != "usuario":
        cx.execute("insert into liga.roles_usuario (usuario_id, rol) values (%s, %s)", (uid, rol))
    if pro:
        cx.execute("insert into liga.planes_usuario (usuario_id, plan, origen) "
                   "values (%s, 'pro', 'admin')", (uid,))
    return uid


def _falla(cx, sql: str, params: tuple | None = None) -> None:
    """La operación tiene que fallar (permiso, política o regla); no rompe la transacción."""
    with pytest.raises(psycopg.Error), cx.transaction():
        cx.execute(sql, params)


def _filas(cx, sql: str, params: tuple | None = None) -> list:
    return cx.execute(sql, params).fetchall()


def _estrategia(cx, uid: uuid.UUID, nombre: str = "Mi estrategia") -> uuid.UUID:
    _como(cx, uid)
    return cx.execute(
        "insert into liga.estrategias (nombre, forma, dibujo, color1, color2) "
        "values (%s, 'escudo', 'liso', '#0B6E68', '#FFFFFF') returning id", (nombre,)).fetchone()[0]


UNA_REGLA = '[{"clave": "medianas", "params": {}}]'


def _receta(cx, uid: uuid.UUID, eid: uuid.UUID, pregunta: str | None = None,
            reglas: str = UNA_REGLA) -> int:
    _como(cx, uid)
    return cx.execute(
        "insert into liga.recetas (estrategia_id, reglas, catalogo_version, pregunta, "
        "peso_negocio, peso_precio, peso_deuda, peso_pronto, peso_pregunta, n_empresas, "
        "reparto, max_por_sector) values (%s, %s::jsonb, 1, %s, 30, 20, 20, 0, %s, 5, 'igual', 2) "
        "returning id", (eid, reglas, pregunta, 30 if pregunta else 0)).fetchone()[0]


def _lista(cx, uid: uuid.UUID, nombre: str = "Lista") -> tuple[uuid.UUID, int]:
    """Estrategia con receta, lista para apuntar."""
    eid = _estrategia(cx, uid, nombre)
    rid = _receta(cx, uid, eid)
    cx.execute("update liga.estrategias set receta_id = %s where id = %s", (rid, eid))
    return eid, rid


# ---- identidad y alta ----------------------------------------------------------------------------

def test_el_alta_crea_perfil_privado_y_rol(cx):
    a = _usuario(cx)
    _sistema(cx)
    assert _filas(cx, "select rol::text from liga.roles_usuario where usuario_id = %s", (a,)) == \
        [("usuario",)]
    alias = _filas(cx, "select alias from liga.perfiles where id = %s", (a,))[0][0]
    assert alias.startswith("jugador_") and len(alias) == 20
    assert _filas(cx, "select tema from liga.perfiles_privados where id = %s", (a,)) == [("auto",)]


def test_cada_uno_ve_su_perfil_privado_y_nadie_el_ajeno(cx):
    a, b = _usuario(cx), _usuario(cx)
    _como(cx, a)
    assert [r[0] for r in _filas(cx, "select id from liga.perfiles_privados")] == [a]
    _como(cx, None)
    _falla(cx, "select * from liga.perfiles_privados")
    _como(cx, b)
    assert _filas(cx, "select id from liga.perfiles_privados where id = %s", (a,)) == []


def test_el_alias_lo_cambia_su_dueno_y_ocultar_es_de_moderacion(cx):
    a, b, m = _usuario(cx), _usuario(cx), _usuario(cx, rol="moderador")
    _como(cx, a)
    cx.execute("update liga.perfiles set alias = 'la_de_a' where id = %s", (a,))
    _falla(cx, "update liga.perfiles set oculto = true where id = %s", (a,))
    _como(cx, b)
    assert cx.execute("update liga.perfiles set alias = 'robado' where id = %s",
                      (a,)).rowcount == 0
    _como(cx, m)
    _falla(cx, "update liga.perfiles set alias = 'por_mod' where id = %s", (a,))
    assert cx.execute("update liga.perfiles set oculto = true where id = %s", (a,)).rowcount == 1
    _como(cx, None)
    assert _filas(cx, "select 1 from liga.perfiles where id = %s", (a,)) == []


def test_alias_reservado_o_con_mayusculas_no_entra(cx):
    a = _usuario(cx)
    _como(cx, a)
    _falla(cx, "update liga.perfiles set alias = 'alpha' where id = %s", (a,))
    _falla(cx, "update liga.perfiles set alias = 'Mayus' where id = %s", (a,))
    _falla(cx, "update liga.perfiles set alias = 'admin' where id = %s", (a,))
    jefe = _usuario(cx, rol="admin")
    _como(cx, jefe, aal="aal2")
    assert cx.execute("update liga.perfiles set alias = 'admin' where id = %s",
                      (jefe,)).rowcount == 1


def test_nadie_se_da_roles_ni_planes(cx):
    a = _usuario(cx)
    _como(cx, a)
    _falla(cx, "insert into liga.roles_usuario (usuario_id, rol) values (%s, 'admin')", (a,))
    _falla(cx, "insert into liga.planes_usuario (usuario_id, origen) values (%s, 'admin')", (a,))
    assert [r[0] for r in _filas(cx, "select rol::text from liga.roles_usuario")] == ["usuario"]


def test_consentimientos_se_apuntan_y_no_se_tocan(cx):
    a = _usuario(cx)
    _como(cx, a)
    cx.execute("insert into liga.consentimientos (documento, version) values ('terminos', '1')")
    _falla(cx, "update liga.consentimientos set version = '2'")
    _falla(cx, "delete from liga.consentimientos")


# ---- estrategias y recetas
# -------------------------------------------------------------------------

def test_el_borrador_es_solo_de_su_dueno(cx):
    a, b = _usuario(cx), _usuario(cx)
    eid = _estrategia(cx, a)
    _como(cx, a)
    assert _filas(cx, "select dueno_id, estado from liga.estrategias where id = %s", (eid,)) == \
        [(a, "borrador")]
    _como(cx, b)
    assert _filas(cx, "select 1 from liga.estrategias where id = %s", (eid,)) == []
    _como(cx, None)
    assert _filas(cx, "select 1 from liga.estrategias where id = %s", (eid,)) == []


def test_nadie_elige_el_dueno_ni_el_tipo(cx):
    a, b = _usuario(cx), _usuario(cx)
    _como(cx, a)
    _falla(cx, "insert into liga.estrategias (dueno_id, nombre, forma, dibujo, color1, color2) "
               "values (%s, 'x', 'escudo', 'liso', '#000000', '#FFFFFF')", (b,))
    _falla(cx, "insert into liga.estrategias (tipo, nombre, forma, dibujo, color1, color2) "
               "values ('casa', 'x', 'escudo', 'liso', '#000000', '#FFFFFF')")


def test_la_receta_va_a_una_estrategia_tuya(cx):
    a, b = _usuario(cx), _usuario(cx)
    eid = _estrategia(cx, a)
    _como(cx, b)
    _falla(cx, "insert into liga.recetas (estrategia_id, catalogo_version, peso_negocio, "
               "peso_precio, peso_deuda, peso_pronto, peso_pregunta, n_empresas, reparto, "
               "max_por_sector) values (%s, 1, 30, 20, 20, 0, 0, 5, 'igual', 2)", (eid,))


def test_las_recetas_no_se_editan(cx):
    a = _usuario(cx)
    eid, rid = _lista(cx, a)
    _como(cx, a)
    _falla(cx, "update liga.recetas set n_empresas = 3 where id = %s", (rid,))
    _sistema(cx)
    _falla(cx, "update liga.recetas set n_empresas = 3 where id = %s", (rid,))


def test_la_pregunta_propia_la_escribe_cualquier_cuenta_en_su_estrategia(cx):
    a, p = _usuario(cx), _usuario(cx, pro=True)
    ea, ep = _estrategia(cx, a), _estrategia(cx, p)
    _receta(cx, a, ea, pregunta="¿Sus clientes siguen comprando?")
    _receta(cx, p, ep, pregunta="¿Sus clientes siguen comprando?")
    _como(cx, a)
    _falla(cx, "insert into liga.recetas (estrategia_id, reglas, catalogo_version, pregunta, "
               "peso_negocio, peso_precio, peso_deuda, peso_pronto, peso_pregunta, n_empresas, "
               "reparto, max_por_sector) values (%s, '[]'::jsonb, 1, 'Otra', 30, 20, 20, 0, 30, "
               "5, 'igual', 2)", (ep,))


def test_transiciones_de_estado_permitidas(cx):
    a = _usuario(cx)
    eid = _estrategia(cx, a)
    _como(cx, a)
    # sin receta
    _falla(cx, "update liga.estrategias set estado = 'apuntada' where id = %s", (eid,))
    rid = _receta(cx, a, eid)
    cx.execute("update liga.estrategias set receta_id = %s where id = %s", (rid, eid))
    cx.execute("update liga.estrategias set estado = 'apuntada' where id = %s", (eid,))
    _falla(cx, "update liga.estrategias set estado = 'jugando' where id = %s", (eid,))
    cx.execute("update liga.estrategias set estado = 'borrador' where id = %s", (eid,))
    _sistema(cx)
    cx.execute("update liga.estrategias set estado = 'jugando' where id = %s", (eid,))
    _como(cx, a)
    _falla(cx, "update liga.estrategias set estado = 'borrador' where id = %s", (eid,))
    cx.execute("update liga.estrategias set estado = 'retirada' where id = %s", (eid,))


def test_cada_cuenta_juega_hasta_diez_a_la_vez(cx):
    a, p = _usuario(cx), _usuario(cx, pro=True)
    apuntar = "update liga.estrategias set estado = 'apuntada' where id = %s"
    ids = [_lista(cx, a, f"E{i}")[0] for i in range(10)]
    _como(cx, a)
    for eid in ids:
        cx.execute(apuntar, (eid,))
    once, _ = _lista(cx, a, "Once")
    _como(cx, a)
    assert _mensaje(cx, apuntar, (once,)) == "Como mucho 10 estrategias en juego"
    # Solo una opta al premio aunque jueguen diez.
    optan = "select count(*) from liga.estrategias where dueno_id = %s and opta_premio"
    assert _filas(cx, optan, (a,)) == [(1,)]
    dos = [_lista(cx, p, f"P{i}")[0] for i in range(2)]
    _como(cx, p)
    for eid in dos:
        cx.execute(apuntar, (eid,))


def _mensaje(cx, sql: str, params: tuple | None = None) -> str:
    """El texto con el que la base rechaza la operación."""
    with pytest.raises(psycopg.Error) as e, cx.transaction():
        cx.execute(sql, params)
    return e.value.diag.message_primary


def _opta(cx, eid: uuid.UUID) -> bool:
    return _filas(cx, "select opta_premio from liga.estrategias where id = %s", (eid,))[0][0]


def test_cada_cuenta_tiene_una_estrategia_que_opta_al_premio(cx):
    p, otro = _usuario(cx, pro=True), _usuario(cx)
    a, b, c = (_lista(cx, p, n)[0] for n in ("A", "B", "C"))
    ajena, _ = _lista(cx, otro, "Ajena")
    apuntar = "update liga.estrategias set estado = 'apuntada' where id = %s"
    _como(cx, p)
    cx.execute(apuntar, (a,))
    _sistema(cx)
    cx.execute(apuntar, (b,))
    _como(cx, p)
    assert (_opta(cx, a), _opta(cx, b), _opta(cx, c)) == (True, False, False)

    cx.execute("select liga.designar_premio(%s)", (b,))
    assert (_opta(cx, a), _opta(cx, b)) == (False, True)
    assert _mensaje(cx, "select liga.designar_premio(%s)", (c,)) == (
        "Solo puede optar al premio una estrategia tuya que esté en juego")
    _falla(cx, "update liga.estrategias set opta_premio = true where id = %s", (a,))

    _como(cx, otro)
    cx.execute(apuntar, (ajena,))
    _falla(cx, "select liga.designar_premio(%s)", (a,))
    assert _opta(cx, ajena)
    _como(cx, p)
    assert (_opta(cx, a), _opta(cx, b)) == (False, True)

    cx.execute("update liga.estrategias set estado = 'retirada' where id = %s", (b,))
    assert (_opta(cx, a), _opta(cx, b)) == (False, False)
    _sistema(cx)
    assert _filas(cx, "select liga.completar_premio()")[0][0] >= 1
    assert _filas(cx, "select liga.completar_premio()") == [(0,)]
    _como(cx, p)
    assert (_opta(cx, a), _opta(cx, b)) == (True, False)


def test_apuntar_exige_al_menos_una_regla(cx):
    a = _usuario(cx)
    eid = _estrategia(cx, a)
    sin_reglas = _receta(cx, a, eid, reglas="[]")
    cx.execute("update liga.estrategias set receta_id = %s where id = %s", (sin_reglas, eid))
    _falla(cx, "update liga.estrategias set estado = 'apuntada' where id = %s", (eid,))
    con_regla = _receta(cx, a, eid)
    cx.execute("update liga.estrategias set receta_id = %s where id = %s", (con_regla, eid))
    cx.execute("update liga.estrategias set estado = 'apuntada' where id = %s", (eid,))
    # Tampoco vale cambiar una apuntada a una versión sin reglas.
    otra_sin = _receta(cx, a, eid, reglas="[]")
    _falla(cx, "update liga.estrategias set receta_id = %s where id = %s", (otra_sin, eid))
    # Y volver a borrador sí se puede, con la que sea.
    cx.execute("update liga.estrategias set estado = 'borrador' where id = %s", (eid,))
    cx.execute("update liga.estrategias set receta_id = %s where id = %s", (otra_sin, eid))


def test_publicar_es_gratis_y_exige_declarar(cx):
    a, p = _usuario(cx), _usuario(cx, pro=True)
    ea, ep = _estrategia(cx, a), _estrategia(cx, p)
    _como(cx, a)
    cx.execute("update liga.estrategias set visibilidad = 'publicada', declara_posiciones = 'no' "
               "where id = %s", (ea,))
    _como(cx, p)
    _falla(cx, "update liga.estrategias set visibilidad = 'publicada' where id = %s", (ep,))
    cx.execute("update liga.estrategias set visibilidad = 'publicada', declara_posiciones = 'no' "
               "where id = %s", (ep,))


def test_la_receta_publicada_la_ven_pro_y_gratis(cx):
    autor, pro, gratis = _usuario(cx, pro=True), _usuario(cx, pro=True), _usuario(cx)
    eid, rid = _lista(cx, autor)
    _como(cx, autor)
    cx.execute("update liga.estrategias set visibilidad = 'publicada', declara_posiciones = 'si',"
               " estado = 'apuntada' where id = %s", (eid,))
    _como(cx, pro)
    assert _filas(cx, "select id from liga.recetas where id = %s", (rid,)) == [(rid,)]
    _como(cx, gratis)
    assert _filas(cx, "select id from liga.recetas where id = %s", (rid,)) == [(rid,)]
    _como(cx, None)
    _falla(cx, "select id from liga.recetas")


def test_moderacion_oculta_pero_no_edita(cx):
    a, m = _usuario(cx), _usuario(cx, rol="moderador")
    eid, _ = _lista(cx, a)
    _como(cx, a)
    cx.execute("update liga.estrategias set estado = 'apuntada' where id = %s", (eid,))
    _falla(cx, "update liga.estrategias set oculta = true where id = %s", (eid,))
    _como(cx, m)
    _falla(cx, "update liga.estrategias set nombre = 'Otra' where id = %s", (eid,))
    assert cx.execute("update liga.estrategias set oculta = true where id = %s",
                      (eid,)).rowcount == 1
    _como(cx, None)
    assert _filas(cx, "select 1 from liga.estrategias where id = %s", (eid,)) == []


def test_suspendido_no_crea_nada(cx):
    s = _usuario(cx, rol=None)
    _como(cx, s)
    _falla(cx, "insert into liga.estrategias (nombre, forma, dibujo, color1, color2) "
               "values ('x', 'escudo', 'liso', '#000000', '#FFFFFF')")


def test_borrar_solo_borradores_propios(cx):
    a, b = _usuario(cx), _usuario(cx)
    eid, _ = _lista(cx, a)
    _como(cx, b)
    assert cx.execute("delete from liga.estrategias where id = %s", (eid,)).rowcount == 0
    _como(cx, a)
    assert cx.execute("delete from liga.estrategias where id = %s", (eid,)).rowcount == 1


# ---- jornadas, posiciones y resultados ---------------------------------------------------------

def _jornada(cx) -> int:
    _sistema(cx)
    tid = cx.execute("insert into liga.temporadas (nombre, n_jornadas, cuenta) "
                     "values ('Prueba', 12, true) returning id").fetchone()[0]
    return cx.execute(
        "insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, dia_fin, "
        "cierre_inscripcion) values (%s, 1, '2027-01-01', '2027-01-04', '2027-01-29', "
        "'2027-01-01 23:59+01') returning id", (tid,)).fetchone()[0]


def _inscripcion(cx, jid: int, eid: uuid.UUID, rid: int, tickers: list[str]) -> int:
    _sistema(cx)
    iid = cx.execute("insert into liga.inscripciones (jornada_id, estrategia_id, receta_id, "
                     "estado) values (%s, %s, %s, 'formada') returning id",
                     (jid, eid, rid)).fetchone()[0]
    for t in tickers:
        cx.execute("insert into liga.posiciones (inscripcion_id, ticker, peso) values (%s, %s, 20)",
                   (iid, t))
    return iid


def test_la_jornada_solo_fija_la_foto_que_uso_el_escaneo(cx):
    jid = _jornada(cx)
    f1, f2 = (cx.execute("insert into public.foto (alcance, estado, fin) "
                         "values ('nasdaq', 'completa', now()) returning id").fetchone()[0]
              for _ in range(2))
    con_foto, sin_foto = (cx.execute(
        "insert into public.scan_runs (scan_at, decide, foto_id) values (now(), true, %s) "
        "returning id", (f,)).fetchone()[0] for f in (f1, None))
    fijar = "update liga.jornadas set foto_id = %s, scan_run_id = %s where id = %s"
    _falla(cx, fijar, (f2, con_foto, jid))        # el escaneo puntuó otra foto
    _falla(cx, fijar, (f1, sin_foto, jid))        # el escaneo no apunta a ninguna foto
    _falla(cx, fijar, (f1, None, jid))            # foto sin escaneo
    assert cx.execute(fijar, (f1, con_foto, jid)).rowcount == 1
    # Ya fijadas, cambiar otra cosa de la jornada no vuelve a comprobarlo.
    assert cx.execute("update liga.jornadas set estado = 'formada' where id = %s",
                      (jid,)).rowcount == 1


def test_posiciones_publicadas_gratis_y_casa_sin_pro_al_cerrar_la_jornada(cx):
    autor, pro, gratis = _usuario(cx, pro=True), _usuario(cx, pro=True), _usuario(cx)
    admin = _usuario(cx, rol="admin")
    jid = _jornada(cx)
    publica, rp = _lista(cx, autor)
    _como(cx, autor)
    cx.execute("update liga.estrategias set visibilidad = 'publicada', declara_posiciones = 'no' "
               "where id = %s", (publica,))
    ip = _inscripcion(cx, jid, publica, rp, ["AAA"])
    _sistema(cx)
    casa = cx.execute("insert into liga.estrategias (tipo, casa_clave, nombre, forma, dibujo, "
                      "color1, color2, estado, dueno_id) values ('casa', 'lambda', 'Lambda', "
                      "'circulo', 'liso', '#D8D4CB', '#D8D4CB', 'jugando', null) returning id"
                      ).fetchone()[0]
    rc = cx.execute("insert into liga.recetas (estrategia_id, catalogo_version, peso_negocio, "
                    "peso_precio, peso_deuda, peso_pronto, peso_pregunta, n_empresas, reparto, "
                    "max_por_sector) values (%s, 1, 25, 25, 25, 25, 0, 5, 'igual', 2) returning id",
                    (casa,)).fetchone()[0]
    ic = _inscripcion(cx, jid, casa, rc, ["CASA1"])

    _como(cx, autor)
    assert _filas(cx, "select ticker from liga.posiciones where inscripcion_id = %s", (ip,)) == \
        [("AAA",)]
    _como(cx, pro)
    assert _filas(cx, "select ticker from liga.posiciones where inscripcion_id = %s", (ip,)) == \
        [("AAA",)]
    assert _filas(cx, "select ticker from liga.posiciones where inscripcion_id = %s", (ic,)) == \
        [("CASA1",)]
    _como(cx, admin)
    assert _filas(cx, "select ticker from liga.posiciones where inscripcion_id = %s", (ic,)) == \
        [("CASA1",)]
    _como(cx, gratis)
    assert _filas(cx, "select ticker from liga.posiciones where inscripcion_id = %s", (ip,)) == [("AAA",)]
    assert _filas(cx, "select ticker from liga.posiciones where inscripcion_id = %s", (ic,)) == []
    _sistema(cx)
    cx.execute("update liga.jornadas set estado = 'cerrada', sp_rentabilidad = 1 where id = %s",
               (jid,))
    _como(cx, gratis)
    assert sorted(_filas(cx, "select ticker from liga.posiciones")) == [("AAA",), ("CASA1",)]
    _como(cx, None)
    _falla(cx, "select 1 from liga.posiciones")
    assert _filas(cx, "select 1 from liga.inscripciones where id = %s", (ic,)) == [(1,)]


def test_el_admin_cuenta_como_pro_aunque_no_tenga_plan(cx):
    admin, moderador = _usuario(cx, rol="admin"), _usuario(cx, rol="moderador")
    gratis, pro, caducado = _usuario(cx), _usuario(cx, pro=True), _usuario(cx)
    _sistema(cx)
    cx.execute("insert into liga.planes_usuario (usuario_id, plan, desde, hasta, origen) "
               "values (%s, 'pro', now() - interval '2 days', now() - interval '1 day', 'admin')",
               (caducado,))
    for uid, esperado in ((admin, True), (pro, True), (moderador, False), (gratis, False),
                          (caducado, False)):
        _como(cx, uid)
        assert _filas(cx, "select liga.es_pro()") == [(esperado,)]
    _como(cx, None)
    _falla(cx, "select liga.es_pro()")
    _como(cx, admin)
    _falla(cx, "select liga.tiene_pro(%s)", (gratis,))


def test_los_resultados_son_publicos_y_no_se_tocan(cx):
    a = _usuario(cx)
    jid = _jornada(cx)
    eid, rid = _lista(cx, a)
    iid = _inscripcion(cx, jid, eid, rid, ["AAA"])
    _sistema(cx)
    cx.execute("insert into liga.resultados (inscripcion_id, rentabilidad, puntos) "
               "values (%s, 1.2, 3)", (iid,))
    _falla(cx, "update liga.resultados set puntos = 0 where inscripcion_id = %s", (iid,))
    _como(cx, None)
    assert _filas(cx, "select puntos from liga.resultados where inscripcion_id = %s", (iid,)) == \
        [(3,)]
    _falla(cx, "insert into liga.resultados (inscripcion_id, rentabilidad, puntos) "
               "values (%s, 9, 3)", (iid,))


def test_las_suscripciones_de_aviso_son_de_su_cuenta_y_solo_se_crean_y_borran(cx):
    a, b = _usuario(cx), _usuario(cx)
    nueva = ("insert into liga.suscripciones_push (usuario_id, endpoint, p256dh, auth) "
             "values (%s, %s, 'p', 'a')")
    _como(cx, a)
    cx.execute(nueva, (a, "https://fcm.googleapis.com/fcm/send/a"))
    _falla(cx, nueva, (b, "https://fcm.googleapis.com/fcm/send/ajena"))      # no a nombre de otro
    _falla(cx, "update liga.suscripciones_push set p256dh = 'x'")            # sin update
    assert _filas(cx, "select count(*) from liga.suscripciones_push") == [(1,)]
    _como(cx, b)
    assert _filas(cx, "select count(*) from liga.suscripciones_push") == [(0,)]
    assert cx.execute("delete from liga.suscripciones_push").rowcount == 0   # no borra las de a
    _como(cx, None)
    _falla(cx, "select 1 from liga.suscripciones_push")
    _como(cx, a)
    assert cx.execute("delete from liga.suscripciones_push").rowcount == 1


def test_los_avisos_los_lee_y_marca_su_cuenta_y_solo_los_crea_el_sistema(cx):
    a, b = _usuario(cx), _usuario(cx)
    _sistema(cx)
    cx.execute("insert into liga.avisos (usuario_id, tipo, datos, caduca) "
               "values (%s, 'empieza', '{\"jornada_id\": 1}', now() + interval '1 day')", (a,))
    nuevo = ("insert into liga.avisos (usuario_id, tipo, caduca) "
             "values (%s, 'empieza', now() + interval '1 day')")
    _como(cx, a)
    assert _filas(cx, "select count(*) from liga.avisos") == [(1,)]
    _falla(cx, nuevo, (a,))                                              # no los crea la cuenta
    assert cx.execute("update liga.avisos set leido_en = now()").rowcount == 1
    _falla(cx, "update liga.avisos set tipo = 'cartera_lista'")          # solo leido_en
    _falla(cx, "delete from liga.avisos")                                 # no se borran
    _como(cx, b)
    assert _filas(cx, "select count(*) from liga.avisos") == [(0,)]
    assert cx.execute("update liga.avisos set leido_en = now()").rowcount == 0
    _como(cx, None)
    _falla(cx, "select 1 from liga.avisos")


def test_la_zona_horaria_la_cambia_su_cuenta(cx):
    a = _usuario(cx)
    _como(cx, a)
    cx.execute("update liga.perfiles_privados set zona_horaria = 'America/Mexico_City' "
               "where id = %s", (a,))
    assert _filas(cx, "select zona_horaria from liga.perfiles_privados where id = %s",
                  (a,)) == [("America/Mexico_City",)]
    _falla(cx, "update liga.perfiles_privados set zona_horaria = 'no vale; drop' where id = %s",
           (a,))


def test_haber_jugado_sin_pregunta_lo_ve_su_dueno_y_el_admin_y_nadie_mas(cx):
    a, otro, adm = _usuario(cx), _usuario(cx), _usuario(cx, rol="admin")
    jid = _jornada(cx)
    eid, rid = _lista(cx, a)
    iid = _inscripcion(cx, jid, eid, rid, ["AAA"])
    _sistema(cx)
    cx.execute("insert into liga.formaciones_degradadas (inscripcion_id, motivo) "
               "values (%s, 'tope')", (iid,))
    _como(cx, a)
    assert _filas(cx, "select motivo from liga.formaciones_degradadas") == [("tope",)]
    _como(cx, otro)
    assert _filas(cx, "select 1 from liga.formaciones_degradadas") == []
    _como(cx, adm, aal="aal2")
    assert _filas(cx, "select motivo from liga.formaciones_degradadas") == [("tope",)]
    _como(cx, None)
    _falla(cx, "select 1 from liga.formaciones_degradadas")
    _como(cx, a)
    _falla(cx, "update liga.formaciones_degradadas set motivo = 'sin_ia'")
    _falla(cx, "delete from liga.formaciones_degradadas")
    _falla(cx, "insert into liga.formaciones_degradadas (inscripcion_id, motivo) "
               "values (%s, 'tope')", (iid,))
    _sistema(cx)
    cx.execute("delete from liga.formaciones_degradadas where inscripcion_id = %s", (iid,))
    _falla(cx, "insert into liga.formaciones_degradadas (inscripcion_id, motivo) "
               "values (%s, 'cualquiera')", (iid,))


# ---- ligas privadas
# ----------------------------------------------------------------------------------

def test_ligas_privadas_se_crean_y_se_entra_gratis_por_codigo(cx):
    p, q, g, fuera = (_usuario(cx, pro=True), _usuario(cx, pro=True), _usuario(cx),
                      _usuario(cx, pro=True))
    _como(cx, g)
    for codigo in ("GRATSABC", "GRATSACD", "GRATSADE"):
        cx.execute("insert into liga.ligas_privadas (nombre, codigo) values ('Gratis', %s)",
                   (codigo,))
    _como(cx, p)
    lid = cx.execute("insert into liga.ligas_privadas (nombre, codigo) values ('Amigos', "
                     "'ABCDEFGH') returning id").fetchone()[0]
    assert _filas(cx, "select usuario_id from liga.miembros_liga where liga_id = %s", (lid,)) == \
        [(p,)]
    _como(cx, g)
    assert cx.execute("select liga.unirse_liga('ABCDEFGH')").fetchone()[0] == lid
    cx.execute("delete from liga.miembros_liga where liga_id = %s and usuario_id = %s", (lid, g))
    _como(cx, q)
    _falla(cx, "select liga.unirse_liga('NOEXISTE')")
    assert cx.execute("select liga.unirse_liga('abcdefgh')").fetchone()[0] == lid
    assert len(_filas(cx, "select 1 from liga.miembros_liga where liga_id = %s", (lid,))) == 2
    _como(cx, fuera)
    assert _filas(cx, "select 1 from liga.ligas_privadas") == []
    assert _filas(cx, "select 1 from liga.miembros_liga") == []
    _como(cx, q)
    assert cx.execute("update liga.ligas_privadas set nombre = 'Mía' where id = %s",
                      (lid,)).rowcount == 0
    assert cx.execute("delete from liga.miembros_liga where liga_id = %s and usuario_id = %s",
                      (lid, q)).rowcount == 1


def test_el_premio_lo_ve_su_cuenta_y_el_admin_y_nadie_lo_cambia(cx):
    a, b, admin = _usuario(cx), _usuario(cx), _usuario(cx, rol="admin")
    _sistema(cx)
    tid = cx.execute("insert into liga.temporadas (nombre, n_jornadas, cuenta) "
                     "values ('Premio', 12, true) returning id").fetchone()[0]
    cx.execute("insert into liga.premios_temporada (temporada_id, escalon) values (%s, 2)", (tid,))
    for uid, puesto, importe in ((a, 1, 300), (b, None, None)):
        cx.execute("insert into liga.premios (temporada_id, usuario_id, jornadas_jugadas, "
                   "rentabilidad, puesto, importe) values (%s, %s, 12, 5, %s, %s)",
                   (tid, uid, puesto, importe))
    _como(cx, a)
    assert _filas(cx, "select usuario_id, puesto from liga.premios") == [(a, 1)]
    _como(cx, admin, aal="aal2")
    assert len(_filas(cx, "select 1 from liga.premios")) == 2
    _como(cx, admin)
    assert _filas(cx, "select 1 from liga.premios") == []     # sin 2FA no es admin
    _como(cx, None)
    assert _filas(cx, "select escalon from liga.premios_temporada") == [(2,)]
    _falla(cx, "select 1 from liga.premios")
    _como(cx, a)
    _falla(cx, "update liga.premios set importe = 999 where usuario_id = %s", (a,))
    _falla(cx, "insert into liga.premios (temporada_id, usuario_id, jornadas_jugadas, "
               "rentabilidad) values (%s, %s, 12, 1)", (tid, a))
    _sistema(cx)
    _falla(cx, "update liga.premios_temporada set escalon = 0 where temporada_id = %s", (tid,))
    _falla(cx, "delete from liga.premios where usuario_id = %s", (a,))
    _falla(cx, "insert into liga.premios (temporada_id, usuario_id, jornadas_jugadas, "
               "rentabilidad, puesto) values (%s, %s, 12, 1, 2)", (tid, b))    # puesto sin importe


def test_el_pase_de_liga_conserva_su_vigencia_y_privacidad(cx):
    con_pase, caducado, sin_pase = _usuario(cx), _usuario(cx), _usuario(cx)
    ajeno = _usuario(cx)
    _sistema(cx)
    cx.execute("insert into liga.pases_liga (usuario_id, origen) values (%s, 'admin')", (con_pase,))
    cx.execute("insert into liga.pases_liga (usuario_id, desde, hasta, origen) values "
               "(%s, now() - interval '2 days', now() - interval '1 day', 'admin')", (caducado,))
    crear = "insert into liga.ligas_privadas (nombre, codigo) values ('Mi liga', %s)"
    _como(cx, con_pase)
    assert _filas(cx, "select liga.puede_crear_liga()") == [(True,)]
    cx.execute(crear, ("PASEABCD",))
    _sistema(cx)
    assert _filas(cx, "select liga.tiene_pase_liga(%s)", (con_pase,)) == [(True,)]
    for uid in (caducado, sin_pase):
        assert _filas(cx, "select liga.tiene_pase_liga(%s)", (uid,)) == [(False,)]
    for uid, codigo in ((caducado, "PASEEFGH"), (sin_pase, "PASEJKLM")):
        _como(cx, uid)
        assert _filas(cx, "select liga.puede_crear_liga()") == [(True,)]
        cx.execute(crear, (codigo,))
    _como(cx, con_pase)
    assert _filas(cx, "select 1 from liga.pases_liga") == [(1,)]
    _como(cx, ajeno)
    assert _filas(cx, "select 1 from liga.pases_liga") == []
    _falla(cx, "insert into liga.pases_liga (usuario_id, origen) values (%s, 'admin')", (ajeno,))
    _falla(cx, "select liga.tiene_pase_liga(%s)", (con_pase,))


def test_el_cupo_de_una_liga_se_respeta(cx):
    p, q, r = _usuario(cx, pro=True), _usuario(cx, pro=True), _usuario(cx, pro=True)
    _como(cx, p)
    cx.execute("insert into liga.ligas_privadas (nombre, codigo, cupo) "
               "values ('Dos', 'HJKLMNPQ', 2)")
    _como(cx, q)
    cx.execute("select liga.unirse_liga('HJKLMNPQ')")
    _como(cx, r)
    _falla(cx, "select liga.unirse_liga('HJKLMNPQ')")


# ---- créditos
# ------------------------------------------------------------------------------------------

def test_los_creditos_solo_los_mueve_el_sistema(cx):
    a, b = _usuario(cx), _usuario(cx)
    _como(cx, a)
    _falla(cx, "insert into liga.creditos_movimientos (usuario_id, importe, motivo, idempotencia) "
               "values (%s, 100, 'regalo', 'trampa-0001')", (a,))
    _falla(cx, "select liga.cargar_creditos(%s, 100, 'regalo', 'trampa-0002')", (a,))
    _sistema(cx)
    assert cx.execute("select liga.cargar_creditos(%s, 5, 'recarga', 'recarga-0001')",
                      (a,)).fetchone()[0] == 5
    # Repetir con la misma clave no cobra dos veces.
    assert cx.execute("select liga.cargar_creditos(%s, 5, 'recarga', 'recarga-0001')",
                      (a,)).fetchone()[0] == 5
    assert cx.execute("select liga.cargar_creditos(%s, -1.5, 'prueba', 'prueba-00001')",
                      (a,)).fetchone()[0] == 3.5
    _falla(cx, "select liga.cargar_creditos(%s, -10, 'prueba', 'prueba-00002')", (a,))
    _falla(cx, "update liga.creditos_movimientos set importe = 1000 where usuario_id = %s", (a,))
    _como(cx, a)
    assert _filas(cx, "select saldo from liga.v_saldo") == [(3.5,)]
    _como(cx, b)
    assert _filas(cx, "select 1 from liga.creditos_movimientos") == []
    assert _filas(cx, "select 1 from liga.v_saldo") == []


def test_la_baja_borra_sus_movimientos_en_cascada(cx):
    a = _usuario(cx)
    _sistema(cx)
    cx.execute("select liga.cargar_creditos(%s, 2, 'regalo', 'regalo-00001')", (a,))
    cx.execute("insert into liga.consentimientos (usuario_id, documento, version) "
               "values (%s, 'privacidad', '1')", (a,))
    cx.execute("delete from auth.users where id = %s", (a,))
    assert _filas(cx, "select 1 from liga.creditos_movimientos where usuario_id = %s", (a,)) == []


def test_lecturas_solo_si_las_compraste(cx):
    a, b = _usuario(cx), _usuario(cx)
    _sistema(cx)
    lid = cx.execute("insert into liga.lecturas (ticker, foto_id, texto) values ('AAA', 1, 'x') "
                     "returning id").fetchone()[0]
    cx.execute("select liga.cargar_creditos(%s, 1, 'regalo', 'regalo-00002')", (a,))
    cx.execute("select liga.cargar_creditos(%s, -0.05, 'lectura', 'lectura-0001', null, %s)",
               (a, lid))
    _como(cx, a)
    assert _filas(cx, "select id from liga.lecturas") == [(lid,)]
    _como(cx, b)
    assert _filas(cx, "select id from liga.lecturas") == []


# ---- admin y salas
# ----------------------------------------------------------------------------------

def test_admin_sin_2fa_no_toca_las_salas_ni_la_liga(cx):
    adm, a = _usuario(cx, rol="admin"), _usuario(cx)
    _estrategia(cx, a)
    _como(cx, adm, aal="aal1")
    assert _filas(cx, "select 1 from public.scores limit 1") == []
    assert _filas(cx, "select 1 from liga.estrategias where dueno_id = %s", (a,)) == []
    _como(cx, adm, aal="aal2")
    _sistema(cx)
    hay_scores = bool(_filas(cx, "select 1 from public.scores limit 1"))
    _como(cx, adm, aal="aal2")
    assert bool(_filas(cx, "select 1 from public.scores limit 1")) == hay_scores
    assert len(_filas(cx, "select 1 from liga.estrategias where dueno_id = %s", (a,))) == 1


def test_un_usuario_normal_no_ve_nada_de_las_salas(cx):
    a = _usuario(cx, pro=True)
    _como(cx, a, aal="aal2")
    assert _filas(cx, "select 1 from public.scores limit 1") == []
    _como(cx, None)
    _falla(cx, "select 1 from public.scores limit 1")
    _falla(cx, "select 1 from public.precio_cierre limit 1")


def test_el_hook_pone_rol_y_plan_en_el_token(cx):
    adm = _usuario(cx, rol="admin", pro=True)
    _sistema(cx)
    cx.execute("set local role supabase_auth_admin")
    evento = json.dumps({"user_id": str(adm), "claims": {"sub": str(adm), "aal": "aal1"}})
    claims = cx.execute("select liga.custom_access_token_hook(%s::jsonb) -> 'claims'",
                        (evento,)).fetchone()[0]
    assert claims["user_role"] == "admin" and claims["plan"] == "pro"


# ---- cobertura
# -----------------------------------------------------------------------------------------

def test_toda_tabla_tiene_rls_y_politicas(cx):
    _sistema(cx)
    sin = _filas(cx, """
        select n.nspname || '.' || c.relname from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname in ('liga', 'public') and c.relkind in ('r', 'p')
          and (not c.relrowsecurity
               or not exists (select 1 from pg_policies p
                              where p.schemaname = n.nspname and p.tablename = c.relname))""")
    assert sin == []


def test_ninguna_politica_de_escritura_abre_con_true(cx):
    _sistema(cx)
    abiertas = _filas(cx, """
        select schemaname || '.' || tablename || ' ' || policyname from pg_policies
        where schemaname in ('liga', 'public') and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
          and (coalesce(qual, '') = 'true' or coalesce(with_check, '') = 'true')""")
    assert abiertas == []


def test_anon_solo_lee_lo_publico(cx):
    _sistema(cx)
    concedido = {r[0] for r in _filas(cx, """
        select c.relname || ':' || p.privilege_type from pg_class c
        join pg_namespace n on n.oid = c.relnamespace,
        lateral (select unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) privilege_type) p
        where n.nspname = 'liga' and c.relkind in ('r', 'v')
          and has_table_privilege('anon', c.oid, p.privilege_type)""")}
    assert concedido == {f"{t}:SELECT" for t in (
        "perfiles", "temporadas", "jornadas", "estrategias", "inscripciones", "resultados",
        "premios_temporada", "v_clasificacion", "componentes_sp500",
        "v_pantallas_escaneos", "v_pantallas_escaneadas", "v_pantallas_fundamentales",
        "v_pantallas_posiciones", "v_pantallas_totales", "v_pantallas_nombres_referencia")}
    en_public = _filas(cx, """
        select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
          and has_table_privilege('anon', c.oid, 'SELECT')""")
    assert en_public == []


def test_funciones_security_definer_solo_para_quien_toca(cx):
    _sistema(cx)
    ejecutables = {(r[0], r[1]) for r in _filas(cx, """
        select p.proname, r.rolname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        cross join (values ('anon'), ('authenticated')) r(rolname)
        where n.nspname = 'liga' and p.prosecdef
          and has_function_privilege(r.rolname, p.oid, 'EXECUTE')""")}
    assert ejecutables == {
        ("actividad_publica", "anon"), ("actividad_publica", "authenticated"),
        ("authorize", "authenticated"), ("es_pro", "authenticated"),
        ("designar_premio", "authenticated"), ("puede_crear_liga", "authenticated"),
        ("puede_ver_posiciones", "authenticated"), ("es_miembro", "authenticated"),
        ("unirse_liga", "authenticated"), ("fijar_estrategia_liga", "authenticated"),
            ("registrar_visita", "authenticated"),
        ("exportar_visitas", "authenticated"),
        ("aceptar_terminos", "authenticated"), ("cuenta_pendiente", "authenticated"),
        ("ligas_incluidas", "authenticated"), ("email_de_usuario", "authenticated"),
        ("tiene_borrador", "authenticated"),
        ("visita_anterior", "authenticated"), ("novedades_desde", "authenticated"),
        ("marcar_novedades_vistas", "authenticated"), ("mis_cambios_desde", "authenticated"),
        ("cierres_de_mis_posiciones", "authenticated"),
        ("anotar_procedencia", "authenticated"), ("falta_aal2", "authenticated"),
    }


def test_intenciones_solo_admin_lee_y_sistema_escribe(cx):
    adm, usuario = _usuario(cx, rol="admin"), _usuario(cx)
    _sistema(cx)
    iid = cx.execute("insert into liga.intenciones_sin_regla (intencion, tipo, idioma) "
                     "values ('test-intencion', 'no_disponible', 'es') returning id").fetchone()[0]
    for persona, aal, visible in ((usuario, "aal2", False), (adm, "aal1", False),
                                  (adm, "aal2", True)):
        _como(cx, persona, aal=aal)
        assert bool(_filas(cx, "select id from liga.intenciones_sin_regla where id = %s",
                           (iid,))) == visible
        _falla(cx, "insert into liga.intenciones_sin_regla (intencion, tipo, idioma) "
                   "values ('otra', 'no_disponible', 'es')")
    _como(cx, None)
    _falla(cx, "select 1 from liga.intenciones_sin_regla")
    _sistema(cx)
    politica = _filas(cx, "select policyname, cmd from pg_policies "
                         "where schemaname = 'liga' and tablename = 'intenciones_sin_regla'")
    assert politica == [("admin", "SELECT")]


@pytest.mark.parametrize("tabla, politicas", [
    ("actualizaciones", {("propias", "SELECT"), ("crear", "INSERT"), ("admin", "SELECT")}),
    ("notas_frescas", {("admin", "SELECT")}),
    ("omega_alertas", {("admin", "SELECT")}),
    ("respuestas_frescas", {("admin", "SELECT")}),
    ("reglas_catalogo", {("admin", "SELECT")}),
])
def test_politicas_datos_de_hoy(cx, tabla, politicas):
    _sistema(cx)
    assert set(_filas(cx, "select policyname, cmd from pg_policies "
                          "where schemaname = 'liga' and tablename = %s", (tabla,))) == politicas
    assert _filas(cx, "select relrowsecurity from pg_class c join pg_namespace n "
                      "on n.oid = c.relnamespace where n.nspname = 'liga' "
                      "and c.relname = %s", (tabla,)) == [(True,)]


def test_actualizacion_propia_y_caches_solo_admin(cx):
    owner, other, admin = _usuario(cx), _usuario(cx), _usuario(cx, rol="admin")
    _como(cx, owner)
    aid = cx.execute("insert into liga.actualizaciones (usuario_id, estado, total) "
                     "values (%s, 'en_curso', 1) returning id", (owner,)).fetchone()[0]
    _falla(cx, "insert into liga.actualizaciones (usuario_id, estado, total) "
               "values (%s, 'en_curso', 1)", (other,))
    _falla(cx, "update liga.actualizaciones set estado = 'hecha' where id = %s", (aid,))
    _sistema(cx)
    cx.execute("insert into liga.notas_frescas "
               "(ticker, dia, jev_fundamentals, jev_valuation, jev_financing, jev_catalyst) "
               "values ('E14', current_date, 900, 800, 700, 600)")
    cx.execute("insert into liga.respuestas_frescas "
               "(pregunta_hash, ticker, dia, si, seguridad) "
               "values (%s, 'E14', current_date, true, 'alta')", ('a' * 64,))
    for uid in (owner, other, admin):
        _como(cx, uid, aal="aal2" if uid == admin else "aal1")
        assert bool(_filas(cx, "select id from liga.actualizaciones where id = %s", (aid,))) \
            == (uid in (owner, admin))
        for tabla in ("notas_frescas", "respuestas_frescas"):
            assert bool(_filas(cx, f"select ticker from liga.{tabla} where ticker = 'E14'")) \
                == (uid == admin)
    _como(cx, None)
    for tabla in ("actualizaciones", "notas_frescas", "respuestas_frescas"):
        _falla(cx, f"select 1 from liga.{tabla}")


def test_omega_alertas_solo_admin_lee(cx):
    usuario = _usuario(cx)
    admin = _usuario(cx, rol="admin")
    _sistema(cx)
    cx.execute("insert into liga.omega_alertas (senal_id, ticker, nace_en) "
               "values (-501, 'TEST', now())")
    _como(cx, usuario)
    assert _filas(cx, "select senal_id from liga.omega_alertas where senal_id = -501") == []
    _como(cx, admin, aal="aal2")
    assert _filas(cx, "select senal_id from liga.omega_alertas where senal_id = -501") == [(-501,)]
    _falla(cx, "insert into liga.omega_alertas (senal_id, ticker, nace_en) "
               "values (-502, 'TEST', now())")


def test_panel_usuarios_solo_admin_con_2fa(cx):
    normal = _usuario(cx)
    admin = _usuario(cx, rol="admin")
    otra = _usuario(cx)
    _sistema(cx)
    email = _filas(cx, "select email from auth.users where id = %s", (otra,))[0][0]

    _como(cx, normal)
    assert _filas(cx, "select id from liga.v_panel_usuarios") == []
    assert _filas(cx, "select liga.email_de_usuario(%s)", (otra,)) == [(None,)]

    _como(cx, admin, aal="aal1")
    assert _filas(cx, "select id from liga.v_panel_usuarios") == []
    assert _filas(cx, "select liga.email_de_usuario(%s)", (otra,)) == [(None,)]

    _como(cx, admin, aal="aal2")
    assert {(normal,), (admin,), (otra,)} <= set(
        _filas(cx, "select id from liga.v_panel_usuarios"))
    assert _filas(cx, "select liga.email_de_usuario(%s)", (otra,)) == [(email,)]


def test_vistas_del_panel_solo_las_ve_un_admin(cx):
    a = _usuario(cx)
    adm = _usuario(cx, rol="admin")
    _sistema(cx)
    cx.execute("insert into liga.visitas (usuario_id, session_id) values (%s, gen_random_uuid())",
               (a,))
    cx.execute("insert into liga.borradores (usuario_id, clave, contenido, revision) "
               "values (%s, 'nueva', '{}'::jsonb, 1)", (a,))
    vistas = ("v_admin_cohortes", "v_admin_visitas_dia", "v_admin_sin_estrategia",
              "v_admin_inactivas", "v_admin_nunca_apuntadas", "v_admin_reglas_usadas",
              "v_admin_vuelta", "v_admin_procedencia")
    _como(cx, a)
    for vista in vistas:
        assert _filas(cx, f"select count(*) from liga.{vista}") == [(0,)]  # noqa: S608
    assert _filas(cx, "select liga.tiene_borrador(%s)", (a,)) == [(False,)]
    _como(cx, adm, aal="aal2")
    assert _filas(cx, "select borrador from liga.v_admin_sin_estrategia where id = %s",
                  (a,)) == [(True,)]
    assert _filas(cx, "select visitas from liga.v_admin_inactivas where id = %s", (a,)) == [(1,)]
    _como(cx, None)
    for vista in vistas:
        _falla(cx, f"select 1 from liga.{vista}")  # noqa: S608


def test_procedencias_rls_escritura_y_reglas(cx):
    dueno, ajeno, adm = _usuario(cx), _usuario(cx), _usuario(cx, rol="admin")
    antigua = _usuario(cx)
    _sistema(cx)
    cx.execute("update liga.perfiles set creado = now() - interval '2 hours' where id = %s",
               (antigua,))

    # Sin escritura directa desde clientes ni llamada a la función interna.
    _como(cx, dueno)
    _falla(cx, "insert into liga.procedencias (usuario_id, plataforma) values (%s, 'web')",
           (dueno,))
    _falla(cx, "select liga.anotar_procedencia_de(%s, %s::jsonb)",
           (dueno, json.dumps({"plataforma": "web"})))

    _como(cx, None)
    _falla(cx, "select 1 from liga.procedencias")
    _falla(cx, "insert into liga.procedencias (usuario_id, plataforma) values (%s, 'web')",
           (dueno,))
    _falla(cx, "select liga.anotar_procedencia(%s::jsonb)", (json.dumps({"plataforma": "web"}),))

    # Primera anotación válida; la segunda no pisa.
    _como(cx, dueno)
    cx.execute("select liga.anotar_procedencia(%s::jsonb)", (json.dumps({
        "plataforma": "web", "idioma": "es", "ruta": "/screener",
        "referente": "www.google.es", "utm_source": "linkedin",
    }),))
    cx.execute("select liga.anotar_procedencia(%s::jsonb)", (json.dumps({
        "plataforma": "ios", "idioma": "en", "ruta": "/", "utm_source": "otro",
    }),))
    assert _filas(cx, "select plataforma, idioma, ruta, utm_source, creado_por "
                      "from liga.procedencias where usuario_id = %s", (dueno,)) == [
        ("web", "es", "/screener", "linkedin", dueno),
    ]
    _falla(cx, "update liga.procedencias set plataforma = 'ios' where usuario_id = %s", (dueno,))
    _falla(cx, "delete from liga.procedencias where usuario_id = %s", (dueno,))

    # Ajeno y admin sin 2FA no leen; admin con 2FA sí.
    _como(cx, ajeno)
    assert _filas(cx, "select usuario_id from liga.procedencias where usuario_id = %s",
                  (dueno,)) == []
    _como(cx, adm, aal="aal1")
    assert _filas(cx, "select usuario_id from liga.procedencias where usuario_id = %s",
                  (dueno,)) == []
    _como(cx, adm, aal="aal2")
    assert _filas(cx, "select plataforma from liga.procedencias where usuario_id = %s",
                  (dueno,)) == [("web",)]

    # Cuenta de más de 1 hora: ignorada tanto por cliente como por sistema.
    _como(cx, antigua)
    cx.execute("select liga.anotar_procedencia(%s::jsonb)", (json.dumps({"plataforma": "web"}),))
    _sistema(cx)
    cx.execute("select liga.anotar_procedencia_de(%s, %s::jsonb)",
               (antigua, json.dumps({"plataforma": "web"})))
    assert _filas(cx, "select usuario_id from liga.procedencias where usuario_id = %s",
                  (antigua,)) == []

    # Borrado en cascada al borrar la cuenta.
    cx.execute("delete from auth.users where id = %s", (dueno,))
    assert _filas(cx, "select usuario_id from liga.procedencias where usuario_id = %s",
                  (dueno,)) == []


def test_v_admin_procedencia_fuente_y_permisos(cx):
    adm = _usuario(cx, rol="admin")
    casos = [
        (_usuario(cx), {"plataforma": "web", "referente": "www.google.com",
                        "utm_source": "boletin"}, "boletin"),
        (_usuario(cx), {"plataforma": "web", "referente": "www.google.es"}, "google"),
        (_usuario(cx), {"plataforma": "web", "referente": "lnkd.in"}, "linkedin"),
        (_usuario(cx), {"plataforma": "web", "referente": "www.linkedin.com"}, "linkedin"),
        (_usuario(cx), {"plataforma": "web", "referente": "t.co"}, "x"),
        (_usuario(cx), {"plataforma": "web", "referente": "x.com"}, "x"),
        (_usuario(cx), {"plataforma": "web", "referente": "news.ycombinator.com"},
         "news.ycombinator.com"),
        (_usuario(cx), {"plataforma": "web", "referente": "interno"}, "directo"),
        (_usuario(cx), {"plataforma": "ios"}, "directo"),
        (_usuario(cx), None, "sin_dato"),
    ]
    _sistema(cx)
    for uid, payload, _ in casos:
        if payload is not None:
            cx.execute("select liga.anotar_procedencia_de(%s, %s::jsonb)",
                       (uid, json.dumps(payload)))

    _como(cx, casos[0][0])
    assert _filas(cx, "select count(*) from liga.v_admin_procedencia") == [(0,)]
    _como(cx, adm, aal="aal1")
    assert _filas(cx, "select count(*) from liga.v_admin_procedencia") == [(0,)]
    _como(cx, None)
    _falla(cx, "select 1 from liga.v_admin_procedencia")

    _como(cx, adm, aal="aal2")
    uids = [uid for uid, _, _ in casos]
    por_id = dict(_filas(cx, "select usuario_id, fuente from liga.v_admin_procedencia "
                             "where usuario_id = any(%s)", (uids,)))
    for uid, _, esperada in casos:
        assert por_id[uid] == esperada
