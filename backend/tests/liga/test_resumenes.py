"""Resúmenes con correo y sesiones simulados, sin llamadas de red."""

from contextlib import nullcontext
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from app import correo
from app.i18n import translate
from app.liga import resumenes, rutas_avisos, rutas_gestion
from app.liga.auth import require_admin, require_usuario
from app.liga.db import db_usuario


class _Resultado:
    def __init__(self, filas=()):
        self.filas = list(filas)

    def scalars(self):
        return self

    def all(self):
        return self.filas

    def first(self):
        return self.filas[0] if self.filas else None

    def one_or_none(self):
        return self.first()

    def one(self):
        return self.filas[0]

    def scalar(self):
        return self.first()

    def scalar_one(self):
        return self.filas[0]


class _Db:
    def __init__(self, cuentas):
        self.cuentas = cuentas
        self.auditoria = []
        self.activo = True

    def execute(self, sql, params=None):
        consulta = str(sql)
        if "select id from liga.jornadas where estado = 'cerrada'" in consulta:
            return _Resultado([1])
        if 'pg_advisory' in consulta:
            return _Resultado()
        if 'select count(*) from liga.auditoria' in consulta:
            return _Resultado([len(self.auditoria)])
        if 'from liga.auditoria' in consulta:
            return _Resultado([a for a in self.auditoria
                               if a.objeto == params['o'] and a.accion == 'resumen.enviado'])
        if 'select p.id::text' in consulta:
            assert "r.rol = 'usuario'" in consulta
            assert 'p.baja_solicitada is null' in consulta
            return _Resultado([c['usuario_id'] for c in self.cuentas if c['activo']])
        if 'u.email' in consulta:
            c = next(c for c in self.cuentas if c['usuario_id'] == params['u'])
            return _Resultado([SimpleNamespace(idioma=c['idioma'], avisos_correo=c['activo'],
                                               correo_avisos=None, email=c['destino'])])
        if 'update liga.perfiles_privados' in consulta:
            assert 'auth.uid()' in consulta
            self.activo = params['a']
            return _Resultado()
        if 'select resumen_correo' in consulta:
            assert 'auth.uid()' in consulta
            return _Resultado([self.activo])
        raise AssertionError(consulta)

    def begin_nested(self):
        return nullcontext()

    def add(self, registro):
        self.auditoria.append(registro)

    def flush(self):
        pass

    def commit(self):
        pass

    def rollback(self):
        pass


def cuenta(n, activo=True, idioma='es'):
    return {'usuario_id': f'00000000-0000-0000-0000-{n:012d}', 'activo': activo,
            'idioma': idioma, 'destino': f'cuenta{n}@ejemplo.com'}


@pytest.fixture
def buzon(monkeypatch):
    enviados = []
    monkeypatch.setattr(correo, 'enviar', lambda destino, asunto, texto, html=None:
                        enviados.append((destino, asunto, texto, html)) or True)
    return enviados


@pytest.fixture
def datos(monkeypatch):
    valor = {'numero': 1, 'total': 52, 'estrategia': 'Ejemplo', 'rentabilidad': 2, 'sp': 1,
             'puesto_general': 3, 'ligas': [{'nombre': 'Amigos', 'puesto': 1}],
             'entran': ['AAPL'], 'salen': ['MSFT'], 'provisional': False}
    monkeypatch.setattr(resumenes, 'contenido', lambda *a: valor)
    return valor


def test_preferencia_y_un_envio_por_jornada(buzon, datos):
    db = _Db([cuenta(1, False), cuenta(2)])
    assert resumenes.enviar_lote(db, 'mensual', 1)['enviados'] == 1
    assert resumenes.enviar_lote(db, 'mensual', 1) == {
        'enviados': 0, 'pendientes': 0, 'omitidos': 1}
    assert resumenes.enviar_lote(db, 'mensual', 2)['enviados'] == 1
    assert {c[0] for c in buzon} == {'cuenta2@ejemplo.com'}
    esperado = 'Jornada 1 de 52: tu estrategia +2,00\u00a0% frente al S&P 500 (+1,00\u00a0%)'
    assert all(c[1] == esperado for c in buzon)


def test_lote_deja_pendientes(buzon, datos):
    db = _Db([cuenta(n) for n in range(3)])
    assert resumenes.enviar_lote(db, 'mensual', 1, limite=2) == {
        'enviados': 2, 'pendientes': 1, 'omitidos': 0}
    assert resumenes.enviar_lote(db, 'mensual', 1, limite=2) == {
        'enviados': 1, 'pendientes': 0, 'omitidos': 2}
    assert len(buzon) == 3


def test_cupo_compartido_entre_jornadas(buzon, datos):
    db = _Db([cuenta(n) for n in range(81)])
    assert resumenes.enviar_lote(db, 'mensual', 1)['enviados'] == 80
    assert resumenes.enviar_lote(db, 'mensual', 2)['enviados'] == 0
    assert len(buzon) == 80


@pytest.mark.parametrize('idioma', ['es', 'en'])
@pytest.mark.parametrize('tipo', ['mensual'])
def test_texto_descriptivo(buzon, datos, idioma, tipo):
    resumenes.enviar_lote(_Db([cuenta(1, idioma=idioma)]), tipo, 1)
    assert len(buzon) == 1
    assert buzon[0][1] == translate('correo_resumen_asunto_cifras', idioma, numero=1, total=52,
                                    rentabilidad='+2,00\u00a0%' if idioma == 'es' else '+2.00%',
                                    sp='+1,00\u00a0%' if idioma == 'es' else '+1.00%')
    for palabra in ('compra', 'vende', 'comprar', 'vender', 'buy', 'sell'):
        assert palabra not in (buzon[0][1] + buzon[0][2] + buzon[0][3]).lower()


def test_fallo_no_impide_siguiente(monkeypatch, buzon, datos):
    real = correo.enviar
    def enviar(destino, *args):
        if destino == 'cuenta1@ejemplo.com':
            raise RuntimeError('sin red')
        return real(destino, *args)
    monkeypatch.setattr(correo, 'enviar', enviar)
    assert resumenes.enviar_lote(_Db([cuenta(1), cuenta(2)]), 'mensual', 1) == {
        'enviados': 1, 'pendientes': 1, 'omitidos': 0}


def test_patch_preferencia(monkeypatch):
    app = FastAPI()
    app.include_router(rutas_avisos.router, prefix='/liga')
    db = _Db([])
    app.dependency_overrides[db_usuario] = lambda: db
    app.dependency_overrides[require_usuario] = lambda: SimpleNamespace(uid=cuenta(1)['usuario_id'])
    monkeypatch.setattr(rutas_avisos.avisos, 'dispositivos', lambda uid: [])
    cliente = TestClient(app)
    for activo in (False, True):
        respuesta = cliente.patch('/liga/avisos/resumen', json={'activo': activo})
        assert respuesta.status_code == 200
        assert respuesta.json()['resumen_correo'] is activo
        assert cliente.get('/liga/avisos').json()['resumen_correo'] is activo


def test_prueba_exige_admin_y_envia_solo_a_quien_llama(monkeypatch, buzon, datos):
    app = FastAPI()
    app.include_router(rutas_gestion.router_admin, prefix='/liga/admin')
    def denegar():
        raise HTTPException(403)
    app.dependency_overrides[require_admin] = denegar
    cliente = TestClient(app)
    assert cliente.post('/liga/admin/resumenes/prueba', json={'tipo': 'mensual'}).status_code == 403
    db = _Db([cuenta(1), cuenta(2)])
    app.dependency_overrides[require_admin] = lambda: SimpleNamespace(uid=cuenta(1)['usuario_id'])
    monkeypatch.setattr(resumenes, 'sesion', lambda fabrica: nullcontext(db))
    respuesta = cliente.post('/liga/admin/resumenes/prueba', json={'tipo': 'mensual'})
    assert respuesta.status_code == 200
    assert respuesta.json() == {'enviados': 1}
    assert [c[0] for c in buzon] == ['cuenta1@ejemplo.com']


@pytest.mark.parametrize('idioma', ['es', 'en'])
def test_traducciones(idioma):
    for sufijo in ('mensual_asunto', 'asunto_cifras', 'veredicto_gana', 'veredicto_pierde',
                   'veredicto_empata', 'intro', 'baja', 'rentabilidad',
                   'sp', 'puesto_general', 'puesto_liga', 'entran', 'salen', 'ninguna',
                   'estrategia', 'provisional'):
        clave = f'correo_resumen_{sufijo}'
        assert translate(clave, idioma, numero=1, total=52, nombre='Amigos',
                         rentabilidad='1', sp='2', puntos='3') != clave

@pytest.mark.parametrize('dos_jornadas', [False, True])
def test_contenido_de_cierre_compara_posiciones(monkeypatch, dos_jornadas):
    from datetime import date

    monkeypatch.setattr(resumenes, '_extremos', lambda *a: (None, None))

    jornada = SimpleNamespace(id=2, numero=2, total=52, temporada_id=1, estado='cerrada',
                              dia_base=date(2027, 2, 1), sp_rentabilidad=2)
    class DbContenido:
        def execute(self, sql, params=None):
            consulta = str(sql)
            if 'select j.*, t.n_jornadas as total' in consulta:
                return _Resultado([jornada])
            if 'e.nombre, i.id as iid' in consulta:
                return _Resultado([SimpleNamespace(eid='e1', nombre='Ejemplo', iid=20,
                                                   rentabilidad=5, idea='Mi idea')])
            if 'from liga.v_clasificacion' in consulta:
                return _Resultado([SimpleNamespace(eid='e1', creada=1, puntos=3, dif_sp=1,
                                                   _mapping={'eid': 'e1', 'creada': 1,
                                                             'puntos': 3, 'dif_sp': 1})])
            if 'select i.id from liga.inscripciones' in consulta:
                return _Resultado([20, 10] if dos_jornadas else [20])
            if 'select ticker' in consulta:
                return _Resultado(['ZZZ', 'AAA', 'KEEP'] if params['i'] == 20
                                  else ['OLD', 'KEEP'])
            if 'from liga.ligas_privadas' in consulta:
                return _Resultado([SimpleNamespace(id='l1', nombre='Amigos')])
            raise AssertionError(consulta)

    monkeypatch.setattr(resumenes.rutas_ligas, '_miembros', lambda *a: [SimpleNamespace(
        usuario_id='u1', estrategia_id='e1',
        _mapping={'liga_id': 'l1', 'usuario_id': 'u1', 'estrategia_id': 'e1',
                  'puntos': 3, 'dif_sp': 1, 'alias': 'ana', 'jornadas': 1})])
    resultado = resumenes.contenido(DbContenido(), 'u1', 'mensual', 2)
    assert resultado['total'] == 52
    assert resultado['rentabilidad'] == 5
    assert resultado['sp'] == 2
    assert resultado['provisional'] is False
    assert resultado['puesto_general'] == 1
    assert resultado['idea'] == 'Mi idea'
    assert resultado['ligas'] == [{'nombre': 'Amigos', 'puesto': 1}]
    assert resultado['entran'] == (['AAA', 'ZZZ'] if dos_jornadas else [])
    assert resultado['salen'] == (['OLD'] if dos_jornadas else [])


def test_correo_rechazado_queda_pendiente(monkeypatch, datos):
    db = _Db([cuenta(1)])
    monkeypatch.setattr(correo, 'enviar', lambda *a: False)
    assert resumenes.enviar_lote(db, 'mensual', 1) == {
        'enviados': 0, 'pendientes': 1, 'omitidos': 0}
    assert db.auditoria == []


def test_asunto_y_cifras_en_cada_idioma(buzon, datos):
    resumenes.enviar_lote(_Db([cuenta(1, idioma='es'), cuenta(2, idioma='en')]), 'mensual', 1)
    es, en = buzon
    assert es[1] == 'Jornada 1 de 52: tu estrategia +2,00\u00a0% frente al S&P 500 (+1,00\u00a0%)'
    assert en[1] == 'Round 1 of 52: your strategy +2.00% vs the S&P 500 (+1.00%)'
    assert 'Esta jornada le ganaste al S&P 500 por 1,00 pp.' in es[2]
    assert 'This round you beat the S&P 500 by 1.00 pp.' in en[2]
    assert 'Rentabilidad de la jornada: +2,00\u00a0%' in es[2]


def test_pierde_usa_menos_tipografico_y_empate(buzon, datos):
    datos.update(rentabilidad=-1.8, sp=-0.5)
    resumenes.enviar_lote(_Db([cuenta(1)]), 'mensual', 1)
    assert '\u22121,80\u00a0%' in buzon[0][1]
    assert 'quedaste 1,30 pp por debajo del S&P 500' in buzon[0][2]
    datos.update(rentabilidad=1.0, sp=1.0)
    resumenes.enviar_lote(_Db([cuenta(2)]), 'mensual', 2)
    assert 'igualaste al S&P 500' in buzon[1][2]


def test_sin_cifras_el_asunto_es_el_de_siempre(buzon, datos):
    datos.update(rentabilidad=None)
    resumenes.enviar_lote(_Db([cuenta(1)]), 'mensual', 1)
    assert buzon[0][1] == 'Cierre de la jornada 1 de 52 en Vennett'
    assert 'Sin datos' in buzon[0][2]


def test_extremos_dan_la_que_mas_suma_y_la_que_mas_resta(monkeypatch):
    from datetime import date
    from decimal import Decimal

    from app.precios import Cierre

    base, fin = date(2027, 2, 1), date(2027, 2, 5)
    monkeypatch.setattr(resumenes.datos_liga, 'posiciones', lambda db, ids: {
        7: [('XOM', Decimal('50')), ('EQNR', Decimal('50'))]})
    monkeypatch.setattr(resumenes.precios, 'series', lambda *a, **k: {
        'XOM': [Cierre(base, 100.0), Cierre(fin, 110.0)],
        'EQNR': [Cierre(base, 100.0), Cierre(fin, 96.0)]})
    monkeypatch.setattr(resumenes.estrategias, 'nombres_de_la_foto',
                        lambda tickers: {'XOM': 'Exxon Mobil Corporation', 'EQNR': 'Equinor ASA'})
    j = SimpleNamespace(dia_base=base, dia_fin=fin)
    mejor, peor = resumenes._extremos(None, 7, j)
    assert mejor == ('ExxonMobil', 5.0)
    assert peor == ('Equinor', -2.0)


def test_extremos_sin_cartera_o_sin_cierre_no_inventan(monkeypatch):
    from datetime import date

    j = SimpleNamespace(dia_base=date(2027, 2, 1), dia_fin=date(2027, 2, 5))
    monkeypatch.setattr(resumenes.datos_liga, 'posiciones', lambda db, ids: {7: []})
    assert resumenes._extremos(None, 7, j) == (None, None)
    from decimal import Decimal
    monkeypatch.setattr(resumenes.datos_liga, 'posiciones',
                        lambda db, ids: {7: [('XOM', Decimal('50'))]})
    monkeypatch.setattr(resumenes.precios, 'series', lambda *a, **k: {'XOM': []})
    assert resumenes._extremos(None, 7, j) == (None, None)


def test_el_correo_lleva_la_idea_y_lo_que_mas_sumo_y_resto(buzon, datos):
    datos.update(idea='Rentables y sin deuda', mejor=('ExxonMobil', 0.82), peor=('Equinor', -0.51))
    resumenes.enviar_lote(_Db([cuenta(1, idioma='es'), cuenta(2, idioma='en')]), 'mensual', 1)
    es, en = buzon
    assert 'Tu idea: «Rentables y sin deuda»' in es[2]
    assert 'Lo que más sumó: ExxonMobil +0,82\u00a0pp' in es[2]
    assert 'Lo que más restó: Equinor \u22120,51\u00a0pp' in es[2]
    assert 'Your idea: “Rentables y sin deuda”' in en[2]
    assert 'What added the most: ExxonMobil +0.82\u00a0pp' in en[2]
    assert 'Tu idea' in es[3] and 'ExxonMobil' in es[3]
