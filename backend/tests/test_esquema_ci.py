"""El esquema de CI tiene que incluir la última migración. Si falla, regénéralo con
`scripts/generar_esquema_ci.sh`."""

from __future__ import annotations

import re
from pathlib import Path

from app.liga import copia

RAIZ = Path(__file__).resolve().parents[1]


def _ultima(carpeta: str) -> str:
    numeros = [re.match(r"\d+", f.name).group() for f in (RAIZ / "sql" / carpeta).glob("*.sql")
               if re.match(r"\d+", f.name)]
    return max(numeros, key=int)


def _marca(clave: str) -> str:
    texto = (RAIZ / "tests" / "esquema_ci.sql").read_text(encoding="utf-8")
    encontrada = re.search(rf"^-- {clave}: (\d+)$", texto, re.MULTILINE)
    assert encontrada, f"Falta la marca «{clave}» en tests/esquema_ci.sql"
    return encontrada.group(1)


def test_el_esquema_de_ci_incluye_la_ultima_migracion_de_la_liga() -> None:
    # El esquema puede incorporar cambios de BD cuyos scripts se conservan solo en local.
    assert int(_marca("migraciones-liga")) >= int(_ultima("liga")), (
        "Hay una migración nueva en sql/liga: ejecuta `bash scripts/generar_esquema_ci.sh`.")


def test_la_copia_declara_la_ultima_migracion_de_la_liga() -> None:
    # El manifiesto dice qué migraciones hacen falta antes de restaurar.
    assert copia.VERSION_ESQUEMA == int(_ultima("liga"))


def test_esquema_ci_refleja_082_terminos_v7() -> None:
    texto = (RAIZ / "tests" / "esquema_ci.sql").read_text(encoding="utf-8")
    funcion = re.search(
        r"CREATE FUNCTION liga\.version_terminos\(\).*?\$\$;", texto, re.DOTALL)
    assert funcion and "select '7'::text;" in funcion.group()


def test_esquema_ci_refleja_088_componentes_sp500() -> None:
    texto = (RAIZ / "tests" / "esquema_ci.sql").read_text(encoding="utf-8")
    assert "CREATE TABLE liga.componentes_sp500 (" in texto
    assert "ticker_universo text NOT NULL" in texto
    assert "create policy leer on liga.componentes_sp500" in texto.lower()
    assert "membresia_sp500" not in texto


def test_esquema_ci_refleja_090_vistas_pantallas() -> None:
    texto = (RAIZ / "tests" / "esquema_ci.sql").read_text(encoding="utf-8")
    assert int(_marca("migraciones-liga")) >= 90
    assert "CREATE TABLE liga.foto_publica (" not in texto
    assert "CREATE TABLE liga.pantallas_snapshot (" not in texto
    assert "CREATE TABLE liga.componentes_sp500 (" in texto
    assert "create policy leer on liga.componentes_sp500" in texto.lower()
    for vista in ("escaneos", "escaneadas", "fundamentales", "posiciones", "totales"):
        assert f"create view liga.v_pantallas_{vista} as" in texto
    assert "grant select on liga.v_pantallas_escaneos" in texto


def test_esquema_ci_refleja_085_seguimiento() -> None:
    texto = (RAIZ / "tests" / "esquema_ci.sql").read_text(encoding="utf-8")
    bajo = texto.lower()
    assert "create table liga.carteras_propias (" in bajo
    assert "create table liga.compras (" in bajo
    assert "create table liga.carteras_versiones (" in bajo
    assert "create table liga.listas_seguimiento (" in bajo
    assert "create table liga.listas_items (" in bajo
    # carteras_versiones es solo SELECT e INSERT para authenticated (sin UPDATE: B1).
    assert "grant select, insert on table liga.carteras_versiones to authenticated;" in bajo
    assert ("create policy propio_crea on liga.carteras_versiones "
            "for insert to authenticated" in bajo)


def test_esquema_ci_refleja_091_procedencia() -> None:
    texto = (RAIZ / "tests" / "esquema_ci.sql").read_text(encoding="utf-8")
    bajo = texto.lower()
    assert int(_marca("migraciones-liga")) >= 91
    assert "create table liga.procedencias (" in bajo
    assert "create policy propio_lee on liga.procedencias" in bajo
    assert "create policy admin_lee on liga.procedencias" in bajo
    assert "create function liga.anotar_procedencia_de(" in bajo
    assert "create function liga.anotar_procedencia(" in bajo
    assert "create view liga.v_admin_procedencia" in bajo
    assert "procedencias" in copia.TABLAS


def test_esquema_ci_refleja_093_seguimiento_movimientos() -> None:
    texto = (RAIZ / "tests" / "esquema_ci.sql").read_text(encoding="utf-8").lower()
    assert int(_marca("migraciones-liga")) >= 93
    assert "tipo text not null default 'compra'" in texto
    assert "constraint compras_tipo_datos check" in texto


def test_esquema_ci_refleja_092_nombres_referencia() -> None:
    texto = (RAIZ / "tests" / "esquema_ci.sql").read_text(encoding="utf-8").lower()
    assert "create view liga.v_pantallas_nombres_referencia as" in texto
    assert "grant select on liga.v_pantallas_nombres_referencia" in texto


def test_el_esquema_de_ci_incluye_la_ultima_migracion_de_saneamiento() -> None:
    assert int(_marca("migraciones-saneamiento")) >= int(_ultima("saneamiento")), (
        "Hay una migración nueva en sql/saneamiento: ejecuta `bash scripts/generar_esquema_ci.sh`.")


def test_esquema_ci_refleja_095_recuperacion_2fa() -> None:
    texto = (RAIZ / "tests" / "esquema_ci.sql").read_text(encoding="utf-8")
    bajo = texto.lower()
    assert int(_marca("migraciones-liga")) >= 95
    assert "create table liga.recuperaciones_2fa (" in bajo
    assert "recuperaciones_2fa_una_pendiente" in bajo
    assert "create policy propio_lee on liga.recuperaciones_2fa for select to authenticated" in bajo
    assert "grant select on table liga.recuperaciones_2fa to authenticated" in bajo


def test_esquema_ci_refleja_096_correccion_dividendo() -> None:
    texto = (RAIZ / "tests" / "esquema_ci.sql").read_text(encoding="utf-8")
    bajo = texto.lower()
    assert int(_marca("migraciones-liga")) >= 96
    assert "create function liga.resultados_guarda() returns trigger" in bajo
    assert "app.corregir_resultados" in bajo
    assert ("on liga.resultados for each row execute function "
            "liga.resultados_guarda();") in bajo


def test_esquema_ci_refleja_094_lectura_del_agente() -> None:
    texto = (RAIZ / "tests" / "esquema_ci.sql").read_text(encoding="utf-8")
    for tabla in ("scan_runs", "fundamentals_snapshot"):
        assert f"GRANT SELECT ON TABLE public.{tabla} TO vennett_lectura_agente;" in texto
        assert f"CREATE POLICY lectura_agente ON public.{tabla} FOR SELECT" in texto
