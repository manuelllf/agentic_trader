"""Corrección del dividendo del último día de la ronda: solo la última jornada cerrada, solo si
el dividendo explica la diferencia, en una transacción auditada. Sin `LIGA_TEST_DATABASE_URL`
se salta, como el resto de procesos."""

from __future__ import annotations

import os
import uuid
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal

import pytest

psycopg = pytest.importorskip("psycopg")

from sqlalchemy import create_engine, text  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app import precios  # noqa: E402
from app.liga import comparativa  # noqa: E402
from app.liga.models import Auditoria, Jornada  # noqa: E402
from app.liga.motor.rentabilidad import rentabilidad_cartera  # noqa: E402
from app.liga.procesos import cerrar, diario, dividendo  # noqa: E402
from app.liga.procesos.comun import ProcesoOcupado, candado  # noqa: E402

URL = os.environ.get("LIGA_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(
    not URL, reason="Sin BD de pruebas de la liga (LIGA_TEST_DATABASE_URL)")

BASE = date(2026, 11, 20)
MEDIA = date(2026, 11, 24)
FIN = date(2026, 11, 27)
SIGUIENTE = date(2026, 11, 30)


@pytest.fixture
def fabrica():
    engine = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1))
    conn = engine.connect()
    trans = conn.begin()

    def nueva() -> Session:
        return Session(bind=conn, join_transaction_mode="create_savepoint", autoflush=False,
                       expire_on_commit=False)

    try:
        yield nueva
    finally:
        trans.rollback()
        conn.close()
        engine.dispose()


def _usuario(db: Session) -> uuid.UUID:
    uid = uuid.uuid4()
    db.execute(text("insert into auth.users (id, email, email_confirmed_at) "
                    "values (:i, :e, now())"),
               {"i": uid, "e": f"{uid.hex[:12]}@prueba.local"})
    return uid


def _estrategia(db: Session, uid: uuid.UUID, nombre: str) -> tuple[uuid.UUID, int]:
    eid = db.execute(text(
        "insert into liga.estrategias (dueno_id, nombre, forma, dibujo, color1, color2, "
        "cada_dia_1) values (:u, :n, 'escudo', 'liso', '#0B6E68', '#FFFFFF', 'revisar') "
        "returning id"), {"u": uid, "n": nombre}).scalar()
    rid = db.execute(text(
        "insert into liga.recetas (estrategia_id, reglas, catalogo_version, peso_negocio, "
        "peso_precio, peso_deuda, peso_pronto, peso_pregunta, n_empresas, reparto, "
        "max_por_sector) values (:e, '[]', 1, 30, 20, 20, 0, 0, 5, 'igual', 2) returning id"),
        {"e": eid}).scalar()
    db.execute(text("update liga.estrategias set receta_id = :r, estado = 'apuntada' "
                    "where id = :e"), {"r": rid, "e": eid})
    return eid, rid


def _temporada(db: Session, nombre: str, cuenta: bool = False,
               estado: str = "en_juego") -> int:
    return db.execute(text(
        "insert into liga.temporadas (nombre, n_jornadas, cuenta, estado) "
        "values (:n, 12, :c, :e) returning id"),
        {"n": nombre, "c": cuenta, "e": estado}).scalar()


def _jornada(db: Session, temporada_id: int, numero: int, dia_base: date, dia_inicio: date,
             dia_fin: date, estado: str, sp: Decimal | None) -> int:
    return db.execute(text(
        "insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, dia_fin, "
        "cierre_inscripcion, estado, sp_rentabilidad) values (:t, :n, :b, :i, :f, :c, :e, :s) "
        "returning id"),
        {"t": temporada_id, "n": numero, "b": dia_base, "i": dia_inicio, "f": dia_fin,
         "c": datetime.combine(dia_fin, time(23), tzinfo=UTC), "e": estado,
         "s": sp}).scalar()


def _inscripcion(db: Session, jornada_id: int, eid: uuid.UUID, rid: int | None,
                 estado: str = "cerrada") -> int:
    return db.execute(text(
        "insert into liga.inscripciones (jornada_id, estrategia_id, receta_id, estado) "
        "values (:j, :e, :r, :e2) returning id"),
        {"j": jornada_id, "e": eid, "r": rid, "e2": estado}).scalar()


def _cartera(db: Session, inscripcion_id: int, posiciones: list[tuple[str, str]],
             rentabilidad: str) -> None:
    for ticker, peso in posiciones:
        db.execute(text("insert into liga.posiciones (inscripcion_id, ticker, peso) "
                        "values (:i, :t, :p)"), {"i": inscripcion_id, "t": ticker,
                                                 "p": Decimal(peso)})
    db.execute(text("insert into liga.resultados (inscripcion_id, rentabilidad) "
                    "values (:i, :r)"), {"i": inscripcion_id, "r": Decimal(rentabilidad)})


def _cierres(db: Session, ticker: str, filas: list[precios.Cierre]) -> None:
    precios.guardar(db, ticker, filas)


def _registro_cierre(db: Session, jornada_id: int,
                     dividendos: list[tuple[str, date, str]]) -> None:
    """La fila `proceso.cerrar` que deja el cierre: los dividendos que contó."""
    db.add(Auditoria(accion="proceso.cerrar", objeto=f"jornada:{jornada_id}",
                     detalle={"dividendos": [
                         {"ticker": t, "dia": d.isoformat(), "dividendo": a}
                         for t, d, a in dividendos]}))
    db.flush()


def _figuras(db: Session, jornada_id: int) -> tuple[Decimal | None, dict[int, Decimal], int]:
    sp = db.execute(text("select sp_rentabilidad from liga.jornadas where id = :j"),
                    {"j": jornada_id}).scalar()
    filas = dict(db.execute(text(
        "select r.inscripcion_id, r.rentabilidad from liga.resultados r "
        "join liga.inscripciones i on i.id = r.inscripcion_id where i.jornada_id = :j"),
        {"j": jornada_id}).all())
    n_audit = db.execute(text(
        "select count(*) from liga.auditoria where accion = 'proceso.dividendo' "
        "and objeto = :o"), {"o": f"jornada:{jornada_id}"}).scalar()
    return sp, {k: Decimal(str(v)) for k, v in filas.items()}, n_audit


def _ronda_spy(db: Session, temporada_id: int, numero: int, dia_base: date, dia_fin: date,
               sp_guardado: str, dividendo: float) -> int:
    """Una jornada cerrada con el S&P de la aceptación: 705,29 → 727,39."""
    jid = _jornada(db, temporada_id, numero, dia_base, dia_base + timedelta(days=3), dia_fin,
                   "cerrada", Decimal(sp_guardado))
    _cierres(db, "SPY", [precios.Cierre(dia_base, 705.29),
                         precios.Cierre(dia_fin, 727.39, dividendo=dividendo)])
    return jid


def _caso_au(db: Session, dividendo_fin: float = 0.71,
             con_registro: bool = True) -> tuple[int, int, int]:
    """La ronda de la aceptación: S&P sin el dividendo del último día y una estrategia con AU."""
    uid = _usuario(db)
    temporada_id = _temporada(db, "Pretemporada")
    jid = _ronda_spy(db, temporada_id, 5, BASE, FIN, "3.1335", 2.337)
    eid_a, rid_a = _estrategia(db, uid, "Con AU")
    eid_b, rid_b = _estrategia(db, uid, "Sin dividendo")
    ins_a = _inscripcion(db, jid, eid_a, rid_a)
    ins_b = _inscripcion(db, jid, eid_b, rid_b)
    _cartera(db, ins_a, [("AU", "22.9600"), ("BBB", "77.0400")], "11.9645")
    _cartera(db, ins_b, [("CCC", "100.0000")], "10.0000")
    _cierres(db, "AU", [precios.Cierre(BASE, 71.0),
                        precios.Cierre(FIN, 107.9981, dividendo=dividendo_fin)])
    # BBB queda plano en la cartera de AU; CCC da el +10 % de la otra estrategia.
    _cierres(db, "BBB", [precios.Cierre(BASE, 100.0), precios.Cierre(FIN, 100.0)])
    _cierres(db, "CCC", [precios.Cierre(BASE, 100.0), precios.Cierre(FIN, 110.0)])
    if con_registro:  # al cerrar no había llegado ningún dividendo del último día
        _registro_cierre(db, jid, [])
    return jid, ins_a, ins_b


def test_spy_y_estrategia_se_corrigen_una_sola_vez(fabrica) -> None:
    jid, ins_a, ins_b = _caso_au(fabrica())
    r = dividendo.ejecutar(fabrica)
    assert r["corregida"] is True
    with fabrica() as db:
        sp, filas, n_audit = _figuras(db, jid)
        assert sp == Decimal("3.4648")
        assert filas[ins_a] == Decimal("12.1941")
        assert filas[ins_b] == Decimal("10.0000")
        assert n_audit == 1
        detalle = db.execute(text(
            "select detalle from liga.auditoria where accion = 'proceso.dividendo'")).scalar()
        assert detalle["sp"] == {"antes": "3.1335", "despues": "3.4648"}
        assert detalle["correcciones"] == [
            {"inscripcion_id": ins_a, "nombre": "Con AU", "antes": "11.9645",
             "despues": "12.1941"}]
        # Ficha, clasificación, ligas privadas, MCP y widget leen estos mismos periodos.
        periodo = comparativa.periodos_cerrados(db, [])  # sin ids no hay consulta
        assert periodo == {}
    r2 = dividendo.ejecutar(fabrica)
    assert r2["corregida"] is False and r2["motivo"] == "sin_cambios"
    with fabrica() as db:
        sp, filas, n_audit = _figuras(db, jid)
        assert (sp, filas[ins_a], n_audit) == (Decimal("3.4648"), Decimal("12.1941"), 1)
        eid = str(db.execute(text(
            "select estrategia_id from liga.inscripciones where id = :i"),
            {"i": ins_a}).scalar())
        periodo = comparativa.periodos_cerrados(db, [eid])[eid][0]
        assert periodo["rentabilidad"] == Decimal("12.1941")
        assert periodo["sp500"] == Decimal("3.4648")


def test_vista_previa_no_escribe(fabrica) -> None:
    jid, ins_a, _ = _caso_au(fabrica())
    previa = dividendo.vista_previa(fabrica)
    assert previa["listo"] is True and previa["jornada_id"] == jid
    assert previa["sp"] == {"antes": "3.1335", "despues": "3.4648"}
    assert previa["correcciones"] == [
        {"inscripcion_id": ins_a, "nombre": "Con AU", "antes": "11.9645",
         "despues": "12.1941"}]
    with fabrica() as db:
        sp, filas, n_audit = _figuras(db, jid)
    assert (sp, filas[ins_a], n_audit) == (Decimal("3.1335"), Decimal("11.9645"), 0)


def test_sin_dividendo_no_toca_nada(fabrica) -> None:
    jid, ins_a, ins_b = _caso_au(fabrica(), dividendo_fin=0.0)
    with fabrica() as db:  # el S&P tampoco lleva dividendo en lo guardado
        _cierres(db, "SPY", [precios.Cierre(BASE, 705.29), precios.Cierre(FIN, 727.39)])
    assert dividendo.ejecutar(fabrica)["motivo"] == "sin_cambios"
    with fabrica() as db:
        sp, filas, n_audit = _figuras(db, jid)
    assert (sp, filas[ins_a], filas[ins_b], n_audit) == (
        Decimal("3.1335"), Decimal("11.9645"), Decimal("10.0000"), 0)


def test_dividendo_dentro_ya_contado_no_toca(fabrica) -> None:
    db = fabrica()
    uid = _usuario(db)
    temporada_id = _temporada(db, "Pretemporada")
    jid = _ronda_spy(db, temporada_id, 1, BASE, FIN, "3.1335", 0.0)
    eid, rid = _estrategia(db, uid, "Dividendo a media ronda")
    ins = _inscripcion(db, jid, eid, rid)
    serie = [precios.Cierre(BASE, 71.0), precios.Cierre(MEDIA, 80.0, dividendo=0.71),
             precios.Cierre(FIN, 107.9981)]
    guardado = rentabilidad_cartera([("AU", Decimal("22.9600")), ("BBB", Decimal("77.0400"))],
                                    {"AU": serie, "BBB": [precios.Cierre(BASE, 100.0),
                                                          precios.Cierre(FIN, 110.0)]},
                                    BASE, FIN)
    _cartera(db, ins, [("AU", "22.9600"), ("BBB", "77.0400")], str(guardado))
    _registro_cierre(db, jid, [("AU", MEDIA, "0.71")])  # el cierre sí lo contó
    _cierres(db, "AU", serie)
    _cierres(db, "BBB", [precios.Cierre(BASE, 100.0), precios.Cierre(FIN, 110.0)])
    assert dividendo.ejecutar(fabrica)["motivo"] == "sin_cambios"
    with fabrica() as db:
        sp, filas, n_audit = _figuras(db, jid)
    assert (sp, filas[ins], n_audit) == (Decimal("3.1335"), guardado, 0)


def test_revision_de_precio_sin_dividendo_solo_se_apunta(fabrica, monkeypatch) -> None:
    jid, ins_a, _ = _caso_au(fabrica(), dividendo_fin=0.0)
    avisos: list[tuple] = []
    monkeypatch.setattr(dividendo, "avisar_admin",
                        lambda db, t, c: avisos.append((t, c)))
    with fabrica() as db:  # ni SPY ni AU revisan su dividendo: solo cambia un precio
        _cierres(db, "SPY", [precios.Cierre(BASE, 705.29), precios.Cierre(FIN, 730.0)])
        _cierres(db, "AU", [precios.Cierre(BASE, 71.0), precios.Cierre(FIN, 109.0)])
    r = dividendo.ejecutar(fabrica)
    assert r["corregida"] is False and r["motivo"] == "revision_de_precio"
    assert avisos == []
    with fabrica() as db:
        sp, filas, n_audit = _figuras(db, jid)
    assert (sp, filas[ins_a], n_audit) == (Decimal("3.1335"), Decimal("11.9645"), 0)


def test_dividendo_y_revision_a_la_vez_no_toca_y_avisa(fabrica, monkeypatch) -> None:
    jid, ins_a, _ = _caso_au(fabrica())
    avisos: list[tuple] = []
    monkeypatch.setattr(dividendo, "avisar_admin",
                        lambda db, t, c: avisos.append((t, c)))
    with fabrica() as db:  # AU revisa precio y trae dividendo: sin dividendo no reproduce
        _cierres(db, "AU", [precios.Cierre(BASE, 71.0),
                            precios.Cierre(FIN, 109.0, dividendo=0.71)])
    previa = dividendo.vista_previa(fabrica)
    assert previa["listo"] is False
    r = dividendo.ejecutar(fabrica)
    assert r["corregida"] is False and r["motivo"] == "no_reproduce"
    assert len(avisos) == 1
    assert dividendo.ejecutar(fabrica)["corregida"] is False
    assert len(avisos) == 1  # una vez por ronda, no cada día
    with fabrica() as db:
        sp, filas, n_audit = _figuras(db, jid)
    assert (sp, filas[ins_a], n_audit) == (Decimal("3.1335"), Decimal("11.9645"), 0)


def test_rondas_antiguas_quedan_fuera(fabrica) -> None:
    db = fabrica()
    temporada_id = _temporada(db, "Pretemporada")
    vieja = _ronda_spy(db, temporada_id, 4, date(2026, 11, 13), date(2026, 11, 20),
                       "3.1335", 2.337)
    media_vieja = _ronda_spy(db, temporada_id, 5, BASE, FIN, "3.1335", 2.337)
    ultima = _ronda_spy(db, temporada_id, 8, date(2026, 11, 30), date(2026, 12, 4),
                        "3.1335", 2.337)
    for jid in (vieja, media_vieja, ultima):
        _registro_cierre(db, jid, [])
    assert dividendo.ejecutar(fabrica)["corregida"] is True
    with fabrica() as db:
        assert _figuras(db, vieja) == (Decimal("3.1335"), {}, 0)
        assert _figuras(db, media_vieja) == (Decimal("3.1335"), {}, 0)
        assert _figuras(db, ultima)[0] == Decimal("3.4648")


def test_cambio_de_temporada_31_de_diciembre(fabrica) -> None:
    db = fabrica()
    pretemporada = _temporada(db, "Pretemporada", estado="cerrada")
    temporada_1 = _temporada(db, "Temporada 1", cuenta=True, estado="en_juego")
    jid = _ronda_spy(db, pretemporada, 13, date(2026, 12, 24), date(2026, 12, 31),
                     "3.1335", 2.337)
    _registro_cierre(db, jid, [])
    uid = _usuario(db)
    eid, rid = _estrategia(db, uid, "De la pretemporada")
    ins = _inscripcion(db, jid, eid, rid)
    _cartera(db, ins, [("BBB", "100.0000")], "0.0000")
    _cierres(db, "BBB", [precios.Cierre(date(2026, 12, 24), 100.0),
                         precios.Cierre(date(2026, 12, 31), 100.0)])
    siguiente = _jornada(db, temporada_1, 1, date(2026, 12, 31), date(2027, 1, 4),
                         date(2027, 1, 8), "formada", None)
    ins_siguiente = _inscripcion(db, siguiente, eid, rid, estado="inscrita")
    db.execute(text("insert into liga.posiciones (inscripcion_id, ticker, peso) "
                    "values (:i, 'BBB', 100)"), {"i": ins_siguiente})
    db.commit()

    assert dividendo.ejecutar(fabrica)["corregida"] is True
    with fabrica() as db:
        sp, _, _ = _figuras(db, jid)
        assert sp == Decimal("3.4648")
        assert db.execute(text("select sp_rentabilidad from liga.jornadas where id = :j"),
                          {"j": siguiente}).scalar() is None
        assert db.execute(text("select estado from liga.temporadas where id = :t"),
                          {"t": temporada_1}).scalar() == "en_juego"
        assert db.execute(text("select estado from liga.temporadas where id = :t"),
                          {"t": pretemporada}).scalar() == "cerrada"
        assert list(db.execute(text(
            "select ticker from liga.posiciones where inscripcion_id = :i"),
            {"i": ins_siguiente}).scalars()) == ["BBB"]


def test_llega_el_segundo_dia(fabrica) -> None:
    jid, ins_a, _ = _caso_au(fabrica(), dividendo_fin=0.0)
    with fabrica() as db:
        _cierres(db, "SPY", [precios.Cierre(BASE, 705.29), precios.Cierre(FIN, 727.39)])
    assert dividendo.ejecutar(fabrica)["motivo"] == "sin_cambios"
    with fabrica() as db:  # la descarga siguiente ya trae los dividendos del último día
        _cierres(db, "SPY", [precios.Cierre(BASE, 705.29),
                             precios.Cierre(FIN, 727.39, dividendo=2.337)])
        _cierres(db, "AU", [precios.Cierre(BASE, 71.0),
                            precios.Cierre(FIN, 107.9981, dividendo=0.71)])
    assert dividendo.ejecutar(fabrica)["corregida"] is True
    with fabrica() as db:
        sp, filas, _ = _figuras(db, jid)
    assert (sp, filas[ins_a]) == (Decimal("3.4648"), Decimal("12.1941"))


def test_estrategia_retirada_tambien_se_corrige(fabrica) -> None:
    jid, ins_a, _ = _caso_au(fabrica())
    with fabrica() as db:
        db.execute(text("update liga.estrategias set estado = 'retirada' where id in "
                        "(select estrategia_id from liga.inscripciones where id = :i)"),
                   {"i": ins_a})
        db.commit()
    assert dividendo.ejecutar(fabrica)["corregida"] is True
    with fabrica() as db:
        _, filas, _ = _figuras(db, jid)
    assert filas[ins_a] == Decimal("12.1941")


def test_omega_solo_con_dividendo_en_sus_operaciones(fabrica) -> None:
    db = fabrica()
    temporada_id = _temporada(db, "Pretemporada")
    jid = _ronda_spy(db, temporada_id, 8, BASE, FIN, "3.1335", 0.0)
    _registro_cierre(db, jid, [])
    eid = db.execute(text(
        "insert into liga.estrategias (dueno_id, tipo, casa_clave, nombre, forma, dibujo, "
        "color1, color2, cada_dia_1) values (null, 'casa', 'omega', 'Omega', 'escudo', "
        "'liso', '#000000', '#FFFFFF', 'revisar') returning id")).scalar()
    ins = _inscripcion(db, jid, eid, None)
    # Sin posiciones: la tabla de Omega no está en liga.posiciones.
    db.execute(text("insert into liga.resultados (inscripcion_id, rentabilidad) "
                    "values (:i, 2.0000)"), {"i": ins})
    db.execute(text(
        "insert into liga.omega_operaciones (jornada_id, numero, ticker, entrada_dia, "
        "entrada_precio) values (:j, 1, 'OMG', :d, 100)"), {"j": jid, "d": MEDIA})
    _cierres(db, "OMG", [precios.Cierre(MEDIA, 100.0),
                         precios.Cierre(FIN, 110.0, dividendo=5.2)])
    db.commit()
    assert dividendo.ejecutar(fabrica)["corregida"] is True
    with fabrica() as db:
        _, filas, _ = _figuras(db, jid)
    assert filas[ins] == Decimal("3.0400")


def test_fallo_a_mitad_no_escribe_nada(fabrica, monkeypatch) -> None:
    jid, ins_a, _ = _caso_au(fabrica())

    def roto(db, accion, objeto, detalle, actor) -> None:
        raise RuntimeError("boom a mitad")

    monkeypatch.setattr(dividendo, "auditar", roto)
    with pytest.raises(RuntimeError):
        dividendo.ejecutar(fabrica)
    with fabrica() as db:
        sp, filas, n_audit = _figuras(db, jid)
    assert (sp, filas[ins_a], n_audit) == (Decimal("3.1335"), Decimal("11.9645"), 0)


def test_dos_ejecuciones_a_la_vez_no_corren(fabrica) -> None:
    _caso_au(fabrica())
    with candado("dividendo", fabrica):
        with pytest.raises(ProcesoOcupado):
            dividendo.ejecutar(fabrica)


def test_resultados_siguen_siendo_de_solo_anadir(fabrica) -> None:
    jid, ins_a, _ = _caso_au(fabrica())
    with fabrica() as db:
        with pytest.raises(Exception, match="solo añadir"):
            db.execute(text("update liga.resultados set rentabilidad = 0 "
                            "where inscripcion_id = :i"), {"i": ins_a})
        db.rollback()
        with pytest.raises(Exception, match="solo añadir"):
            db.execute(text("delete from liga.resultados where inscripcion_id = :i"),
                       {"i": ins_a})
        db.rollback()
        # La excepción de la migración 096: el sistema, con el distintivo local de la
        # transacción, sí puede rehacerla.
        db.execute(text("select set_config('app.corregir_resultados', '1', true)"))
        db.execute(text("update liga.resultados set rentabilidad = 12.1941 "
                        "where inscripcion_id = :i"), {"i": ins_a})
        fila = db.execute(text("select rentabilidad from liga.resultados "
                               "where inscripcion_id = :i"), {"i": ins_a}).scalar()
        assert fila == Decimal("12.1941")
        db.rollback()
        sp, filas, _ = _figuras(db, jid)
    assert (sp, filas[ins_a]) == (Decimal("3.1335"), Decimal("11.9645"))


def test_tras_la_descarga_diaria_se_corrige(fabrica, monkeypatch) -> None:
    jid = _caso_au(fabrica(), dividendo_fin=0.0)[0]
    with fabrica() as db:
        _cierres(db, "SPY", [precios.Cierre(BASE, 705.29), precios.Cierre(FIN, 727.39)])
    # La siguiente ronda ya está formada con los mismos valores: es lo que descarga el diario.
    db = fabrica()
    temporada_id = db.execute(text("select temporada_id from liga.jornadas where id = :j"),
                              {"j": jid}).scalar()
    ins_a, eid_a = db.execute(text(
        "select id, estrategia_id from liga.inscripciones where jornada_id = :j "
        "order by id limit 1"), {"j": jid}).one()
    rid = db.execute(text("select receta_id from liga.estrategias where id = :e"),
                     {"e": eid_a}).scalar()
    siguiente = _jornada(db, temporada_id, 6, FIN, SIGUIENTE, date(2026, 12, 4), "formada", None)
    ins_siguiente = _inscripcion(db, siguiente, eid_a, rid, estado="inscrita")
    for ticker, peso in (("AU", "22.9600"), ("BBB", "77.0400")):
        db.execute(text("insert into liga.posiciones (inscripcion_id, ticker, peso) "
                        "values (:i, :t, :p)"), {"i": ins_siguiente, "t": ticker,
                                                 "p": Decimal(peso)})
    db.commit()

    def descargar(tickers, desde):  # noqa: ANN001 — la fuente simulada ya consolida el dividendo
        series = {
            "SPY": [precios.Cierre(BASE, 705.29),
                    precios.Cierre(FIN, 727.39, dividendo=2.337),
                    precios.Cierre(SIGUIENTE, 730.0)],
            "AU": [precios.Cierre(BASE, 71.0),
                   precios.Cierre(FIN, 107.9981, dividendo=0.71),
                   precios.Cierre(SIGUIENTE, 108.5)],
            "BBB": [precios.Cierre(BASE, 100.0), precios.Cierre(FIN, 100.0),
                    precios.Cierre(SIGUIENTE, 101.0)],
            "CCC": [precios.Cierre(BASE, 100.0), precios.Cierre(FIN, 110.0),
                    precios.Cierre(SIGUIENTE, 111.0)],
        }
        return {t: series[t] for t in tickers if t in series}

    monkeypatch.setattr(precios, "descargar", descargar)
    resultado = diario.ejecutar(fabrica)
    assert resultado["dividendo"]["corregida"] is True
    with fabrica() as db:
        sp, filas, n_audit = _figuras(db, jid)
    assert (sp, filas[ins_a], n_audit) == (Decimal("3.4648"), Decimal("12.1941"), 1)


def test_sin_registro_del_cierre_no_corrige(fabrica) -> None:
    jid, ins_a, _ = _caso_au(fabrica(), con_registro=False)
    r = dividendo.ejecutar(fabrica)
    assert r["corregida"] is False and r["motivo"] == "sin_registro"
    assert dividendo.vista_previa(fabrica)["listo"] is False
    with fabrica() as db:
        sp, filas, n_audit = _figuras(db, jid)
    assert (sp, filas[ins_a], n_audit) == (Decimal("3.1335"), Decimal("11.9645"), 0)


def test_dividendo_interior_tardio_tambien_corrige(fabrica) -> None:
    db = fabrica()
    uid = _usuario(db)
    temporada_id = _temporada(db, "Pretemporada")
    jid = _ronda_spy(db, temporada_id, 5, BASE, FIN, "3.1335", 0.0)
    _registro_cierre(db, jid, [])
    eid, rid = _estrategia(db, uid, "Con AU")
    ins = _inscripcion(db, jid, eid, rid)
    _cartera(db, ins, [("AU", "22.9600"), ("BBB", "77.0400")], "11.9645")
    # El dividendo llega tarde en un día interior; el de la base no cuenta, como en el cierre.
    _cierres(db, "AU", [precios.Cierre(BASE, 71.0, dividendo=9.99),
                        precios.Cierre(MEDIA, 80.0, dividendo=0.71),
                        precios.Cierre(FIN, 107.9981)])
    _cierres(db, "BBB", [precios.Cierre(BASE, 100.0), precios.Cierre(FIN, 100.0)])
    assert dividendo.ejecutar(fabrica)["corregida"] is True
    with fabrica() as db:
        sp, filas, _ = _figuras(db, jid)
    assert (sp, filas[ins]) == (Decimal("3.1335"), Decimal("12.2744"))


def test_dividendo_cambiado_no_corrige_y_avisa_una_vez(fabrica, monkeypatch) -> None:
    db = fabrica()
    uid = _usuario(db)
    temporada_id = _temporada(db, "Pretemporada")
    jid = _ronda_spy(db, temporada_id, 5, BASE, FIN, "3.1335", 0.0)
    _registro_cierre(db, jid, [("AU", FIN, "0.71")])  # el cierre contó 0,71 y ahora no está
    eid, rid = _estrategia(db, uid, "Con AU")
    ins = _inscripcion(db, jid, eid, rid)
    _cartera(db, ins, [("AU", "22.9600"), ("BBB", "77.0400")], "12.1941")
    _cierres(db, "AU", [precios.Cierre(BASE, 71.0), precios.Cierre(FIN, 107.9981)])
    _cierres(db, "BBB", [precios.Cierre(BASE, 100.0), precios.Cierre(FIN, 100.0)])
    avisos: list[tuple] = []
    monkeypatch.setattr(dividendo, "avisar_admin", lambda db, t, c: avisos.append((t, c)))
    r = dividendo.ejecutar(fabrica)
    assert r["corregida"] is False and r["motivo"] == "dividendos_cambiados"
    assert dividendo.ejecutar(fabrica)["corregida"] is False
    assert len(avisos) == 1
    with fabrica() as db:
        sp, filas, n_audit = _figuras(db, jid)
        aviso = db.execute(text(
            "select count(*) from liga.auditoria where accion = 'proceso.dividendo.aviso' "
            "and objeto = :o"), {"o": f"jornada:{jid}"}).scalar()
    assert (sp, filas[ins], n_audit, aviso) == (Decimal("3.1335"), Decimal("12.1941"), 0, 1)


def test_cierre_registra_los_dividendos_que_cuenta(fabrica, monkeypatch) -> None:
    db = fabrica()
    uid = _usuario(db)
    temporada_id = _temporada(db, "Pretemporada")
    jid = _jornada(db, temporada_id, 5, BASE, date(2026, 11, 23), FIN, "formada", None)
    eid, rid = _estrategia(db, uid, "Con AU")
    ins = _inscripcion(db, jid, eid, rid, estado="inscrita")
    for ticker, peso in (("AU", "22.9600"), ("BBB", "77.0400")):
        db.execute(text("insert into liga.posiciones (inscripcion_id, ticker, peso) "
                        "values (:i, :t, :p)"), {"i": ins, "t": ticker, "p": Decimal(peso)})
    series = {
        "SPY": [precios.Cierre(BASE, 705.29), precios.Cierre(MEDIA, 710.0),
                precios.Cierre(FIN, 727.39)],
        "AU": [precios.Cierre(BASE, 71.0), precios.Cierre(MEDIA, 80.0, dividendo=0.71),
               precios.Cierre(FIN, 107.9981)],
        "BBB": [precios.Cierre(BASE, 100.0), precios.Cierre(FIN, 100.0)],
    }
    monkeypatch.setattr(precios, "descargar",
                        lambda tickers, desde: {t: series[t] for t in tickers if t in series})
    cerrar.ejecutar(jid, fabrica)
    with fabrica() as db:
        sp, filas, _ = _figuras(db, jid)
        detalle = db.execute(text(
            "select detalle from liga.auditoria where accion = 'proceso.cerrar' "
            "and objeto = :o"), {"o": f"jornada:{jid}"}).scalar()
    assert (sp, filas[ins]) == (Decimal("3.1335"), Decimal("12.2744"))
    assert detalle["dividendos"] == [
        {"ticker": "AU", "dia": "2026-11-24", "dividendo": "0.71"}]
    with fabrica() as db:  # luego llega el del último día
        _cierres(db, "AU", [precios.Cierre(BASE, 71.0),
                            precios.Cierre(MEDIA, 80.0, dividendo=0.71),
                            precios.Cierre(FIN, 107.9981, dividendo=0.71)])
    assert dividendo.ejecutar(fabrica)["corregida"] is True
    with fabrica() as db:
        _, filas, _ = _figuras(db, jid)
    assert filas[ins] == Decimal("12.5060")


def test_la_descarga_pide_tambien_la_ultima_ronda_cerrada(fabrica, monkeypatch) -> None:
    jid, ins_a, _ = _caso_au(fabrica())
    with fabrica() as db:
        assert diario._inicios_cerrada(db)["AU"] == BASE
        assert diario._inicios_cerrada(db)["SPY"] == BASE
        assert "AU" not in diario._inicios(db)
    pedidos: list[str] = []

    def descargar(tickers, desde):  # noqa: ANN001 — fuente simulada con el dividendo ya puesto
        pedidos.extend(tickers)
        series = {
            "SPY": [precios.Cierre(BASE, 705.29),
                    precios.Cierre(FIN, 727.39, dividendo=2.337)],
            "AU": [precios.Cierre(BASE, 71.0),
                   precios.Cierre(FIN, 107.9981, dividendo=0.71)],
            "BBB": [precios.Cierre(BASE, 100.0), precios.Cierre(FIN, 100.0)],
            "CCC": [precios.Cierre(BASE, 100.0), precios.Cierre(FIN, 110.0)],
        }
        return {t: series[t] for t in tickers if t in series}

    monkeypatch.setattr(precios, "descargar", descargar)
    resultado = diario.ejecutar(fabrica)
    assert "AU" in pedidos
    assert resultado["dividendo"]["corregida"] is True
    with fabrica() as db:
        _, filas, _ = _figuras(db, jid)
    assert filas[ins_a] == Decimal("12.1941")


def test_si_la_siguiente_ronda_cierra_ya_no_escribe(fabrica) -> None:
    jid, ins_a, _ = _caso_au(fabrica())
    assert dividendo.vista_previa(fabrica)["listo"] is True
    db = fabrica()
    temporada_id = db.execute(text("select temporada_id from liga.jornadas where id = :j"),
                              {"j": jid}).scalar()
    nueva = _jornada(db, temporada_id, 6, FIN, SIGUIENTE, date(2026, 12, 4), "cerrada",
                     Decimal("0.3586"))
    _registro_cierre(db, nueva, [])
    _cierres(db, "SPY", [precios.Cierre(date(2026, 12, 4), 730.0)])
    db.commit()
    assert dividendo.ejecutar(fabrica)["corregida"] is False
    with fabrica() as db:
        sp, filas, n_audit = _figuras(db, jid)
    assert (sp, filas[ins_a], n_audit) == (Decimal("3.1335"), Decimal("11.9645"), 0)


def test_el_candado_del_cierre_para_la_correccion(fabrica) -> None:
    jid, ins_a, _ = _caso_au(fabrica())
    with candado("cerrar", fabrica), pytest.raises(ProcesoOcupado):
        dividendo.ejecutar(fabrica)
    with fabrica() as db:
        sp, filas, n_audit = _figuras(db, jid)
    assert (sp, filas[ins_a], n_audit) == (Decimal("3.1335"), Decimal("11.9645"), 0)


def test_fallo_al_escribir_avisa_una_vez_y_no_rompe(fabrica, monkeypatch) -> None:
    jid, ins_a, _ = _caso_au(fabrica())
    avisos: list[tuple] = []
    monkeypatch.setattr(dividendo, "avisar_admin", lambda db, t, c: avisos.append((t, c)))

    def roto(db, resumen) -> None:  # noqa: ANN001 — como si faltara la migración 096
        raise RuntimeError("liga.resultados es de solo añadir")

    monkeypatch.setattr(dividendo, "_aplicar", roto)
    with pytest.raises(RuntimeError):
        dividendo.ejecutar(fabrica)
    assert len(avisos) == 1
    assert dividendo.tras_descarga(fabrica) is None
    assert len(avisos) == 1
    with fabrica() as db:
        sp, filas, n_audit = _figuras(db, jid)
        aviso = db.execute(text(
            "select count(*) from liga.auditoria where accion = 'proceso.dividendo.aviso' "
            "and objeto = :o"), {"o": f"jornada:{jid}"}).scalar()
    assert (sp, filas[ins_a], n_audit, aviso) == (Decimal("3.1335"), Decimal("11.9645"), 0, 1)


def test_dividendo_subido_tras_el_cierre_no_corrige(fabrica, monkeypatch) -> None:
    db = fabrica()
    uid = _usuario(db)
    temporada_id = _temporada(db, "Pretemporada")
    jid = _ronda_spy(db, temporada_id, 5, BASE, FIN, "3.4648", 2.337)
    _registro_cierre(db, jid, [("SPY", FIN, "2.337"), ("AU", FIN, "0.71")])
    eid, rid = _estrategia(db, uid, "Con AU")
    ins = _inscripcion(db, jid, eid, rid)
    _cartera(db, ins, [("AU", "22.9600"), ("BBB", "77.0400")], "12.1941")
    # La fuente sube AU de 0,71 a 1,0 después del cierre: la cifra oficial ya era buena.
    _cierres(db, "AU", [precios.Cierre(BASE, 71.0),
                        precios.Cierre(FIN, 107.9981, dividendo=1.0)])
    _cierres(db, "BBB", [precios.Cierre(BASE, 100.0), precios.Cierre(FIN, 100.0)])
    avisos: list[tuple] = []
    monkeypatch.setattr(dividendo, "avisar_admin", lambda db, t, c: avisos.append((t, c)))
    r = dividendo.ejecutar(fabrica)
    assert r["corregida"] is False and r["motivo"] == "dividendos_cambiados"
    assert dividendo.ejecutar(fabrica)["corregida"] is False
    assert len(avisos) == 1
    with fabrica() as db:
        sp, filas, n_audit = _figuras(db, jid)
    assert (sp, filas[ins], n_audit) == (Decimal("3.4648"), Decimal("12.1941"), 0)


def test_nuevo_dividendo_con_otro_cambiado_no_corrige(fabrica, monkeypatch) -> None:
    db = fabrica()
    uid = _usuario(db)
    temporada_id = _temporada(db, "Pretemporada")
    jid = _ronda_spy(db, temporada_id, 5, BASE, FIN, "3.1335", 0.0)
    _registro_cierre(db, jid, [("AU", FIN, "0.71")])
    eid_a, rid_a = _estrategia(db, uid, "Con AU")
    eid_b, rid_b = _estrategia(db, uid, "Con CCC")
    ins_a = _inscripcion(db, jid, eid_a, rid_a)
    ins_b = _inscripcion(db, jid, eid_b, rid_b)
    _cartera(db, ins_a, [("AU", "22.9600"), ("BBB", "77.0400")], "12.1941")
    _cartera(db, ins_b, [("CCC", "100.0000")], "10.0000")
    _cierres(db, "AU", [precios.Cierre(BASE, 71.0),
                        precios.Cierre(FIN, 107.9981, dividendo=0.80)])
    _cierres(db, "BBB", [precios.Cierre(BASE, 100.0), precios.Cierre(FIN, 100.0)])
    _cierres(db, "CCC", [precios.Cierre(BASE, 100.0),
                         precios.Cierre(FIN, 110.0, dividendo=1.0)])
    avisos: list[tuple] = []
    monkeypatch.setattr(dividendo, "avisar_admin", lambda db, t, c: avisos.append((t, c)))
    r = dividendo.ejecutar(fabrica)
    assert r["corregida"] is False and r["motivo"] == "dividendos_cambiados"
    assert len(avisos) == 1
    with fabrica() as db:
        _, filas, n_audit = _figuras(db, jid)
    assert (filas[ins_a], filas[ins_b], n_audit) == (
        Decimal("12.1941"), Decimal("10.0000"), 0)


def test_calcular_devuelve_solo_los_dividendos_usados(fabrica) -> None:
    db = fabrica()
    uid = _usuario(db)
    temporada_id = _temporada(db, "Pretemporada")
    jid = _ronda_spy(db, temporada_id, 5, BASE, FIN, "3.1335", 0.0)
    eid_o = db.execute(text(
        "insert into liga.estrategias (dueno_id, tipo, casa_clave, nombre, forma, dibujo, "
        "color1, color2, cada_dia_1) values (null, 'casa', 'omega', 'Omega', 'escudo', "
        "'liso', '#000000', '#FFFFFF', 'revisar') returning id")).scalar()
    _inscripcion(db, jid, eid_o, None)
    db.execute(text(
        "insert into liga.omega_operaciones (jornada_id, numero, ticker, entrada_dia, "
        "entrada_precio, salida_dia, salida_precio, motivo) "
        "values (:j, 1, 'OMG', :d, 100, :s, 105, 'objetivo')"),
        {"j": jid, "d": MEDIA, "s": date(2026, 11, 25)})
    _cierres(db, "OMG", [precios.Cierre(MEDIA, 100.0), precios.Cierre(date(2026, 11, 25), 105.0),
                         precios.Cierre(FIN, 110.0, dividendo=5.2)])
    eid, rid = _estrategia(db, uid, "Con AU")
    ins = _inscripcion(db, jid, eid, rid)
    _cartera(db, ins, [("AU", "100.0000")], "0.0000")
    _cierres(db, "AU", [precios.Cierre(BASE, 71.0),
                        precios.Cierre(MEDIA, 80.0, dividendo=0.71),
                        precios.Cierre(FIN, 107.9981)])
    from app.liga.models import Jornada as ModeloJornada

    calculo = diario.calcular(db, db.get(ModeloJornada, jid), FIN)
    assert calculo["dividendos"] == [
        {"ticker": "AU", "dia": MEDIA, "dividendo": Decimal("0.71")}]


def test_si_anotar_falla_el_cierre_sigue_sin_registro(fabrica, monkeypatch) -> None:
    db = fabrica()
    uid = _usuario(db)
    temporada_id = _temporada(db, "Pretemporada")
    jid = _jornada(db, temporada_id, 5, BASE, date(2026, 11, 23), FIN, "formada", None)
    eid, rid = _estrategia(db, uid, "Con AU")
    ins = _inscripcion(db, jid, eid, rid, estado="inscrita")
    for ticker, peso in (("AU", "22.9600"), ("BBB", "77.0400")):
        db.execute(text("insert into liga.posiciones (inscripcion_id, ticker, peso) "
                        "values (:i, :t, :p)"), {"i": ins, "t": ticker, "p": Decimal(peso)})
    series = {
        "SPY": [precios.Cierre(BASE, 705.29), precios.Cierre(FIN, 727.39)],
        "AU": [precios.Cierre(BASE, 71.0), precios.Cierre(FIN, 107.9981)],
        "BBB": [precios.Cierre(BASE, 100.0), precios.Cierre(FIN, 100.0)],
    }
    monkeypatch.setattr(precios, "descargar",
                        lambda tickers, desde: {t: series[t] for t in tickers if t in series})
    original = cerrar.auditar
    llamadas = {"n": 0}

    def roto(db, accion, objeto, detalle, actor) -> None:
        llamadas["n"] += 1
        if llamadas["n"] == 1:
            raise RuntimeError("fallo forzado al anotar el registro")
        return original(db, accion, objeto, detalle, actor)

    monkeypatch.setattr(cerrar, "auditar", roto)
    cerrar.ejecutar(jid, fabrica)
    with fabrica() as db:
        sp, filas, _ = _figuras(db, jid)
        detalle = db.execute(text(
            "select detalle from liga.auditoria where accion = 'proceso.cerrar' "
            "and objeto = :o"), {"o": f"jornada:{jid}"}).scalar()
    assert (sp, filas[ins]) == (Decimal("3.1335"), Decimal("11.9645"))
    assert detalle is not None and "dividendos" not in detalle


def test_el_cierre_gana_si_llega_con_la_correccion_en_curso(fabrica, monkeypatch) -> None:
    jid, ins_a, _ = _caso_au(fabrica())
    db = fabrica()
    temporada_id = db.execute(text("select temporada_id from liga.jornadas where id = :j"),
                              {"j": jid}).scalar()
    eid_a = db.execute(text("select estrategia_id from liga.inscripciones where id = :i"),
                       {"i": ins_a}).scalar()
    rid = db.execute(text("select receta_id from liga.estrategias where id = :e"),
                     {"e": eid_a}).scalar()
    nueva = _jornada(db, temporada_id, 6, FIN, SIGUIENTE, date(2026, 12, 4), "formada", None)
    ins_nueva = _inscripcion(db, nueva, eid_a, rid, estado="inscrita")
    for ticker, peso in (("AU", "22.9600"), ("BBB", "77.0400")):
        db.execute(text("insert into liga.posiciones (inscripcion_id, ticker, peso) "
                        "values (:i, :t, :p)"), {"i": ins_nueva, "t": ticker,
                                                 "p": Decimal(peso)})
    series = {
        "SPY": [precios.Cierre(BASE, 705.29), precios.Cierre(FIN, 727.39, dividendo=2.337),
                precios.Cierre(date(2026, 12, 4), 730.0)],
        "AU": [precios.Cierre(BASE, 71.0), precios.Cierre(FIN, 107.9981, dividendo=0.71),
               precios.Cierre(date(2026, 12, 4), 108.0)],
        "BBB": [precios.Cierre(BASE, 100.0), precios.Cierre(FIN, 100.0),
                precios.Cierre(date(2026, 12, 4), 100.0)],
    }
    monkeypatch.setattr(precios, "descargar",
                        lambda tickers, desde: {t: series[t] for t in tickers if t in series})
    original = dividendo._preparar
    hechas = {"n": 0}

    def envoltorio(db, j):  # noqa: ANN001 — el cierre llega mientras la corrección evalúa
        ev, resumen = original(db, j)
        if hechas["n"] == 0:
            hechas["n"] += 1
            cerrar.ejecutar(nueva, fabrica)
            db.commit()  # misma conexión en pruebas: que el cierre no se deshaga al cerrar
        return ev, resumen

    monkeypatch.setattr(dividendo, "_preparar", envoltorio)
    r = dividendo.ejecutar(fabrica)
    assert r["corregida"] is False and r["motivo"] == "no_es_la_ultima"
    with fabrica() as db:
        sp, filas, n_audit = _figuras(db, jid)
        estado_nueva = db.execute(text("select estado from liga.jornadas where id = :j"),
                                  {"j": nueva}).scalar()
    assert (sp, filas[ins_a], n_audit) == (Decimal("3.1335"), Decimal("11.9645"), 0)
    assert estado_nueva == "cerrada"


def test_ticker_muerto_en_la_cerrada_no_tumba_el_diario(fabrica, monkeypatch) -> None:
    jid, ins_a, _ = _caso_au(fabrica(), dividendo_fin=0.0)
    with fabrica() as db:  # hoy aún no ha llegado ningún dividendo del último día
        _cierres(db, "SPY", [precios.Cierre(BASE, 705.29), precios.Cierre(FIN, 727.39)])
    db = fabrica()
    temporada_id = db.execute(text("select temporada_id from liga.jornadas where id = :j"),
                              {"j": jid}).scalar()
    eid_a = db.execute(text("select estrategia_id from liga.inscripciones where id = :i"),
                       {"i": ins_a}).scalar()
    rid = db.execute(text("select receta_id from liga.estrategias where id = :e"),
                     {"e": eid_a}).scalar()
    siguiente = _jornada(db, temporada_id, 6, FIN, SIGUIENTE, date(2026, 12, 4), "formada", None)
    ins_siguiente = _inscripcion(db, siguiente, eid_a, rid, estado="inscrita")
    db.execute(text("insert into liga.posiciones (inscripcion_id, ticker, peso) "
                    "values (:i, 'BBB', 100)"), {"i": ins_siguiente})
    db.commit()

    def descargar(tickers, desde):  # noqa: ANN001 — como si AU hubiera desaparecido de la fuente
        if "AU" in tickers:
            raise RuntimeError("ticker ausente")
        series = {
            "SPY": [precios.Cierre(FIN, 727.39), precios.Cierre(SIGUIENTE, 730.0)],
            "BBB": [precios.Cierre(FIN, 100.0), precios.Cierre(SIGUIENTE, 101.0)],
            "CCC": [precios.Cierre(FIN, 110.0), precios.Cierre(SIGUIENTE, 111.0)],
        }
        return {t: series[t] for t in tickers if t in series}

    monkeypatch.setattr(precios, "descargar", descargar)
    resultado = diario.ejecutar(fabrica)
    assert resultado["ultima_cerrada"] == {"error": True}
    with fabrica() as db:
        bbb_siguiente = db.execute(text(
            "select cierre from precio_cierre where ticker = 'BBB' and dia = :d"),
            {"d": SIGUIENTE}).scalar()
        sp, filas, _ = _figuras(db, jid)
    assert bbb_siguiente == Decimal("101.0000")
    assert (sp, filas[ins_a]) == (Decimal("3.1335"), Decimal("11.9645"))


# --- Lo que anota el cierre en Omega es exactamente lo que su cálculo suma -------------------
# Días de diciembre: base vie 4, entrada lun 7, medio mié 9 y fin vie 11.
B12, E12, M12, F12 = date(2026, 12, 4), date(2026, 12, 7), date(2026, 12, 9), date(2026, 12, 11)


def _omega_casa(db: Session, jid: int) -> int:
    eid = db.execute(text(
        "insert into liga.estrategias (dueno_id, tipo, casa_clave, nombre, forma, dibujo, "
        "color1, color2, cada_dia_1) values (null, 'casa', 'omega', 'Omega', 'escudo', "
        "'liso', '#000000', '#FFFFFF', 'revisar') returning id")).scalar()
    return _inscripcion(db, jid, eid, None)


def _calculo_omega(db: Session, ops: list[tuple], serie: list[precios.Cierre]):
    temporada_id = _temporada(db, "Pretemporada")
    jid = _jornada(db, temporada_id, 8, B12, E12, F12, "cerrada", Decimal("0.0000"))
    ins = _omega_casa(db, jid)
    db.execute(text("insert into liga.resultados (inscripcion_id, rentabilidad) "
                    "values (:i, 0)"), {"i": ins})
    for numero, entrada, precio_e, salida, precio_s in ops:
        db.execute(text(
            "insert into liga.omega_operaciones (jornada_id, numero, ticker, entrada_dia, "
            "entrada_precio, salida_dia, salida_precio, motivo) "
            "values (:j, :n, 'OMG', :e, :pe, :s, :ps, :m)"),
            {"j": jid, "n": numero, "e": entrada, "pe": precio_e, "s": salida, "ps": precio_s,
             "m": "objetivo" if salida else None})
    _cierres(db, "SPY", [precios.Cierre(B12, 100.0), precios.Cierre(F12, 100.0)])
    _cierres(db, "OMG", serie)
    calculo = diario.calcular(db, db.get(Jornada, jid), F12)
    fila = next(f for f in calculo["filas"] if f["casa_clave"] == "omega")
    return fila["rentabilidad"], calculo["dividendos"]


def test_registro_omega_no_cuenta_el_dividendo_del_dia_de_entrada(fabrica) -> None:
    rent, dividendos = _calculo_omega(
        fabrica(), [(1, E12, 100, None, None)],
        [precios.Cierre(E12, 100.0, dividendo=5.0), precios.Cierre(F12, 110.0)])
    assert (rent, dividendos) == (Decimal("2.0000"), [])


def test_registro_omega_cuenta_el_dividendo_de_un_dia_interior(fabrica) -> None:
    rent, dividendos = _calculo_omega(
        fabrica(), [(1, E12, 100, None, None)],
        [precios.Cierre(E12, 100.0), precios.Cierre(M12, 105.0, dividendo=2.0),
         precios.Cierre(F12, 110.0)])
    assert (rent, dividendos) == (
        Decimal("2.4190"), [{"ticker": "OMG", "dia": M12, "dividendo": Decimal("2.0")}])


def test_registro_omega_cuenta_el_dividendo_del_dia_de_salida(fabrica) -> None:
    rent, dividendos = _calculo_omega(
        fabrica(), [(1, E12, 100, M12, 105)],
        [precios.Cierre(E12, 100.0), precios.Cierre(M12, 105.0, dividendo=2.0),
         precios.Cierre(F12, 110.0, dividendo=5.0)])
    assert (rent, dividendos) == (
        Decimal("1.4000"), [{"ticker": "OMG", "dia": M12, "dividendo": Decimal("2.0")}])


def test_registro_omega_entrada_y_salida_el_mismo_dia_no_cuenta(fabrica) -> None:
    rent, dividendos = _calculo_omega(
        fabrica(), [(1, M12, 100, M12, 100)],
        [precios.Cierre(M12, 100.0, dividendo=3.0), precios.Cierre(F12, 110.0)])
    assert (rent, dividendos) == (Decimal("0.0000"), [])


def test_registro_omega_venta_y_recompra_el_mismo_dia_cuenta_una_vez(fabrica) -> None:
    rent, dividendos = _calculo_omega(
        fabrica(), [(1, E12, 100, M12, 105), (2, M12, 105, None, None)],
        [precios.Cierre(E12, 100.0), precios.Cierre(M12, 105.0, dividendo=2.0),
         precios.Cierre(F12, 110.0)])
    assert (rent, dividendos) == (
        Decimal("2.3524"), [{"ticker": "OMG", "dia": M12, "dividendo": Decimal("2.0")}])


def test_dividendo_de_entrada_retirado_no_bloquea_al_spy(fabrica, monkeypatch) -> None:
    """El caso de la revisión: el dividendo del día de entrada nunca se contó, así que su
    retirada no bloquea la llegada tardía del S&P."""
    db = fabrica()
    temporada_id = _temporada(db, "Pretemporada")
    jid = _jornada(db, temporada_id, 8, B12, E12, F12, "cerrada", Decimal("0.0000"))
    _registro_cierre(db, jid, [])  # el cierre no anotó ni el de entrada de Omega ni el del S&P
    ins = _omega_casa(db, jid)
    db.execute(text("insert into liga.resultados (inscripcion_id, rentabilidad) "
                    "values (:i, 2.0000)"), {"i": ins})
    db.execute(text(
        "insert into liga.omega_operaciones (jornada_id, numero, ticker, entrada_dia, "
        "entrada_precio, salida_dia, salida_precio, motivo) "
        "values (:j, 1, 'OMG', :e, 100, :s, 110, 'objetivo')"), {"j": jid, "e": E12, "s": F12})
    _cierres(db, "SPY", [precios.Cierre(B12, 100.0), precios.Cierre(F12, 100.0)])
    _cierres(db, "OMG", [precios.Cierre(E12, 100.0, dividendo=5.0),
                         precios.Cierre(F12, 110.0)])
    db.commit()
    # Después la fuente quita el dividendo de entrada (que nunca sumó) y llega el del S&P.
    _cierres(db, "OMG", [precios.Cierre(E12, 100.0), precios.Cierre(F12, 110.0)])
    _cierres(db, "SPY", [precios.Cierre(B12, 100.0),
                         precios.Cierre(F12, 100.0, dividendo=5.0)])
    avisos: list[tuple] = []
    monkeypatch.setattr(dividendo, "avisar_admin", lambda db, t, c: avisos.append((t, c)))
    r = dividendo.ejecutar(fabrica)
    assert r["corregida"] is True and avisos == []
    with fabrica() as db:
        sp, filas, n_audit = _figuras(db, jid)
    assert (sp, filas[ins], n_audit) == (Decimal("5.0000"), Decimal("2.0000"), 1)
