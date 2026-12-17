"""Restaura una copia del esquema `liga` (plan §8.5) generada por `GET /liga/admin/copia`
(`app.liga.copia.generar`): un `.tar.gz` con un CSV por tabla, en orden FK-safe, y un
`manifiesto.json`.

Se niega si el esquema `liga` de destino tiene alguna fila (nunca sobrescribe encima de datos
reales) y desactiva los disparadores mientras carga (`session_replication_role = replica`, como
hace `test_coste_ia.py` para limpiar `creditos_movimientos`, que es de solo añadir) para no
disparar `solo_anadir` ni las reglas de negocio de las filas a medio cargar.

Uso (desde `backend/`):
    uv run python scripts/restaurar_liga.py <copia.tar.gz> <DATABASE_URL>

Piensa que `DATABASE_URL` es Postgres con el esquema `liga` YA aplicado (`sql/liga/001..010`,
más `auth.users` de Supabase o su equivalente local) pero SIN datos: el sitio natural es una BD
de ensayo, nunca producción con algo dentro.
"""

from __future__ import annotations

import sys
import tarfile
from pathlib import Path

import psycopg

from app.liga.copia import TABLAS, TABLAS_BLOG


TABLAS_RESTAURACION = tuple(("liga", t) for t in TABLAS) + tuple(
    ("blog", t) for t in TABLAS_BLOG)


def _con_conflicto(cx: psycopg.Connection) -> list[str]:
    """Las tablas de `liga` que YA tienen filas: si hay alguna, no se restaura encima."""
    ocupadas = []
    for esquema, tabla in TABLAS_RESTAURACION:
        n = cx.execute(f"select count(*) from {esquema}.{tabla}").fetchone()[0]  # noqa: S608
        if n:
            ocupadas.append(f"{esquema}.{tabla}")
    return ocupadas


def restaurar(archivo: Path, database_url: str) -> None:
    with tarfile.open(archivo, mode="r:gz") as tar, psycopg.connect(database_url) as cx:
        ocupadas = _con_conflicto(cx)
        if ocupadas:
            raise SystemExit(
                "Los esquemas de destino ya tiene filas en: " + ", ".join(ocupadas) +
                ". Restaura solo sobre un esquema vacío.")
        try:
            miembros = set(tar.getnames())
            cx.execute("set session_replication_role = replica")
            for esquema, tabla in TABLAS_RESTAURACION:
                nombre = f"{tabla}.csv" if esquema == "liga" else f"blog.{tabla}.csv"
                if nombre not in miembros:
                    print(f"  (sin {nombre} en la copia, se salta)")
                    continue
                extraido = tar.extractfile(nombre)
                if extraido is None:
                    continue
                datos = extraido.read()
                with cx.cursor() as cur, cur.copy(
                    f"COPY {esquema}.{tabla} FROM STDIN (FORMAT csv, HEADER true)"  # noqa: S608
                ) as copy:
                    copy.write(datos)
                if esquema == "blog" and tabla in ("articulos", "suscriptores", "envios"):
                    cx.execute(
                        f"select setval(pg_get_serial_sequence('blog.{tabla}', 'id'), "
                        f"coalesce(max(id), 1), max(id) is not null) from blog.{tabla}")
                filas = max(0, datos.count(b"\n") - 1)
                print(f"  {tabla}: {filas} filas")
            cx.execute("set session_replication_role = origin")
        except Exception:
            cx.rollback()
            raise
        else:
            cx.commit()


def main() -> None:
    if len(sys.argv) != 3:
        print(__doc__)
        raise SystemExit(2)
    archivo, database_url = Path(sys.argv[1]), sys.argv[2]
    if not archivo.is_file():
        raise SystemExit(f"No existe el fichero: {archivo}")
    print(f"Restaurando {archivo} en {database_url.split('@')[-1]}…")
    restaurar(archivo, database_url)
    print("Hecho.")


if __name__ == "__main__":
    main()
