"""Conversor y registro anónimo con proveedor y sesiones falsos."""

import json
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.i18n import current_locale
from app.liga import intenciones, rutas_admin, rutas_ia
from app.liga.ia import propuesta
from app.liga.models import IntencionSinRegla


@pytest.mark.parametrize("idioma", ["es", "en"])
def test_respuesta_solo_con_palabras_propias_y_registro_anonimo(monkeypatch, idioma):
    db = MagicMock()
    usos = SimpleNamespace(con_uno_mas=lambda: SimpleNamespace(quedan=9))
    monkeypatch.setattr(propuesta, "fabrica_sistema", lambda: db)
    monkeypatch.setattr(propuesta.limites, "exigir_conversor_disponible",
                        lambda *args: (usos, "estrategia-privada"))
    monkeypatch.setattr(propuesta.catalogo_bd, "refrescar", lambda: None)
    monkeypatch.setattr(propuesta.estrategias, "nombres_de_la_foto", lambda: {})
    bruto = {"reglas": [], "nombre": "Nombre que debe ignorarse",
             "sin_aplicar": ["ÉTICA", "ética", "2+2 son 4"]}
    monkeypatch.setattr(propuesta.comun, "llamar_ia", lambda **kw: (json.dumps(bruto), None))
    monkeypatch.setattr(propuesta.comun, "registrar_llamada", lambda **kw: None)
    token = current_locale.set(idioma)
    try:
        salida = rutas_ia.convertir(rutas_ia.ConvertirIn(frase="algo con ética privada"),
                                    SimpleNamespace(uid="usuario-privado"))
    finally:
        current_locale.reset(token)
    assert "nombre" not in salida.model_dump()
    assert salida.sin_aplicar == ["ética"] and salida.interpretacion == []
    filas = db.add_all.call_args.args[0]
    assert [(f.intencion, f.tipo, f.regla) for f in filas] == [("ética", "no_disponible", None)]
    assert all(f.idioma == idioma and f.creado_por is None for f in filas)
    assert all(set(f.__dict__) - {"_sa_instance_state"} ==
               {"intencion", "tipo", "regla", "idioma", "creado_por"} for f in filas)
    db.commit.assert_called_once()
    db.close.assert_called_once()


def test_fallo_al_guardar_no_tumba_la_conversion():
    db = MagicMock()
    db.commit.side_effect = RuntimeError("caída de la base")
    intenciones.guardar([intenciones.Interpretacion("valor", "aproximada", "barata")],
                        "es", lambda: db)
    db.rollback.assert_called_once()
    db.close.assert_called_once()


def test_solo_exactas_no_abren_sesion():
    fabrica = MagicMock()
    intenciones.guardar([intenciones.Interpretacion("valor", "exacta", "barata")], "es", fabrica)
    fabrica.assert_not_called()


def test_agrupado_normaliza_y_cuenta():
    ahora = datetime.now(UTC)
    db = MagicMock()
    db.scalars.return_value.all.return_value = [
        IntencionSinRegla(intencion=texto, tipo=tipo, regla=regla, creado_en=fecha)
        for texto, tipo, regla, fecha in [
            (" ÉTICA ", "aproximada", "deuda", ahora - timedelta(days=2)),
            ("etica", "no_disponible", None, ahora - timedelta(days=1)),
            ("Ética", "no_disponible", None, ahora),
            ("otro", "aproximada", "beta", ahora),
        ]
    ]
    resultado = rutas_admin.listar_intenciones(dias=90, db=db)
    assert resultado[0] == {"intencion": "etica", "recuento": 3,
                            "tipo": "no_disponible", "regla": None,
                            "primera": ahora - timedelta(days=2), "ultima": ahora}
    assert resultado[1]["recuento"] == 1
    consulta = db.scalars.call_args.args[0]
    assert "creado_en >=" in str(consulta)
    assert any(getattr(r, "path", None) == "/liga/admin/intenciones" and r.dependencies
               for r in rutas_admin.router.routes)


def test_prompt_trae_las_reglas_con_sus_condiciones():
    prompt = propuesta.system_prompt()
    for clave in ("fcf", "payout", "beta", "margen", "rentables", "barata", "pb", "ev_ebitda",
                  "dividendo", "crecen", "deuda", "caja_neta", "tamano", "sin_bancos"):
        assert f"- {clave}:" in prompt
    assert '"nombre"' not in prompt
