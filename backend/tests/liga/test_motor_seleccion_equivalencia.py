"""Equivalencia exacta del motor optimizado frente a una referencia ingenua con fracciones."""

from __future__ import annotations

import copy
import pickle
import random
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from fractions import Fraction

from app.i18n import current_locale
from app.liga import mercado_stats as stats
from app.liga import preview_seleccion as preview_mod
from app.liga.auth import Identidad
from app.liga.estrategias import Contexto
from app.liga.motor import catalogo
from app.liga.motor.catalogo import (
    CATALOGO,
    EmpresaFoto,
    preparar,
    primer_fallo,
)
from app.liga.motor.formato import a_decimal, redondear
from app.liga.motor.mensajes import presentar
from app.liga.motor.reglas_datos import FilaRegla, construir
from app.liga.motor.seleccion import (
    _ESCALA_JEV,
    _NOTA_DE_PESO,
    SIN_NOTAS,
    SIN_RESPUESTA,
    NotasJev,
    Receta,
    Respuesta,
    candidatas_pregunta,
    diagnosticar,
    explicar,
    redondear_pesos,
    seleccionar,
    seleccionar_o_sin_pregunta,
)
from app.per import per_desconocido

SECTORES = (
    "Technology",
    "Energy",
    "Healthcare",
    "Financial Services",
    "Industrials",
    "Basic Materials",
    None,
    " ",
)
INDUSTRIAS = (
    "Semiconductors",
    "Semiconductor Equipment & Materials",
    "Banks - Regional",
    "Tobacco",
    "Airlines",
    "Lodging",
    "Software",
    None,
)


def _nota_ref(notas: NotasJev, pesos: dict[str, int], resp: Respuesta | None) -> Fraction:
    suma, total = Fraction(0), 0
    for clave, campo in _NOTA_DE_PESO.items():
        if pesos[clave] > 0:
            suma += pesos[clave] * Fraction(getattr(notas, campo)) * _ESCALA_JEV
            total += pesos[clave]
    if resp is not None and pesos["pregunta"] > 0:
        suma += pesos["pregunta"] * Fraction(resp.nota)
        total += pesos["pregunta"]
    return suma / total


def _seleccion_ref(empresas, receta: Receta, notas, respuestas=None):
    """Implementación directa sin cachés ni enteros escalados."""
    reglas = preparar(receta.reglas)
    respuestas = respuestas or {}
    excluidas = set(receta.excluidas)
    filas = []
    for e in empresas:
        motivo = primer_fallo(e, reglas)
        nj = notas.get(e.ticker)
        resp = respuestas.get(e.ticker)
        excluida = e.ticker in excluidas
        if nj is None:
            filas.append((e, None, motivo or SIN_NOTAS, excluida, None, None, None))
            continue
        if receta.pesos["pregunta"] > 0 and resp is None:
            filas.append((e, None, motivo or SIN_RESPUESTA, excluida, None, None, None))
            continue
        usada = resp if receta.pesos["pregunta"] > 0 else None
        exacta = _nota_ref(nj, receta.pesos, usada)
        mejor, aporte = None, None
        for clave, campo in _NOTA_DE_PESO.items():
            if receta.pesos[clave] > 0:
                val = receta.pesos[clave] * getattr(nj, campo)
                if aporte is None or val > aporte:
                    mejor, aporte = clave, val
        filas.append((e, redondear(exacta, 4), motivo, excluida, mejor, usada, exacta))

    def clave_orden(f):
        e, _n, _m, _ex, _mej, _r, exa = f
        cap = a_decimal(e.market_cap_usd)
        return (-(exa or Fraction(0)), cap is None, -(cap or Decimal(0)), e.ticker)

    pasan = sorted((f for f in filas if f[2] is None and not f[3]), key=clave_orden)
    tope = receta.max_por_sector or None
    por_sector: Counter[str | None] = Counter()
    entran, saltadas = [], []
    for f in pasan:
        if len(entran) >= receta.n_empresas:
            break
        raw_sector = f[0].sector
        sector = raw_sector.strip() or None if isinstance(raw_sector, str) else None
        if tope is not None and por_sector[sector] >= tope:
            saltadas.append(f)
            continue
        por_sector[sector] += 1
        entran.append(f)
    k, n = len(entran), receta.n_empresas
    if receta.reparto == "nota":
        ns = [f[6] or Fraction(0) for f in entran]
        total = sum(ns, Fraction(0))
        exactos = ([x / total * Fraction(100) * k / n for x in ns]
                   if total > 0 else [Fraction(100, n)] * k)
    else:
        exactos = [Fraction(100, n)] * k
    pesos = redondear_pesos(exactos)
    elegidas = [(f, p) for f, p in zip(entran, pesos, strict=True) if p > 0]
    sin_peso = [f for f, p in zip(entran, pesos, strict=True) if p == 0]
    caja = redondear(Decimal(100) - sum((p for _, p in elegidas), Decimal(0)), 4)
    return filas, pasan, elegidas, saltadas, sin_peso, caja


def _por_regla_ref(empresas, receta: Receta, locale: str) -> list[dict]:
    reglas = preparar(receta.reglas)
    vectores = [[r.evaluar(e) is None for e in empresas] for r in reglas]
    salida = []
    for k, r in enumerate(reglas):
        quedan = [(reglas[j].regla.suma, vectores[j]) for j in range(len(reglas)) if j != k]
        exigidas = [v for s, v in quedan if not s]
        suman = [v for s, v in quedan if s]
        sin_ella = sum(
            all(v[i] for v in exigidas) and (not suman or any(v[i] for v in suman))
            for i in range(len(empresas))
        )
        salida.append({
            "clave": r.regla.clave,
            "sola": sum(vectores[k]),
            "sin_ella": sin_ella,
            "detalle": presentar(r.regla.detalle(r.params), locale),
        })
    return salida


def _generar_empresas(seed: int, n: int = 120) -> tuple[EmpresaFoto, ...]:
    rng = random.Random(seed)
    empresas = []
    bordes = [
        EmpresaFoto("BORD0", nombre="Borde 0", sector="Technology", industria="Semiconductors",
                    market_cap_usd=300_000_000, precio=70.0, max_52s=100.0, per=1.0,
                    dividend_yield_pct=2.5, crecimiento_ventas=0.05, margen_operativo=0.15,
                    roe=0.15, deuda_total=100.0, caja_total=100.0, ebitda=50.0, pb=3.0,
                    ev_ebitda=0.0, fcf_pct=4.0, roa=0.06, margen_neto=0.10),
        EmpresaFoto("BORD1", nombre="Borde 1", sector="Energy", industria="Banks - Regional",
                    market_cap_usd=2_000_000_000.0, precio=70.0000000001, max_52s=100.0,
                    per=0.999999999999, deuda_total=1e12, caja_total=1e12 - 1.0, ebitda=1.0,
                    ev_ebitda=-1.0),
        EmpresaFoto("BORD2", nombre="Borde 2", sector="Healthcare", industria="Tobacco",
                    market_cap_usd=10_000_000_000, precio=float("nan"), max_52s=float("inf"),
                    per=float("inf"), deuda_total=200.0, caja_total=100.0, ebitda=50.0,
                    crecimiento_ventas=0.0499999999999, roe=0.1499999999999),
        EmpresaFoto("BORD3", nombre="Borde 3", sector="Technology", industria="Software",
                    market_cap_usd=None, precio=10.0, max_52s=10.0, per=18.0,
                    deuda_total=0.0, caja_total=0.0, ebitda=0.0),
    ]
    empresas.extend(bordes)
    for i in range(n):
        def num(lo=-1.0, hi=50.0, con_dec=False):
            r = rng.random()
            if r < 0.18:
                return None
            if r < 0.20:
                return float("nan")
            val = round(rng.uniform(lo, hi), rng.choice([0, 1, 2, 4]))
            if con_dec and rng.random() < 0.2:
                return Decimal(str(val))
            return val

        cap_r = rng.random()
        if cap_r < 0.1:
            cap = None
        elif cap_r < 0.25:
            cap = 5_000_000_000  # empates de capitalización frecuentes
        elif cap_r < 0.35:
            cap = Decimal("5000000000")
        else:
            cap = rng.choice([10**7, 300 * 10**6, 2000 * 10**6, 10000 * 10**6,
                              rng.randint(10**6, 5 * 10**11)])
        empresas.append(EmpresaFoto(
            ticker=f"T{i:03d}",
            nombre=f"Empresa {i}",
            sector=rng.choice(SECTORES),
            industria=rng.choice(INDUSTRIAS),
            market_cap_usd=cap,
            precio=num(0.0, 200.0, True),
            max_52s=num(0.0, 250.0, True),
            per=num(-5.0, 60.0, True),
            dividend_yield_pct=num(0.0, 10.0, True),
            crecimiento_ventas=num(-0.5, 0.8, True),
            margen_operativo=num(-0.2, 0.6, True),
            roe=num(-0.3, 0.7, True),
            deuda_total=num(0.0, 5000.0, True),
            caja_total=num(0.0, 5000.0, True),
            ebitda=num(-500.0, 3000.0, True),
            pb=num(-1.0, 12.0, True),
            ev_ebitda=num(-5.0, 45.0, True),
            fcf_pct=num(-15.0, 25.0, True),
            roa=num(-0.1, 0.35, True),
            margen_neto=num(-0.2, 0.55, True),
            deuda_pn_pct=num(0.0, 350.0, True),
            liquidez_corriente=num(0.1, 5.0, True),
            payout_pct=num(0.0, 160.0, True),
            beta=num(0.0, 3.0, True),
            vs_sp_52s=num(-60.0, 120.0, True),
            volumen_usd_dia=num(0.0, 120.0, True),
            directivos_pct=num(0.0, 60.0, True),
            cortos_pct=num(0.0, 45.0, True),
            ventas_musd=num(0.0, 10000.0, True),
            beneficio_neto=num(-100.0, 500.0, True),
        ))
    return tuple(empresas)


def _generar_notas(rng: random.Random, empresas: tuple[EmpresaFoto, ...]) -> dict[str, NotasJev]:
    notas = {}
    for e in empresas:
        r = rng.random()
        if r < 0.12:
            continue
        if r < 0.25:
            # Empates exactos de nota, incluyendo valores que en decimal son periódicos.
            notas[e.ticker] = NotasJev(Decimal(3), Decimal(3), Decimal(3), Decimal(0))
        elif r < 0.32:
            notas[e.ticker] = NotasJev(Decimal(1), Decimal(3), Decimal(5), Decimal(0))
        elif r < 0.38:
            notas[e.ticker] = NotasJev(Decimal(0), Decimal(0), Decimal(0), Decimal(0))
        elif r < 0.45:
            notas[e.ticker] = NotasJev(
                Decimal("1.234"), Decimal("5.6789"), Decimal("0.1"), Decimal("8.99999"))
        else:
            notas[e.ticker] = NotasJev(*(
                Decimal(rng.randint(0, 900)) / Decimal(100) for _ in range(4)))
    return notas


def _generar_respuestas(rng: random.Random,
                        empresas: tuple[EmpresaFoto, ...]) -> dict[str, Respuesta]:
    resp = {}
    for e in empresas:
        if rng.random() < 0.35:
            continue
        resp[e.ticker] = Respuesta(rng.choice([True, False]),
                                   rng.choice(["alta", "media", "baja"]))
    return resp


def _regla_bd_prueba(umbral: float = 500.0) -> dict:
    fila = FilaRegla(
        clave="bd_ventas_test", tipo="numero", grupo="crecimiento",
        titulo_es="Ventas test", titulo_en="Test sales",
        frase_es="ventas >= {p}", frase_en="sales >= {p}",
        frase_parcial_es=None, frase_parcial_en=None,
        ayuda_es="ayuda", ayuda_en="help",
        definicion={"campo": "ventas_musd", "mayor": True, "unidad": "M$",
                    "minimo": 0, "maximo": 5000, "paso": 100, "defecto": umbral},
        activa=True,
    )
    return {"bd_ventas_test": construir(fila)}


def _regla_lista_prueba() -> dict:
    fila = FilaRegla(
        clave="bd_lista_test", tipo="empresas", grupo="sectores",
        titulo_es="Lista test", titulo_en="Test list",
        frase_es="en lista", frase_en="in list",
        frase_parcial_es=None, frase_parcial_en=None,
        ayuda_es="ayuda", ayuda_en="help",
        definicion={"empresas": ["BORD0", "T001", "T002", "T003", "T004"]},
        activa=True,
    )
    return {"bd_lista_test": construir(fila)}


def _comparar_seleccion(empresas, receta, notas, respuestas):
    real = seleccionar(empresas, receta, notas, respuestas)
    ref_filas, ref_pasan, ref_elegidas, ref_saltadas, ref_sin_peso, ref_caja = _seleccion_ref(
        empresas, receta, notas, respuestas)
    assert len(real.filas) == len(ref_filas)
    for rf, ef in zip(real.filas, ref_filas, strict=True):
        assert rf.ticker == ef[0].ticker
        assert rf.excluida == ef[3]
        assert rf.nota == ef[1]
        assert rf.nota_exacta == ef[6]
        assert rf.mejor_nota == ef[4]
        assert rf.respuesta == ef[5]
        if ef[2] is None:
            assert rf.fallo is None
        else:
            assert rf.fallo == ef[2]
            assert (rf.fallo == SIN_NOTAS) == (ef[2] == SIN_NOTAS)
            assert (rf.fallo == SIN_RESPUESTA) == (ef[2] == SIN_RESPUESTA)
    assert [f.ticker for f in real.pasan] == [f[0].ticker for f in ref_pasan]
    assert [(e.ticker, e.peso) for e in real.elegidas] == [
        (f[0].ticker, p) for f, p in ref_elegidas]
    assert [f.ticker for f in real.saltadas_por_sector] == [f[0].ticker for f in ref_saltadas]
    assert [f.ticker for f in real.sin_peso] == [f[0].ticker for f in ref_sin_peso]
    assert real.caja_pct == ref_caja
    assert candidatas_pregunta(empresas, receta, notas) == [
        f[0].ticker for f in _seleccion_ref(
            empresas,
            Receta(reglas=receta.reglas, excluidas=(),
                   pesos={**(dict.fromkeys(_NOTA_DE_PESO, 1)
                             if not any(receta.pesos[k] for k in _NOTA_DE_PESO)
                             else receta.pesos), "pregunta": 0},
                   n_empresas=receta.n_empresas, reparto=receta.reparto,
                   max_por_sector=receta.max_por_sector),
            notas, {})[1]]
    for t in [e.ticker for e in empresas[:8]] + ["NOEXISTE"]:
        d = diagnosticar(t, real, receta)
        assert d.estado in ("foto", "quitada", "sin_dato", "regla", "entra",
                            "sector", "sin_peso", "corte")
        assert str(explicar(t, real, receta))
    return real


def test_equivalencia_aleatoria_todas_las_variantes(monkeypatch):
    reglas_bd = {**_regla_bd_prueba(500.0), **_regla_lista_prueba()}
    previas = catalogo.reglas_de_datos()
    catalogo.registrar_de_datos(reglas_bd)
    preview_mod.olvidar_preview()
    try:
        reglas_disponibles = [
            {"clave": "grandes", "params": {}},
            {"clave": "medianas", "params": {}},
            {"clave": "pequenas", "params": {}},
            {"clave": "deuda", "params": {"anios": 2}},
            {"clave": "caja_neta", "params": {}},
            {"clave": "barata", "params": {"per": 18}},
            {"clave": "dividendo", "params": {"dividendo_pct": 2.5}},
            {"clave": "crecen", "params": {"crecimiento_pct": 5}},
            {"clave": "margen", "params": {"margen_pct": 15}},
            {"clave": "rentables", "params": {"roe_pct": 15}},
            {"clave": "castigadas", "params": {}},
            {"clave": "castigadas_pct", "params": {"p": 30}},
            {"clave": "sin_energia", "params": {}},
            {"clave": "sin_bancos", "params": {}},
            {"clave": "sin_tabaco", "params": {}},
            {"clave": "solo_chips", "params": {}},
            {"clave": "solo_sectores", "params": {"sectores": ["Technology", "Healthcare"]}},
            {"clave": "sin_sectores", "params": {"sectores": ["Energy"]}},
            {"clave": "pb", "params": {"p": 3}},
            {"clave": "ev_ebitda", "params": {"p": 12}},
            {"clave": "fcf", "params": {"p": 4}},
            {"clave": "roa", "params": {"p": 6}},
            {"clave": "margen_neto", "params": {"p": 10}},
            {"clave": "deuda_pn", "params": {"p": 100}},
            {"clave": "liquidez_corriente", "params": {"p": 1.5}},
            {"clave": "payout", "params": {"p": 70}},
            {"clave": "beta", "params": {"p": 1.2}},
            {"clave": "fuerza_sp", "params": {"p": 0}},
            {"clave": "liquidez", "params": {"p": 1}},
            {"clave": "directivos", "params": {"p": 5}},
            {"clave": "cortos", "params": {"p": 10}},
            {"clave": "tamano", "params": {"desde": 300, "hasta": 50000}},
            {"clave": "tamano", "params": {"desde": 300, "hasta": 5000000}},
            {"clave": "bd_ventas_test", "params": {"p": 1000}},
            {"clave": "bd_lista_test", "params": {"empresas": ["BORD0", "T001", "T002", "T003"]}},
        ]
        for seed in (1, 7, 42):
            rng = random.Random(seed)
            empresas = _generar_empresas(seed, n=90)
            notas = _generar_notas(rng, empresas)
            respuestas = _generar_respuestas(rng, empresas)
            casos = [
                # Sin reglas, con exclusiones y tope por sector.
                Receta(reglas=[], excluidas=("T001", "T002", "BORD0"),
                       pesos={"negocio": 5, "precio": 5, "deuda": 5, "pronto": 0, "pregunta": 0},
                       n_empresas=7, reparto="igual", max_por_sector=2),
                # Solo pregunta propia (y respuestas faltantes).
                Receta(reglas=[{"clave": "barata", "params": {"per": 25}}],
                       pesos={"negocio": 0, "precio": 0, "deuda": 0, "pronto": 0, "pregunta": 25},
                       n_empresas=5, reparto="nota", max_por_sector=0),
                # Múltiples reglas que suman + regla BD + menos de N pasando.
                Receta(reglas=[
                    {"clave": "solo_chips", "params": {}},
                    {"clave": "solo_sectores",
                     "params": {"sectores": ["Technology", "Healthcare"]}},
                    {"clave": "bd_ventas_test", "params": {"p": 500}},
                ], excluidas=("T010",),
                       pesos={"negocio": 25, "precio": 15, "deuda": 10, "pronto": 5,
                              "pregunta": 20},
                       n_empresas=10, reparto="nota", max_por_sector=1),
                # Lista cerrada con tamaño exacto.
                Receta(reglas=[
                    {"clave": "bd_lista_test",
                     "params": {"empresas": ["BORD0", "T001", "T002", "T003"]}},
                ], pesos={"negocio": 25, "precio": 25, "deuda": 25, "pronto": 25, "pregunta": 0},
                       n_empresas=4, reparto="igual", max_por_sector=0),
            ]
            # Mezcla aleatoria cubriendo las 32 reglas + las de BD.
            for r in reglas_disponibles:
                if r["clave"] == "solo_chips":
                    rs = [r]
                elif r["clave"] == "sin_sectores":
                    rs = [r, {"clave": "deuda", "params": {"anios": 2}}]
                else:
                    rs = [r]
                casos.append(Receta(
                    reglas=rs,
                    excluidas=tuple(rng.sample([e.ticker for e in empresas[:20]], 2)),
                    pesos={"negocio": 20, "precio": 20, "deuda": 20, "pronto": 20, "pregunta": 0},
                    n_empresas=rng.choice([3, 5, 7, 10]),
                    reparto=rng.choice(["igual", "nota"]),
                    max_por_sector=rng.choice([0, 1, 2]),
                ))

            for receta in casos:
                real = _comparar_seleccion(empresas, receta, notas, respuestas)
                assert stats.por_regla(empresas, receta, "es") == _por_regla_ref(
                    empresas, receta, "es")
                assert stats.por_regla(empresas, receta, "en") == _por_regla_ref(
                    empresas, receta, "en")
                # Verificar también `seleccionar_o_sin_pregunta`.
                s2, mot = seleccionar_o_sin_pregunta(empresas, receta, notas, respuestas)
                assert (mot is None) == (
                    receta.pesos["pregunta"] == 0
                    or all(t in respuestas for t in candidatas_pregunta(empresas, receta, notas)))
                assert len(s2.filas) == len(real.filas)

        # Verificar invalidación de caché al actualizar una regla en _DE_DATOS.
        emp = (EmpresaFoto("A", ventas_musd=600.0, market_cap_usd=1e9),
               EmpresaFoto("B", ventas_musd=1200.0, market_cap_usd=1e9))
        notas_ab = {t: NotasJev(Decimal(5), Decimal(5), Decimal(5), Decimal(5)) for t in ("A", "B")}
        rec = Receta(reglas=[{"clave": "bd_ventas_test", "params": {"p": 500}}],
                     pesos={"negocio": 25, "precio": 25, "deuda": 25, "pronto": 25, "pregunta": 0},
                     n_empresas=3, reparto="igual", max_por_sector=0)
        assert [e.ticker for e in seleccionar(emp, rec, notas_ab).elegidas] == ["A", "B"]
        # Misma clave y params, pero la definición de BD ahora apunta a otro campo (beneficio_neto).
        editada = construir(FilaRegla(
            clave="bd_ventas_test", tipo="numero", grupo="crecimiento",
            titulo_es="Ventas test", titulo_en="Test sales",
            frase_es="bn >= {p}", frase_en="ni >= {p}",
            frase_parcial_es=None, frase_parcial_en=None,
            ayuda_es="ayuda", ayuda_en="help",
            definicion={"campo": "beneficio_neto", "mayor": True, "unidad": "M$",
                        "minimo": 0, "maximo": 5000, "paso": 100, "defecto": 500},
            activa=True,
        ))
        catalogo.registrar_de_datos({**reglas_bd, "bd_ventas_test": editada})
        assert seleccionar(emp, rec, notas_ab).elegidas == ()
    finally:
        catalogo.registrar_de_datos(previas)
        preview_mod.olvidar_preview()


def test_preview_solo_elegidas_e_idioma_y_cache(monkeypatch):
    empresas = _generar_empresas(99, n=40)
    rng = random.Random(99)
    notas = _generar_notas(rng, empresas)
    ctx = Contexto(1, 1, False, empresas, notas)
    monkeypatch.setattr(preview_mod.estrategias, "contexto_de_referencia", lambda: ctx)
    monkeypatch.setattr(preview_mod.estrategias, "respuestas_sistema", lambda *_: {})
    monkeypatch.setattr(preview_mod._LIMITE_PREVIEW, "permitido", lambda _: True)
    preview_mod.olvidar_preview()
    ident = Identidad(uid="u1", aal="aal1", claims={})
    body = preview_mod.PreviewSeleccionIn(
        reglas=[{"clave": "barata", "params": {"per": 25}}],
        pesos={"negocio": 25, "precio": 25, "deuda": 25, "pronto": 25, "pregunta": 0},
        n_empresas=5, reparto="igual", max_por_sector=0, muro=True, ticker="BORD2",
    )
    tok = current_locale.set("es")
    try:
        es = preview_mod.previsualizar(body, ident, solo=None, db=None)
        solo_e = preview_mod.previsualizar(body, ident, solo="elegidas", db=None)
    finally:
        current_locale.reset(tok)
    tok = current_locale.set("en")
    try:
        en = preview_mod.previsualizar(body, ident, solo=None, db=None)
    finally:
        current_locale.reset(tok)
    assert solo_e.por_regla == [] and solo_e.perfil is None and solo_e.conocidas == []
    assert [e.ticker for e in solo_e.elegidas] == [e.ticker for e in es.elegidas]
    assert [e.ticker for e in en.elegidas] == [e.ticker for e in es.elegidas]
    assert en.por_regla[0]["detalle"] != es.por_regla[0]["detalle"]
    assert en.explicacion != es.explicacion


def test_texto_perezoso_y_seguridad_de_hilos():
    empresas = _generar_empresas(12, n=60)
    rng = random.Random(12)
    notas = _generar_notas(rng, empresas)
    receta = Receta(reglas=[{"clave": "grandes", "params": {}}],
                    pesos={"negocio": 25, "precio": 25, "deuda": 25, "pronto": 25, "pregunta": 0},
                    n_empresas=5, reparto="igual", max_por_sector=0)
    s = seleccionar(empresas, receta, notas)
    fallo_bord = s.fila("BORD0").fallo
    assert fallo_bord is not None
    assert fallo_bord != SIN_NOTAS
    assert fallo_bord != SIN_RESPUESTA
    assert fallo_bord.startswith("vale")
    assert presentar(fallo_bord, "en").startswith("it is worth")
    assert copy.copy(fallo_bord) == fallo_bord
    assert pickle.loads(pickle.dumps(fallo_bord)) == str(fallo_bord)
    assert hash(fallo_bord) == hash(str(fallo_bord))

    # Múltiples hilos calculando recetas distintas sobre la misma tupla inmutable.
    recetas = [
        Receta(reglas=[{"clave": "barata", "params": {"per": p}}],
               pesos={"negocio": 25, "precio": 25, "deuda": 25, "pronto": 25, "pregunta": 0},
               n_empresas=5, reparto="igual", max_por_sector=0)
        for p in (12, 15, 18, 22, 25, 30)
    ]

    def correr(r: Receta):
        sel = seleccionar(empresas, r, notas)
        pr = stats.por_regla(empresas, r, "es")
        return ([e.ticker for e in sel.elegidas], pr[0]["sola"])

    esperados = [correr(r) for r in recetas]
    preview_mod.olvidar_preview()
    with ThreadPoolExecutor(max_workers=6) as pool:
        resultados = list(pool.map(correr, recetas * 4))
    assert resultados == esperados * 4


def test_per_desconocido_y_metricas_coinciden():
    empresas = _generar_empresas(5, n=50)
    for e in empresas:
        val = stats.numero(e.per)
        dec = a_decimal(e.per)
        if dec is None:
            assert val is None
        else:
            assert val == float(dec)
            assert per_desconocido(val) == per_desconocido(dec)
    # Verificar que la caché de métricas base devuelve copia (mutarla no contamina).
    sel = seleccionar(empresas, Receta(
        reglas=[], pesos={"negocio": 25, "precio": 25, "deuda": 25, "pronto": 25, "pregunta": 0},
        n_empresas=5, reparto="igual", max_por_sector=0), {})
    p1, _ = stats.perfil_y_avisos(empresas, sel, Receta(
        reglas=[], pesos={"negocio": 25, "precio": 25, "deuda": 25, "pronto": 25, "pregunta": 0},
        n_empresas=5, reparto="igual", max_por_sector=0), 0)
    original_per = p1["mercado"]["per"]
    p1["mercado"]["per"] = -999
    p2, _ = stats.perfil_y_avisos(empresas, sel, Receta(
        reglas=[], pesos={"negocio": 25, "precio": 25, "deuda": 25, "pronto": 25, "pregunta": 0},
        n_empresas=5, reparto="igual", max_por_sector=0), 0)
    assert p2["mercado"]["per"] == original_per
    assert len(CATALOGO) >= 30
