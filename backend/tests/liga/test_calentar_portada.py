"""El precalentado llama a las rutas como funciones: tiene que darles valores ya resueltos."""

from contextlib import nullcontext

from fastapi.params import Param

from app.liga import rutas_publicas as rp


def test_calentar_no_pasa_parametros_sin_resolver(monkeypatch):
    import inspect

    real = inspect.signature(rp.clasificacion)
    vistas = []

    def clasificacion(**kw):
        llamada = real.bind(**kw)
        llamada.apply_defaults()
        vistas.append(llamada.arguments)

    monkeypatch.setattr(rp, "sesion_como", lambda _claims: nullcontext("db"))
    monkeypatch.setattr(rp, "clasificacion", clasificacion)
    monkeypatch.setattr(rp, "portada", lambda **_kw: None)
    rp.calentar_clasificacion_portada()
    assert len(vistas) == 1
    assert not [k for k, v in vistas[0].items() if isinstance(v, Param)]
