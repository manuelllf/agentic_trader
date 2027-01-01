"""Cargador de precios de todas las empresas: con proveedor falso, sin red ni Postgres."""

from __future__ import annotations

from datetime import date, datetime, timedelta

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import precios
from app.liga import precios_carga as pc
from app.liga import rutas_seguimiento as rs
from app.liga.procesos.comun import _HILOS, ErrorProceso, ProcesoOcupado
from app.models import Base, Foto, FundamentalsSnapshot, PrecioCierre

AHORA = datetime(2026, 12, 18, 17, 0, tzinfo=rs.TZ_NUEVA_YORK)
ESPERADA = date(2026, 12, 18)


def _dias(desde: date, hasta: date = ESPERADA) -> list[date]:
    salida = []
    dia = desde
    while dia <= hasta:
        if dia.weekday() < 5:
            salida.append(dia)
        dia += timedelta(days=1)
    return salida


def _filas_provider(desde: date, precio: float = 100.0) -> list[precios.Cierre]:
    return [precios.Cierre(d, precio) for d in _dias(desde)]


@pytest.fixture
def fabrica(monkeypatch):  # noqa: ANN001, ANN202
    motor = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False},
                          poolclass=StaticPool)
    Base.metadata.create_all(motor, tables=[PrecioCierre.__table__, Foto.__table__,
                                            FundamentalsSnapshot.__table__])
    with motor.connect() as cx:
        cx.exec_driver_sql("attach database ':memory:' as liga")
        cx.exec_driver_sql("create table liga.ajustes (clave text primary key, valor text)")
        cx.commit()
    monkeypatch.setattr(rs, "_ahora_ny", lambda: AHORA)
    monkeypatch.setattr(rs, "_hoy_ny", lambda: ESPERADA)
    fabrica_sesion = sessionmaker(bind=motor)
    yield fabrica_sesion
    motor.dispose()


def _semilla(fabrica, ticker: str, filas: list[precios.Cierre]) -> None:  # noqa: ANN001
    db = fabrica()
    try:
        db.add_all(PrecioCierre(ticker=ticker, dia=c.dia, cierre=c.cierre,
                                dividendo=c.dividendo, split=c.split, fuente="prueba")
                   for c in filas)
        db.commit()
    finally:
        db.close()


def _en_bd(fabrica, ticker: str) -> dict[date, PrecioCierre]:  # noqa: ANN001, ANN202
    db = fabrica()
    try:
        return {f.dia: f for f in db.scalars(
            select(PrecioCierre).where(PrecioCierre.ticker == ticker))}
    finally:
        db.close()


def _proveedor(monkeypatch, datos, llamadas=None):  # noqa: ANN001, ANN202
    def falso(tickers, desde, hilos=None):  # noqa: ANN001, ANN202
        if llamadas is not None:
            llamadas.append((list(tickers), desde, hilos))
        return {t: datos.get(t, []) for t in tickers if datos.get(t)}

    monkeypatch.setattr(precios, "descargar", falso)
    return falso


def test_carga_inserta_solo_dias_nuevos_y_no_toca_existentes(fabrica, monkeypatch) -> None:  # noqa: ANN001
    _semilla(fabrica, "AAA", [precios.Cierre(date(2026, 12, 17), 100.0, dividendo=1.0)])
    datos = {"AAA": [precios.Cierre(date(2026, 12, 16), 99.0),
                     precios.Cierre(date(2026, 12, 17), 999.0, dividendo=9.0),
                     precios.Cierre(date(2026, 12, 18), 101.0)]}
    _proveedor(monkeypatch, datos)
    informe = pc.cargar(fabrica, tickers=["AAA"], dormir=lambda s: None)
    en_bd = _en_bd(fabrica, "AAA")
    assert en_bd[date(2026, 12, 17)].cierre == 100
    assert en_bd[date(2026, 12, 17)].dividendo == 1
    assert set(en_bd) == {date(2026, 12, 16), date(2026, 12, 17), date(2026, 12, 18)}
    assert informe.cargados == 1
    assert informe.filas_escritas == 2
    assert informe.parada is None


def test_ya_cargado_no_se_descarga(fabrica, monkeypatch) -> None:  # noqa: ANN001
    _semilla(fabrica, "AAA", [precios.Cierre(date(2021, 12, 20), 50.0)])
    llamadas = []
    _proveedor(monkeypatch, {}, llamadas)
    informe = pc.cargar(fabrica, tickers=["AAA"], dormir=lambda s: None)
    assert informe.ya_cargados == 1
    assert llamadas == []


def test_limite_recorta_el_universo(fabrica, monkeypatch) -> None:  # noqa: ANN001
    _proveedor(monkeypatch, {t: _filas_provider(date(2026, 12, 16)) for t in ("AAA", "BBB", "CCC")})
    informe = pc.cargar(fabrica, tickers=["AAA", "BBB", "CCC"], limite=2,
                        dormir=lambda s: None)
    assert [f.ticker for f in informe.filas] == ["AAA", "BBB"]


def test_dry_run_no_escribe(fabrica, monkeypatch) -> None:  # noqa: ANN001
    _proveedor(monkeypatch, {"AAA": _filas_provider(date(2026, 12, 16))})
    informe = pc.cargar(fabrica, tickers=["AAA"], dry_run=True, dormir=lambda s: None)
    assert _en_bd(fabrica, "AAA") == {}
    assert informe.filas_escritas == 3


def test_para_tras_tres_tandas_vacias_con_reintentos(fabrica, monkeypatch) -> None:  # noqa: ANN001
    _proveedor(monkeypatch, {})
    dormidas = []
    tickers = [f"T{i:03d}" for i in range(200)]
    informe = pc.cargar(fabrica, tickers=tickers, dormir=dormidas.append)
    assert informe.parada is not None
    assert informe.ultima_tanda == 3
    assert informe.tandas_totales == 4
    assert dormidas.count(10) >= 3 and dormidas.count(30) >= 3 and dormidas.count(60) >= 3
    assert informe.sin_datos == 150


def test_tanda_con_muchos_faltantes_ralentiza_el_resto(fabrica, monkeypatch) -> None:  # noqa: ANN001
    llamadas = []

    def falso(tickers, desde, hilos=None):  # noqa: ANN001, ANN202
        llamadas.append((list(tickers), hilos))
        if tickers[0] < "T050":
            return {}
        return {t: _filas_provider(date(2026, 12, 16)) for t in tickers}

    monkeypatch.setattr(precios, "descargar", falso)
    tickers = [f"T{i:03d}" for i in range(100)]
    informe = pc.cargar(fabrica, tickers=tickers, dormir=lambda s: None)
    assert informe.parada is None
    assert llamadas[0][1] == 8
    assert any(h == 4 for _t, h in llamadas)


def test_escritura_lenta_anade_pausa(fabrica, monkeypatch) -> None:  # noqa: ANN001
    _proveedor(monkeypatch, {"AAA": _filas_provider(date(2026, 12, 16)),
                             "BBB": _filas_provider(date(2026, 12, 16))})
    original = pc._escribir_lote
    reloj = {"t": 0.0}

    def lenta(db, lote, por_dia, esperada, dry_run, completos=None):  # noqa: ANN001, ANN202
        reloj["t"] += 25.0
        return original(db, lote, por_dia, esperada, dry_run, completos)

    monkeypatch.setattr(pc, "_escribir_lote", lenta)
    dormidas = []
    pc.cargar(fabrica, tickers=["AAA", "BBB"], tanda=1, dormir=dormidas.append,
              reloj=lambda: reloj["t"])
    assert pc.PAUSA_TRAS_LENTA_S in dormidas


def test_bd_de_mas_de_6gb_no_escribe(fabrica, monkeypatch) -> None:  # noqa: ANN001
    _proveedor(monkeypatch, {"AAA": _filas_provider(date(2026, 12, 16))})
    monkeypatch.setattr(pc, "_tamano_bd", lambda db: 7_000_000_000)
    with pytest.raises(ErrorProceso):
        pc.cargar(fabrica, tickers=["AAA"], dormir=lambda s: None)
    assert _en_bd(fabrica, "AAA") == {}


def test_candado_ocupado_no_arranca(fabrica, monkeypatch) -> None:  # noqa: ANN001
    _proveedor(monkeypatch, {})
    hilo = _HILOS["precios"]
    assert hilo.acquire(blocking=False)
    try:
        with pytest.raises(ProcesoOcupado):
            pc.cargar(fabrica, tickers=["AAA"], dormir=lambda s: None)
    finally:
        hilo.release()


def test_mantener_solo_ultimos_dias_y_excluye(fabrica, monkeypatch) -> None:  # noqa: ANN001
    _semilla(fabrica, "AAA", [precios.Cierre(date(2026, 12, 10), 100.0)])
    _semilla(fabrica, "BBB", [precios.Cierre(date(2026, 12, 10), 100.0)])
    llamadas = []
    _proveedor(monkeypatch, {"AAA": _filas_provider(date(2026, 11, 1)),
                             "BBB": _filas_provider(date(2026, 11, 1))}, llamadas)
    resultado = pc.mantener(fabrica, excluir={"BBB"}, dormir=lambda s: None)
    assert resultado["tickers"] == 1
    assert all(ts == ["AAA"] for ts, _d, _h in llamadas)
    assert date(2026, 12, 18) in _en_bd(fabrica, "AAA")
    assert set(_en_bd(fabrica, "BBB")) == {date(2026, 12, 10)}


def test_universo_es_la_ultima_foto_completa(fabrica, monkeypatch) -> None:  # noqa: ANN001
    db = fabrica()
    try:
        db.add_all([
            Foto(id=1, alcance="global", estado="completa",
                 fin=datetime(2026, 12, 1, tzinfo=rs.TZ_NUEVA_YORK)),
            Foto(id=2, alcance="global", estado="en_curso",
                 fin=datetime(2026, 12, 10, tzinfo=rs.TZ_NUEVA_YORK)),
            FundamentalsSnapshot(ticker="AAA", foto_id=1),
            FundamentalsSnapshot(ticker="BBB", foto_id=1),
            FundamentalsSnapshot(ticker="CCC", foto_id=2),
        ])
        db.commit()
    finally:
        db.close()
    llamadas = []
    _proveedor(monkeypatch, {t: _filas_provider(date(2026, 12, 16)) for t in ("AAA", "BBB", "CCC")},
               llamadas)
    informe = pc.cargar(fabrica, dormir=lambda s: None)
    assert [f.ticker for f in informe.filas] == ["AAA", "BBB"]


def test_main_imprime_el_resumen(fabrica, monkeypatch, capsys) -> None:  # noqa: ANN001
    _proveedor(monkeypatch, {"AAA": _filas_provider(date(2026, 12, 16))})
    monkeypatch.setattr(pc, "fabrica_sistema", fabrica)
    assert pc.main(["--tickers", "AAA", "--dry-run"]) == 0
    salida = capsys.readouterr().out
    assert "1 cargados" in salida
    assert "ya cargados" in salida and "sin datos" in salida
    assert "filas escritas" in salida and "minutos" in salida
    assert "tanda 1 de 1" in salida


def test_estado_refleja_la_ultima_carga(fabrica, monkeypatch) -> None:  # noqa: ANN001
    _proveedor(monkeypatch, {"AAA": _filas_provider(date(2026, 12, 16))})
    pc.cargar(fabrica, tickers=["AAA"], dormir=lambda s: None)
    estado = pc.estado()
    assert estado["en_marcha"] is False
    assert estado["ultimo"]["cargados"] == 1


def test_descarga_en_hilo_aparte_y_escribe_el_principal(fabrica, monkeypatch) -> None:  # noqa: ANN001
    """Paralelo de verdad: descarga el hilo obrero; escribe el principal (una conexion)."""
    import threading
    vistos = {}
    principal = threading.get_ident()

    def falso(tickers, desde, hilos=None):  # noqa: ANN001, ANN202
        vistos["descarga"] = threading.get_ident()
        return {"AAA": _filas_provider(date(2026, 12, 16))}

    monkeypatch.setattr(precios, "descargar", falso)
    original_escribir = pc._escribir_lote

    def escribir(db, lote, por_dia, esperada, dry_run, completos=None):  # noqa: ANN001, ANN202
        vistos["escribe"] = threading.get_ident()
        return original_escribir(db, lote, por_dia, esperada, dry_run)

    monkeypatch.setattr(pc, "_escribir_lote", escribir)
    pc.cargar(fabrica, tickers=["AAA"], dormir=lambda s: None)
    assert vistos["descarga"] != principal
    assert vistos["escribe"] == principal


def test_la_parada_se_puede_reanudar_y_llegar_al_final(fabrica, monkeypatch) -> None:  # noqa: ANN001
    """4-2: 150 tickers que el proveedor no tiene paran la 1ª corrida; la 2ª sigue hasta el fin."""
    sin = {f"T{i:03d}" for i in range(150)}
    llamadas2 = []

    def falso(tickers, desde, hilos=None):  # noqa: ANN001, ANN202
        llamadas2.append(list(tickers))
        return {t: _filas_provider(date(2026, 12, 16))
                for t in tickers if t not in sin}

    monkeypatch.setattr(precios, "descargar", falso)
    dormidas = []
    tickers = [f"T{i:03d}" for i in range(200)]
    informe1 = pc.cargar(fabrica, tickers=tickers, dormir=dormidas.append)
    assert informe1.parada is not None
    llamadas2.clear()
    informe2 = pc.cargar(fabrica, tickers=tickers, dormir=lambda s: None)
    assert informe2.parada is None
    assert informe2.cargados == 50
    assert informe2.sin_datos == 150
    vistos = {t for llamada in llamadas2 for t in llamada}
    assert not (vistos & sin)


def test_un_faltante_no_castiga_con_esperas_largas(fabrica, monkeypatch) -> None:  # noqa: ANN001
    """4-2: con 1 de 50 ausente hay un reintento corto y nada más; la tanda no es mala."""
    llamadas = []

    def falso(tickers, desde, hilos=None):  # noqa: ANN001, ANN202
        llamadas.append((list(tickers), hilos))
        return {t: _filas_provider(date(2026, 12, 16)) for t in tickers if t != "T049"}

    monkeypatch.setattr(precios, "descargar", falso)
    dormidas = []
    tickers = [f"T{i:03d}" for i in range(100)]
    informe = pc.cargar(fabrica, tickers=tickers, dormir=dormidas.append)
    assert informe.parada is None
    assert informe.sin_datos == 1
    assert dormidas == [1.0]
    assert all(h == 8 for _t, h in llamadas)


def test_sin_datos_se_recuerda_30_dias(fabrica, monkeypatch) -> None:  # noqa: ANN001
    """4-2: un ticker sin datos no se reintenta cada noche; a los 31 días, una vez más."""
    llamadas = []
    _proveedor(monkeypatch, {}, llamadas)
    pc.cargar(fabrica, tickers=["NODATA"], hoy=date(2026, 12, 18), dormir=lambda s: None)
    llamadas.clear()
    informe = pc.cargar(fabrica, tickers=["NODATA"], hoy=date(2026, 12, 20),
                         dormir=lambda s: None)
    assert informe.sin_datos == 1
    assert llamadas == []
    informe = pc.cargar(fabrica, tickers=["NODATA"], hoy=date(2027, 1, 19),
                         dormir=lambda s: None)
    assert informe.sin_datos == 1
    assert llamadas and llamadas[0][0] == ["NODATA"]


def test_cada_ticker_una_sola_vez_en_el_informe(fabrica, monkeypatch) -> None:  # noqa: ANN001
    """4-3: los ya cargados de la tanda siguiente no se cuentan dos veces."""
    _semilla(fabrica, "OLD", [precios.Cierre(date(2021, 12, 20), 50.0)])
    datos = {t: _filas_provider(date(2026, 12, 16)) for t in ("AAA", "BBB", "CCC")}
    _proveedor(monkeypatch, datos)
    informe = pc.cargar(fabrica, tickers=["AAA", "BBB", "OLD", "CCC"], tanda=2,
                        dormir=lambda s: None)
    assert informe.ya_cargados == 1
    assert len(informe.filas) == 4
    assert len({f.ticker for f in informe.filas}) == 4


def test_ipo_reciente_cuenta_ya_cargado(fabrica, monkeypatch) -> None:  # noqa: ANN001
    """R2-1: la IPO se descarga una vez (rango entero pedido) y luego queda registrada."""
    _semilla(fabrica, "OLD", [precios.Cierre(date(2021, 12, 20), 50.0)])
    _semilla(fabrica, "IPO", [precios.Cierre(d, 100.0) for d in _dias(date(2026, 6, 15))])
    db = fabrica()
    try:
        db.add_all([
            Foto(id=1, alcance="global", estado="completa",
                 fin=datetime(2026, 12, 1, tzinfo=rs.TZ_NUEVA_YORK)),
            FundamentalsSnapshot(ticker="OLD", foto_id=1),
            FundamentalsSnapshot(ticker="IPO", foto_id=1),
        ])
        db.commit()
    finally:
        db.close()
    llamadas = []
    _proveedor(monkeypatch, {"IPO": [precios.Cierre(d, 100.0) for d in _dias(date(2026, 6, 15))]},
               llamadas)
    informe1 = pc.cargar(fabrica, tickers=["OLD", "IPO"], dormir=lambda s: None)
    assert informe1.ya_cargados == 1
    assert llamadas and llamadas[0][0] == ["IPO"]
    llamadas.clear()
    informe2 = pc.cargar(fabrica, tickers=["OLD", "IPO"], dormir=lambda s: None)
    assert informe2.ya_cargados == 2
    assert llamadas == []
    previa = pc.vista_previa(fabrica)
    assert previa["ya_cargados"] == 2
    assert previa["pendientes"] == 0


def test_splits_distintos_se_informan_sin_tocar_filas(fabrica, monkeypatch) -> None:  # noqa: ANN001
    """4-6: el cargador no modifica ninguna fila existente, splits incluidos; los cuenta."""
    _semilla(fabrica, "BBB", [precios.Cierre(date(2026, 12, 17), 50.0, 0.0, 1.0)])
    _semilla(fabrica, "AAA", [precios.Cierre(date(2026, 12, 17), 50.0, 0.0, 4.0)])
    datos = {
        "BBB": [precios.Cierre(date(2026, 12, 17), 50.0, 0.0, 8.0),
                precios.Cierre(date(2026, 12, 18), 55.0)],
        "AAA": [precios.Cierre(date(2026, 12, 17), 50.0, 0.0, 2.0),
                precios.Cierre(date(2026, 12, 18), 55.0)],
    }
    _proveedor(monkeypatch, datos)
    informe = pc.cargar(fabrica, tickers=["AAA", "BBB"], dormir=lambda s: None)
    assert _en_bd(fabrica, "BBB")[date(2026, 12, 17)].split == 1
    assert _en_bd(fabrica, "AAA")[date(2026, 12, 17)].split == 4
    assert date(2026, 12, 18) in _en_bd(fabrica, "BBB")
    assert informe.splits_distintos == {"AAA": 1, "BBB": 1}


def test_un_split_igual_salvo_redondeo_no_es_distinto(fabrica, monkeypatch) -> None:  # noqa: ANN001
    """La base guarda seis decimales: 1/30 vuelve como 0.033333 y sigue siendo el mismo split."""
    _semilla(fabrica, "AAA", [precios.Cierre(date(2026, 12, 17), 50.0, 0.0, 0.033333)])
    _proveedor(monkeypatch, {"AAA": [precios.Cierre(date(2026, 12, 17), 50.0, 0.0, 1 / 30),
                                     precios.Cierre(date(2026, 12, 18), 55.0)]})
    informe = pc.cargar(fabrica, tickers=["AAA"], dormir=lambda s: None)
    assert informe.splits_distintos == {}


def test_solo_la_barra_de_hoy_no_deja_la_empresa_por_completa(fabrica, monkeypatch) -> None:  # noqa: ANN001
    """Con la sesión a medias no se escribe nada: mañana hay que volver a pedir su historia."""
    media_sesion = AHORA.replace(hour=11)
    monkeypatch.setattr(rs, "_ahora_ny", lambda: media_sesion)
    _proveedor(monkeypatch, {"NEW": [precios.Cierre(ESPERADA, 10.0)]})
    pc.cargar(fabrica, tickers=["NEW"], dormir=lambda s: None)
    assert _en_bd(fabrica, "NEW") == {}
    assert "NEW" not in _memoria_ajustes(fabrica, "precios.completos")


def test_job_nocturno_solo_dias_de_bolsa_y_avisa_si_falla(fabrica, monkeypatch) -> None:  # noqa: ANN001
    """4-4: el mantenimiento es job propio; en festivo no corre y si falla avisa por push."""
    import app.push as push_mod
    from app.liga.procesos import diario as diario_proceso
    from app.liga.procesos import precios as proceso_precios

    llamadas = []
    monkeypatch.setattr(pc, "mantener",
                        lambda fab, excluir=frozenset(): llamadas.append(excluir) or {"tickers": 0})
    monkeypatch.setattr(diario_proceso, "_inicios", lambda db: {"AAA": date(2026, 12, 1)})
    from app.liga import gestion as _gestion
    monkeypatch.setattr(_gestion, "_ajuste_booleano", lambda clave, defecto=True: True)
    monkeypatch.setattr(proceso_precios.activos_catalogo, "tickers", lambda db: [])
    monkeypatch.setattr(proceso_precios, "auditar", lambda *a: None)
    sabado = datetime(2026, 12, 19, 18, 0, tzinfo=rs.TZ_NUEVA_YORK)
    assert proceso_precios.job(fabrica, ahora=sabado) is None
    assert llamadas == []
    viernes = datetime(2026, 12, 18, 18, 0, tzinfo=rs.TZ_NUEVA_YORK)
    assert proceso_precios.job(fabrica, ahora=viernes) == {"tickers": 0}
    assert llamadas and "AAA" in llamadas[0]

    def falla(fab, excluir=frozenset()):  # noqa: ANN001, ANN202
        raise RuntimeError("fuente caida")

    monkeypatch.setattr(pc, "mantener", falla)
    avisos = []
    monkeypatch.setattr(push_mod, "send_to_all", lambda db, **k: avisos.append(k))
    assert proceso_precios.job(fabrica, ahora=viernes) is None
    assert avisos and avisos[0]["url"] == "/admin"


def _memoria_ajustes(fabrica, clave):  # noqa: ANN001, ANN202
    import json as _json

    from sqlalchemy import text as _text
    db = fabrica()
    try:
        fila = db.execute(_text("select valor from liga.ajustes where clave = :c"),
                          {"c": clave}).one_or_none()
    finally:
        db.close()
    if fila is None:
        return {}
    valor = fila[0]
    if isinstance(valor, str):
        valor = _json.loads(valor)
    return valor.get("tickers", {}) if isinstance(valor, dict) else {}


def test_pocos_dias_y_hueco_no_son_ya_cargado(fabrica, monkeypatch) -> None:  # noqa: ANN001
    """R2-1: unas pocas sesiones o un hueco al principio no prueban la historia completa."""
    _semilla(fabrica, "POCOS", [precios.Cierre(d, 100.0) for d in _dias(date(2026, 12, 14))])
    _semilla(fabrica, "HUECO", [precios.Cierre(d, 100.0) for d in _dias(date(2024, 1, 2))])
    llamadas = []
    _proveedor(monkeypatch, {t: _filas_provider(date(2021, 12, 20)) for t in ("POCOS", "HUECO")},
               llamadas)
    informe = pc.cargar(fabrica, tickers=["POCOS", "HUECO"], dormir=lambda s: None)
    assert informe.ya_cargados == 0
    assert {f.ticker for f in informe.filas if f.estado == "cargado"} == {"POCOS", "HUECO"}
    assert {t for llamada, _d, _h in llamadas for t in llamada} == {"POCOS", "HUECO"}


def test_completo_queda_registrado_y_se_salta(fabrica, monkeypatch) -> None:  # noqa: ANN001
    """R2-1: tras pedir el rango entero, el ticker queda registrado y ya no se redescarga."""
    _semilla(fabrica, "OLD", [precios.Cierre(date(2021, 12, 20), 50.0)])
    llamadas = []
    _proveedor(monkeypatch, {"IPO": [precios.Cierre(d, 100.0) for d in _dias(date(2026, 6, 15))]},
               llamadas)
    informe1 = pc.cargar(fabrica, tickers=["OLD", "IPO"], dormir=lambda s: None)
    assert informe1.ya_cargados == 1
    desde = pc.hace_anios(pc.hoy_bolsa(), pc.ANIOS).isoformat()
    assert _memoria_ajustes(fabrica, "precios.completos").get("IPO") == desde
    llamadas.clear()
    informe2 = pc.cargar(fabrica, tickers=["OLD", "IPO"], dormir=lambda s: None)
    assert informe2.ya_cargados == 2
    assert llamadas == []


def test_mantener_no_recuerda_un_fallo_transitorio(fabrica, monkeypatch) -> None:  # noqa: ANN001
    """R2-2: en mantener, un ticker con historia que falta una noche se pide la siguiente."""
    tickers = [f"T{i:02d}" for i in range(10)]
    for t in tickers:
        _semilla(fabrica, t, [precios.Cierre(date(2026, 12, 17), 100.0)])
    monkeypatch.setattr(pc, "hoy_bolsa", lambda ahora=None: date(2026, 12, 18))

    def falso1(ts, desde, hilos=None):  # noqa: ANN001, ANN202
        return {t: [precios.Cierre(date(2026, 12, 18), 100.0)] for t in ts if t != "T00"}

    monkeypatch.setattr(precios, "descargar", falso1)
    dormidas = []
    pc.mantener(fabrica, dormir=dormidas.append)
    assert dormidas == [1.0]
    assert "T00" not in _memoria_ajustes(fabrica, "precios.sin_datos")
    assert _en_bd(fabrica, "T00")[date(2026, 12, 17)] is not None
    assert date(2026, 12, 18) not in _en_bd(fabrica, "T00")
    monkeypatch.setattr(pc, "hoy_bolsa", lambda ahora=None: date(2026, 12, 21))
    llamadas = []

    def falso2(ts, desde, hilos=None):  # noqa: ANN001, ANN202
        llamadas.append(list(ts))
        return {t: [precios.Cierre(date(2026, 12, 18), 100.0)] for t in ts}

    monkeypatch.setattr(precios, "descargar", falso2)
    pc.mantener(fabrica, dormir=lambda s: None)
    assert "T00" in {t for llamada in llamadas for t in llamada}
    assert date(2026, 12, 18) in _en_bd(fabrica, "T00")


def test_mantener_con_proveedor_caido_no_deja_memoria(fabrica, monkeypatch) -> None:  # noqa: ANN001
    """R2-2: una noche con la fuente caida (parada) no recuerda a nadie 30 dias."""
    tickers = [f"T{i:03d}" for i in range(160)]
    for t in tickers:
        _semilla(fabrica, t, [precios.Cierre(date(2026, 12, 17), 100.0)])
    _proveedor(monkeypatch, {})
    resultado = pc.mantener(fabrica, dormir=lambda s: None)
    assert resultado["parada"]
    assert _memoria_ajustes(fabrica, "precios.sin_datos") == {}
    llamadas = []
    _proveedor(monkeypatch, {t: [precios.Cierre(date(2026, 12, 18), 100.0)] for t in tickers},
               llamadas)
    pc.mantener(fabrica, dormir=lambda s: None)
    assert llamadas


def test_cargar_no_recuerda_si_la_fuente_fallo(fabrica, monkeypatch) -> None:  # noqa: ANN001
    """R2-2: en la carga completa solo se recuerda tras tanda sana y sin ninguna fila."""
    def revienta(ts, desde, hilos=None):  # noqa: ANN001, ANN202
        raise RuntimeError("limitada")

    monkeypatch.setattr(precios, "descargar", revienta)
    pc.cargar(fabrica, tickers=["ERR"], dormir=lambda s: None)
    assert "ERR" not in _memoria_ajustes(fabrica, "precios.sin_datos")


def test_mantener_acota_la_ventana_y_deja_de_preguntar_por_parados(
        fabrica, monkeypatch) -> None:  # noqa: ANN001
    """R2-2: un ticker parado anos no arrastra a sus vecinos ni se pide cada noche."""
    _semilla(fabrica, "VIEJO", [precios.Cierre(date(2024, 1, 2), 100.0)])
    for i in range(60):
        _semilla(fabrica, f"N{i:02d}", [precios.Cierre(date(2026, 12, 17), 100.0)])
    hoy = date(2026, 12, 18)
    monkeypatch.setattr(pc, "hoy_bolsa", lambda ahora=None: hoy)
    vistas = []

    def falso(ts, desde, hilos=None):  # noqa: ANN001, ANN202
        vistas.append((list(ts), desde))
        return {t: [precios.Cierre(hoy, 100.0)] for t in ts if t != "VIEJO"}

    monkeypatch.setattr(precios, "descargar", falso)
    pc.mantener(fabrica, dormir=lambda s: None)
    desde_normal = min(d for ts, d in vistas if "VIEJO" not in ts)
    assert desde_normal >= date(2026, 10, 1)
    desde_viejo = min(d for ts, d in vistas if "VIEJO" in ts)
    assert desde_viejo >= hoy - timedelta(days=pc.TOPE_REFRESCO_DIAS)
    assert desde_viejo < date(2026, 10, 1)
    vistas.clear()
    monkeypatch.setattr(pc, "hoy_bolsa", lambda ahora=None: hoy + timedelta(days=1))
    resultado = pc.mantener(fabrica, dormir=lambda s: None)
    assert all("VIEJO" not in ts for ts, _d in vistas)
    assert resultado["parados"] == 1
    vistas.clear()
    monkeypatch.setattr(pc, "hoy_bolsa", lambda ahora=None: hoy + timedelta(days=31))
    pc.mantener(fabrica, dormir=lambda s: None)
    assert any("VIEJO" in ts for ts, _d in vistas)


def test_job_parada_es_fallo_con_auditoria_y_push(fabrica, monkeypatch) -> None:  # noqa: ANN001
    """R2-3: mantener parado es fallo: auditoria .fallo + un push, tambien si lanza."""
    import app.push as push_mod
    from app.liga import gestion as _gestion
    from app.liga.procesos import precios as proceso_precios
    monkeypatch.setattr(_gestion, "_ajuste_booleano", lambda clave, defecto=True: True)
    monkeypatch.setattr(proceso_precios.activos_catalogo, "tickers", lambda db: [])
    from app.liga.procesos import diario as diario_proceso
    monkeypatch.setattr(diario_proceso, "_inicios", lambda db: {})
    monkeypatch.setattr(pc, "mantener", lambda fab, excluir=frozenset(): {"parada": "seco"})
    auditorias = []
    monkeypatch.setattr(proceso_precios, "auditar",
                        lambda db, accion, obj, det, actor: auditorias.append((accion, det)))
    avisos = []
    monkeypatch.setattr(push_mod, "send_to_all", lambda db, **k: avisos.append(k))
    viernes = datetime(2026, 12, 18, 18, 0, tzinfo=rs.TZ_NUEVA_YORK)
    proceso_precios.job(fabrica, ahora=viernes)
    assert auditorias and auditorias[-1][0].endswith(".fallo")
    assert len(avisos) == 1

    def falla(fab, excluir=frozenset()):  # noqa: ANN001, ANN202
        raise RuntimeError("caida")

    monkeypatch.setattr(pc, "mantener", falla)
    auditorias.clear()
    avisos.clear()
    proceso_precios.job(fabrica, ahora=viernes)
    assert auditorias and auditorias[-1][0].endswith(".fallo")
    assert "caida" in str(auditorias[-1][1])
    assert len(avisos) == 1


def test_job_espera_su_turno_al_diario(fabrica, monkeypatch) -> None:  # noqa: ANN001
    """R2-4: si el candado diario esta ocupado, el job reintenta con pausa y no corre a la par."""

    from app.liga.procesos import precios as proceso_precios

    monkeypatch.setattr(proceso_precios, "_diario_libre",
                        _diario_libre_falso([False, False, True]))
    dormidas = []
    llamadas = []
    from app.liga import gestion as _gestion
    monkeypatch.setattr(_gestion, "_ajuste_booleano", lambda clave, defecto=True: True)
    monkeypatch.setattr(proceso_precios.activos_catalogo, "tickers", lambda db: [])
    from app.liga.procesos import diario as diario_proceso
    monkeypatch.setattr(diario_proceso, "_inicios", lambda db: {})
    monkeypatch.setattr(pc, "mantener",
                        lambda fab, excluir=frozenset(): llamadas.append(1) or {"tickers": 0})
    viernes = datetime(2026, 12, 18, 18, 0, tzinfo=rs.TZ_NUEVA_YORK)
    proceso_precios.job(fabrica, ahora=viernes, dormir=dormidas.append)
    assert dormidas == [300, 300]
    assert llamadas == [1]
    monkeypatch.setattr(proceso_precios, "_diario_libre",
                        _diario_libre_falso([False] * 20))
    dormidas.clear()
    llamadas.clear()
    avisos = []
    import app.push as push_mod
    monkeypatch.setattr(push_mod, "send_to_all", lambda db, **k: avisos.append(k))
    proceso_precios.job(fabrica, ahora=viernes, dormir=dormidas.append)
    assert llamadas == []
    assert len(dormidas) == 12 and len(avisos) == 1


def _diario_libre_falso(secuencia):  # noqa: ANN001, ANN202
    iterador = iter(secuencia)

    def libre(fabrica):  # noqa: ANN001, ANN202
        return next(iterador, True)

    return libre
