"""GET /liga/pantalla/*: una sesión y una transacción por pantalla, fallo por partes."""

from __future__ import annotations

from datetime import UTC, datetime
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.liga import rutas_pantalla as rpant


class _Db:
    def __init__(self, en_transaccion=True):
        self.en_transaccion = en_transaccion
        self.ejecutadas = []

    def in_transaction(self):
        return self.en_transaccion

    def rollback(self):
        self.en_transaccion = False

    def execute(self, sql, params=None):
        self.ejecutadas.append(str(sql))
        self.en_transaccion = True
        return SimpleNamespace(scalar=lambda: None)


def _portada_falsa():
    from app.liga.rutas_publicas import Portada

    return Portada.model_construct(
        temporada=None, proxima=None, en_juego=None, ultima_cerrada=None,
        jornada_en_juego=None, registro_abierto=True, apuntadas=0, inscritas_en_juego=0)


def _clasificacion_falsa():
    from app.liga.rutas_publicas import Clasificacion

    return Clasificacion.model_construct(
        temporada=None, total=0, jornada_provisional=None, sp_temporada=None,
        propias=False, filas=[], mias=[])


def _recientes_falsas():
    from app.liga.rutas_publicas import JornadasRecientesOut

    return JornadasRecientesOut(jornadas=[])


def test_pantalla_liga_anonima_y_error_aislado_por_parte(monkeypatch):
    monkeypatch.setattr(rpant.rp, "portada", lambda db=None, ident=None: _portada_falsa())
    monkeypatch.setattr(rpant.rp, "clasificacion",
                        lambda **_kw: (_ for _ in ()).throw(HTTPException(404, "no")))
    monkeypatch.setattr(rpant.rp, "jornadas_recientes",
                        lambda cuantas=10, db=None: _recientes_falsas())
    salida = rpant.pantalla_liga(db=_Db(), ident=None)
    volcado = salida.model_dump()
    assert volcado["portada"]["registro_abierto"] is True
    assert volcado["clasificacion"] == {"error": True, "codigo": "404", "mensaje": "no"}
    assert volcado["recientes"] == {"jornadas": []}


def test_pantalla_no_repone_la_sesion_a_mano(monkeypatch):
    # La identidad renace sola en cada transaccion (gancho after_begin): _parte no
    # ejecuta ningun setup sobre la sesion compartida, ni tras soltar la conexion.
    db = _Db(en_transaccion=False)
    monkeypatch.setattr(rpant.rp, "portada", lambda db=None, ident=None: _portada_falsa())
    monkeypatch.setattr(rpant.rp, "clasificacion", lambda **_kw: _clasificacion_falsa())
    monkeypatch.setattr(rpant.rp, "jornadas_recientes",
                        lambda cuantas=10, db=None: _recientes_falsas())
    rpant.pantalla_liga(db=db, ident=None)
    assert db.ejecutadas == []


def test_pantalla_mias_incluye_ficha_y_preview_de_la_primera(monkeypatch):
    from app.liga import rutas as rutas_mod
    from app.liga.rutas_estrategias import EscudoOut, EstrategiaOut

    estrategia = EstrategiaOut.model_construct(
        id="11111111-1111-1111-1111-111111111111", nombre="Primera",
        escudo=EscudoOut.model_construct(forma="x", dibujo="x", color1="c", color2="c",
                                         iniciales="P"),
        visibilidad="privada", declara_posiciones=None, destacable=False, estado="jugando",
        cada_dia_1=False, oculta=False, receta_id=7, opta_premio=False,
        creada=datetime.now(UTC), actualizada=datetime.now(UTC))
    yo = rutas_mod.Yo.model_construct(alias="ana", plan="gratis", puede_crear_liga=False,
                                    roles=[], admin=False, aal2=True)
    monkeypatch.setattr(rutas_mod, "yo", lambda db=None: yo)
    monkeypatch.setattr(rpant.re_, "mis_estrategias", lambda db=None: [estrategia])
    monkeypatch.setattr(rpant.re_, "_ventanas_de", lambda db=None, ids=None: {})
    monkeypatch.setattr(rpant.re_, "_cerrar_ventana", lambda db=None, ids=None, ventanas=None: [])
    monkeypatch.setattr(rpant.seg, "mis_seguimientos", lambda db=None: [])
    monkeypatch.setattr(rpant.borradores, "leer", lambda clave, db: None)
    monkeypatch.setattr(
        rpant.re_, "catalogo", lambda ampliado=False, estilos_nuevos=False: {"reglas": []})
    monkeypatch.setattr(rpant.rp, "portada", lambda db=None, ident=None: _portada_falsa())
    vistas = {}

    def clas_falsa(**kw):
        vistas["alias"] = kw.get("alias")
        return _clasificacion_falsa()

    monkeypatch.setattr(rpant.rp, "clasificacion", clas_falsa)
    from app.liga.rutas_estrategias import RecetaOut

    receta = RecetaOut.model_construct(
        id=7, idea="i", reglas=[{"clave": "tamano", "params": {}}], excluidas=[],
        catalogo_version=1, pregunta=None, pesos={"tamano": 1}, n_empresas=3,
        reparto="igual", max_por_sector=0, creada=datetime.now(UTC), nombres=None)
    from app.liga.rutas_estrategias import FichaOut

    ficha_falsa = FichaOut.model_construct(receta=receta)
    monkeypatch.setattr(rpant.re_, "ficha",
                        lambda id=None, ident=None, db=None: ficha_falsa)

    def preview_falsa(body=None, ident=None, solo=None, db=None):
        vistas["solo"] = solo
        vistas["idea"] = body.idea
        from app.liga.preview_seleccion import PreviewSeleccionOut

        return PreviewSeleccionOut.model_construct(estado="disponible", elegidas=[])

    monkeypatch.setattr(rpant.prev, "previsualizar", preview_falsa)
    monkeypatch.setattr(rpant.prev, "require_jugador", lambda ident=None, db=None: ident)
    ident = SimpleNamespace(uid="u1", aal="aal2", claims={})
    salida = rpant.pantalla_mias(db=_Db(), ident=ident)
    volcado = salida.model_dump()
    assert vistas["alias"] == "ana"
    assert vistas["solo"] == "elegidas" and vistas["idea"] == "i"
    assert volcado["ficha_primera"]["receta"]["id"] == 7
    assert volcado["preview_primera"]["estado"] == "disponible"
    assert volcado["borrador_nueva"] is None
    assert volcado["catalogo"] == {"reglas": []}


def test_la_primera_de_mias_es_la_que_la_pantalla_abre():
    def e(id_, estado, receta_id):
        return SimpleNamespace(id=id_, estado=estado, receta_id=receta_id)

    en_blanco, lista = e("blanco", "borrador", None), e("lista", "borrador", 4)
    apuntada, jugando = e("apuntada", "apuntada", 5), e("jugando", "jugando", 6)
    assert rpant._primera_visible([en_blanco, lista, apuntada, jugando]).id == "jugando"
    assert rpant._primera_visible([en_blanco, lista, apuntada]).id == "apuntada"
    assert rpant._primera_visible([en_blanco, lista]).id == "lista"
    assert rpant._primera_visible([en_blanco]) is None


@pytest.fixture(autouse=True)
def _sin_rate_preview(monkeypatch):
    monkeypatch.setattr(rpant.prev, "_LIMITE_PREVIEW",
                        SimpleNamespace(permitido=lambda uid: True), raising=False)
