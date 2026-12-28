"""Los dos pools juntos nunca abren más conexiones de las que admite Supabase."""

from app.db import LIMITE_POOL_SISTEMA, LIMITE_POOL_USUARIO

LIMITE_SUPABASE = 15
CANDADOS_A_LA_VEZ = 5  # diario, dividendo y cerrar anidados, omega_captura y uno manual


def test_los_pools_caben_en_el_limite_de_supabase() -> None:
    total = sum(lim["pool_size"] + lim["max_overflow"]
                for lim in (LIMITE_POOL_USUARIO, LIMITE_POOL_SISTEMA))
    assert total + CANDADOS_A_LA_VEZ <= LIMITE_SUPABASE
    assert LIMITE_POOL_USUARIO["max_overflow"] == 0
    assert LIMITE_POOL_SISTEMA["max_overflow"] == 0
