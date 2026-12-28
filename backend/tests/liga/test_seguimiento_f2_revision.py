
# Tests F2 revisión: números hechos a mano (split sin duplicar, Dietz, IPO tardío).
from datetime import date, timedelta
from decimal import Decimal

from app import precios
from app.liga import rutas_seguimiento as rs


def _mov(tipo, dia, acciones, precio=None):
    return {"tipo": tipo, "fecha": dia, "acciones": Decimal(str(acciones)),
            "precio": Decimal(str(precio)) if precio is not None else None}


def _curva(serie_spy, posiciones, cierres, splits=None):
    dias, c, _ = rs._serie_twr(
        None, serie_spy[0], posiciones, serie_spy[-1],
        cierres_precargados={**cierres, "SPY": [precios.Cierre(d, 100.0) for d in serie_spy]},
        splits_precargados=splits or {})
    return c


def test_f2_split_sin_duplicar_es_cero():
    d0, d1 = date(2026, 12, 10), date(2026, 12, 11)
    pos = [{"ticker": "NVDA", "movimientos": [_mov("compra", d0, 10, 100)]}]
    cierres = {"NVDA": [precios.Cierre(d0, 100.0), precios.Cierre(d1, 50.0, split=2.0)]}
    c = _curva([d0, d1], pos, cierres, {"NVDA": [(d1, Decimal(2))]})
    assert c[1] == Decimal(0)


def test_f2_exdividendo_y_venta_total_es_cero():
    d0, d1 = date(2026, 12, 10), date(2026, 12, 11)
    pos = [{"ticker": "AAPL", "movimientos": [
        _mov("compra", d0, 10, 100), _mov("venta", d1, 10, 95)]}]
    cierres = {"AAPL": [precios.Cierre(d0, 100.0), precios.Cierre(d1, 95.0, dividendo=5.0)]}
    c = _curva([d0, d1], pos, cierres)
    assert abs(c[1]) < Decimal("0.000001")


def test_curva_a_venta_total_el_mismo_dia_no_cambia_el_rendimiento():
    d0, d1 = date(2026, 12, 10), date(2026, 12, 11)
    for cierre1, esperado in ((90.0, Decimal(-10)), (110.0, Decimal(10))):
        pos = [{"ticker": "AAA", "movimientos": [
            _mov("compra", d0, 10, 100), _mov("venta", d1, 10, cierre1)]}]
        cierres = {"AAA": [precios.Cierre(d0, 100.0), precios.Cierre(d1, cierre1)]}
        c = _curva([d0, d1], pos, cierres)
        assert abs(c[1] - esperado) < Decimal("0.0001"), (cierre1, c)


def test_curva_b_tras_cerrar_todo_el_dia_siguiente_no_se_mueve():
    d0, d1, d2, d3 = (date(2026, 12, 10), date(2026, 12, 11),
                      date(2026, 12, 14), date(2026, 12, 15))
    pos = [{"ticker": "AAA", "movimientos": [
                _mov("compra", d0, 10, 100), _mov("venta", d1, 10, 90)]},
           {"ticker": "BBB", "movimientos": [_mov("compra", d2, 10, 100)]}]
    cierres = {"AAA": [precios.Cierre(d0, 100.0), precios.Cierre(d1, 90.0)],
               "BBB": [precios.Cierre(d2, 100.0), precios.Cierre(d3, 200.0)]}
    c = _curva([d0, d1, d2, d3], pos, cierres)
    assert abs(c[1] - Decimal(-10)) < Decimal("0.0001")
    assert abs(c[2] - Decimal(-10)) < Decimal("0.0001")
    assert abs(c[3] - Decimal(80)) < Decimal("0.0001")


def test_curva_c_dividendo_cuenta_en_el_rendimiento_del_dia():
    d0, d1 = date(2026, 12, 10), date(2026, 12, 11)
    for cierre1, esperado in ((98.0, Decimal(3)), (90.0, Decimal(-5))):
        pos = [{"ticker": "AAA", "movimientos": [
            _mov("compra", d0, 10, 100), _mov("venta", d1, 10, cierre1)]}]
        cierres = {"AAA": [precios.Cierre(d0, 100.0),
                           precios.Cierre(d1, cierre1, dividendo=5.0)]}
        c = _curva([d0, d1], pos, cierres)
        assert abs(c[1] - esperado) < Decimal("0.0001"), (cierre1, c)


def test_curva_d_vender_mitad_no_cambia_el_rendimiento_del_dia():
    d0, d1 = date(2026, 12, 10), date(2026, 12, 11)
    for cierre1, esperado in ((110.0, Decimal(10)), (90.0, Decimal(-10))):
        pos = [{"ticker": "AAA", "movimientos": [
            _mov("compra", d0, 10, 100), _mov("venta", d1, 5, cierre1)]}]
        cierres = {"AAA": [precios.Cierre(d0, 100.0), precios.Cierre(d1, cierre1)]}
        c = _curva([d0, d1], pos, cierres)
        assert abs(c[1] - esperado) < Decimal("0.0001"), (cierre1, c)


def test_curva_e_dos_compras_100_110_121_es_21():
    d0, d1, d2 = date(2026, 12, 10), date(2026, 12, 11), date(2026, 12, 14)
    pos = [{"ticker": "AAA", "movimientos": [
        _mov("compra", d0, 10, 100), _mov("compra", d1, 10, 110)]}]
    cierres = {"AAA": [precios.Cierre(d0, 100.0), precios.Cierre(d1, 110.0),
                       precios.Cierre(d2, 121.0)]}
    c = _curva([d0, d1, d2], pos, cierres)
    assert abs(c[1] - Decimal(10)) < Decimal("0.0001")
    assert abs(c[2] - Decimal(21)) < Decimal("0.0001")


def test_curva_f_compra_y_venta_el_mismo_dia_no_mueve_la_curva():
    d0, d1, d2 = date(2026, 12, 10), date(2026, 12, 11), date(2026, 12, 14)
    pos = [{"ticker": "AAA", "movimientos": [_mov("compra", d0, 10, 100)]},
           {"ticker": "BBB", "movimientos": [
               _mov("compra", d1, 10, 100), _mov("venta", d1, 10, 120)]}]
    cierres = {"AAA": [precios.Cierre(d0, 100.0), precios.Cierre(d1, 110.0),
                       precios.Cierre(d2, 121.0)],
               "BBB": [precios.Cierre(d1, 100.0), precios.Cierre(d2, 50.0)]}
    c = _curva([d0, d1, d2], pos, cierres)
    assert abs(c[1] - Decimal(10)) < Decimal("0.0001")
    assert abs(c[2] - Decimal(21)) < Decimal("0.0001")


def test_curva_g_split_y_operaciones_a_50_no_mueven_la_curva():
    d0, d1, d2 = date(2026, 12, 10), date(2026, 12, 11), date(2026, 12, 14)
    cierres = {"AAA": [precios.Cierre(d0, 100.0), precios.Cierre(d1, 50.0, split=2.0),
                       precios.Cierre(d2, 50.0)]}
    splits = {"AAA": [(d1, Decimal(2))]}
    variantes = [
        [_mov("venta", d1, 5, 50)],
        [_mov("compra", d1, 10, 50)],
        [_mov("venta", d2, 5, 50)],
        [_mov("compra", d2, 10, 50)],
    ]
    for extra in variantes:
        pos = [{"ticker": "AAA", "movimientos": [_mov("compra", d0, 10, 100), *extra]}]
        c = _curva([d0, d1, d2], pos, cierres, splits)
        assert all(abs(v) < Decimal("0.0001") for v in c), (extra, c)


def test_curva_g_split_inverso_y_venta_al_dia_siguiente():
    d0, d1, d2 = date(2026, 12, 10), date(2026, 12, 11), date(2026, 12, 14)
    pos = [{"ticker": "AAA", "movimientos": [
        _mov("compra", d0, 10, 100), _mov("venta", d2, 5, 1100)]}]
    cierres = {"AAA": [precios.Cierre(d0, 100.0), precios.Cierre(d1, 1000.0, split=0.1),
                       precios.Cierre(d2, 1100.0)]}
    c = _curva([d0, d1, d2], pos, cierres, {"AAA": [(d1, Decimal("0.1"))]})
    assert abs(c[1]) < Decimal("0.0001")
    assert abs(c[2] - Decimal(10)) < Decimal("0.0001")


def test_curva_h_split_antes_de_comprar_no_mueve_el_dia():
    d0, d_sp, d_b1, d_b2 = (date(2020, 1, 2), date(2021, 6, 1),
                            date(2024, 1, 2), date(2024, 1, 3))
    dias = [d0, d_sp, d_b1, d_b2]
    pos = [{"ticker": "AAA", "movimientos": [_mov("compra", d0, 10, 100)]},
           {"ticker": "BBB", "movimientos": [_mov("compra", d_b1, 10, 100)]}]
    cierres = {"AAA": [precios.Cierre(d, 100.0) for d in dias[:3]] +
                      [precios.Cierre(d_b2, 110.0)],
               "BBB": [precios.Cierre(date(2021, 5, 28), 400.0),
                       precios.Cierre(d_sp, 100.0, split=4.0),
                       precios.Cierre(d_b1, 100.0), precios.Cierre(d_b2, 90.0)]}
    c = _curva(dias, pos, cierres, {"BBB": [(d_sp, Decimal(4))]})
    assert c[2] == c[3]


def test_curva_i_precio_de_compra_no_importa():
    d0, d1, d2 = date(2026, 12, 10), date(2026, 12, 11), date(2026, 12, 14)
    pos = [{"ticker": "AAA", "movimientos": [
        _mov("compra", d0, 10, 100), _mov("compra", d1, 10, 80)]}]
    cierres = {"AAA": [precios.Cierre(d, 100.0) for d in (d0, d1, d2)]}
    c = _curva([d0, d1, d2], pos, cierres)
    assert all(abs(v) < Decimal("0.0001") for v in c), c


def test_f2_dinero_nuevo_no_divide_por_el_valor_sin_flujo():
    d0, d1 = date(2026, 12, 10), date(2026, 12, 11)
    pos = [{"ticker": "AAPL", "movimientos": [_mov("compra", d0, 1, 100)]},
           {"ticker": "MSFT", "movimientos": [_mov("compra", d1, 100, 100)]}]
    cierres = {"AAPL": [precios.Cierre(d0, 100.0), precios.Cierre(d1, 100.0)],
               "MSFT": [precios.Cierre(d1, 98.0)]}
    c = _curva([d0, d1], pos, cierres)
    # Lo comprado el dia d1 no estaba al cierre anterior: ese dia rinde 0 %, nunca -200 %.
    assert float(c[1]) == 0.0


def test_f2_ipo_tardio_entra_desde_su_compra():
    d0, d1, d2 = date(2026, 12, 10), date(2026, 12, 11), date(2026, 12, 14)
    pos = [{"ticker": "AAPL", "movimientos": [_mov("compra", d0, 10, 100)]},
           {"ticker": "NUEVO", "movimientos": [_mov("compra", d1, 10, 50)]}]
    cierres = {"AAPL": [precios.Cierre(d, 100.0) for d in (d0, d1, d2)],
               "NUEVO": [precios.Cierre(d1, 50.0), precios.Cierre(d2, 55.0)]}
    c = _curva([d0, d1, d2], pos, cierres)
    # d1: entra NUEVO a precio de cierre, r=0. d2: NUEVO +10 % sobre la mitad.
    assert c[1] == Decimal(0)
    assert abs(float(c[2]) - 3.3333) < 0.01


def test_f2_100_110_121_es_21():
    d0, d1, d2 = date(2026, 12, 10), date(2026, 12, 11), date(2026, 12, 14)
    pos = [{"ticker": "AAPL", "movimientos": [
        _mov("compra", d0, 10, 100), _mov("compra", d2, 10, 110)]}]
    cierres = {"AAPL": [precios.Cierre(d0, 100.0), precios.Cierre(d1, 110.0),
                        precios.Cierre(d2, 121.0)]}
    c = _curva([d0, d1, d2], pos, cierres)
    assert abs(c[1] - Decimal(10)) < Decimal("0.0001")
    assert abs(c[2] - Decimal(21)) < Decimal("0.0001")


def test_f2_dif_de_serie_sin_division_por_cero():
    assert rs._dif_de_serie({"c": ["-100", "0"], "s": [], "e": ["10", "20"]}, "e1") is None


def test_f2_mes_por_calendario_cartera_joven(monkeypatch):
    dias = [date(2026, 11, 2) + timedelta(days=i) for i in range(25)]
    monkeypatch.setattr(rs, "_serie_cartera", lambda db, *a, **k: (
        dias, [Decimal(i) for i in range(25)], []))
    monkeypatch.setattr(rs, "_serie_referencia", lambda db, *a, **k: (
        [Decimal(0)] * 25, [None] * 25))
    out = rs._series_para(None, dias[0], [{"ticker": "AAPL"}], None, per="mes")
    # Ultima sesion 26-nov: hace un mes aun no habia cartera, manda la curva entera.
    assert len(out["c"]) == 25
    assert out["d"][0] == "2026-11-02"
    assert Decimal(out["c"][0]) == 0


def test_fin3_sin_cierre_previo_no_valora_con_cierre_futuro():
    # BBB se compro antes de su primer cierre: ese dia no pesa ni vale con el cierre de manana.
    d0, d1, d2 = date(2026, 12, 10), date(2026, 12, 11), date(2026, 12, 14)
    pos = [{"ticker": "AAA", "movimientos": [_mov("compra", d0, 10, 100)]},
           {"ticker": "BBB", "movimientos": [_mov("compra", d0, 20, 50)]}]
    cierres = {"AAA": [precios.Cierre(d0, 100.0), precios.Cierre(d1, 110.0),
                       precios.Cierre(d2, 110.0)],
               "BBB": [precios.Cierre(d1, 50.0), precios.Cierre(d2, 50.0)]}
    c = _curva([d0, d1, d2], pos, cierres)
    assert abs(c[1] - Decimal(10)) < Decimal("0.0001"), c
