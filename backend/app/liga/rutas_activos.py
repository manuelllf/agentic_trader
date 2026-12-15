"""Calculadora de activos, de solo lectura (`/liga/publico/activos`). Se cuelga del router público
(`rutas_publicas`), que pone el prefijo y la puerta `exigir_visible`.

Lee los cierres que ya guarda la recarga diaria: ninguna visita provoca una llamada a Yahoo, y este
módulo no importa `yfinance` (lo vigila `test_activos_sin_yahoo`). Los errores salen como
`{"detail": {"codigo": ...}}` con códigos estables: el texto lo pone la web en cada idioma."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import ValidationError

from app.liga import acceso, activos, gestion
from app.liga.activos import (
    ActivosOut,
    CatalogoOut,
    ConsultaActivos,
    EjemploOut,
    ErrorActivos,
    Moneda,
)
from app.liga.activos_catalogo import AJUSTE

# Peticiones de cálculo por IP y minuto; sube o baja aquí.
TOPE_CALCULOS_POR_MINUTO = 30
TOPE_LECTURAS_POR_MINUTO = 60
_limite_calculos = acceso.limite_por_ip(TOPE_CALCULOS_POR_MINUTO, ventana_s=60)
_limite_lecturas = acceso.limite_por_ip(TOPE_LECTURAS_POR_MINUTO, ventana_s=60)


def exigir_activa() -> None:
    """Interruptor del admin (`calculadora.activos.activa`): apagado, responde 503."""
    if not gestion._ajuste_booleano(AJUSTE, True):
        raise HTTPException(503, detail={"codigo": "calculadora_apagada"})


router = APIRouter(prefix="/activos", tags=["liga-activos"],
                   dependencies=[Depends(exigir_activa)])


def _consulta(ticker: str | None = Query(None, max_length=32),
              compra: str | None = Query(None, max_length=10),
              venta: str | None = Query(None, max_length=10),
              importe: str | None = Query(None, max_length=24),
              moneda: str | None = Query(None, max_length=8)) -> ConsultaActivos:
    """Valida la entrada con pydantic y la devuelve en un único formato de error."""
    pedido = {"ticker": ticker, "compra": compra, "venta": venta, "importe": importe,
              "moneda": moneda}
    try:
        return ConsultaActivos.model_validate({k: v for k, v in pedido.items() if v is not None})
    except ValidationError as e:
        campos = sorted({str(err["loc"][0]) for err in e.errors() if err["loc"]})
        raise HTTPException(422, detail={"codigo": "entrada_invalida", "campos": campos}) from e


def _rechazo(e: ErrorActivos) -> HTTPException:
    return HTTPException(422, detail={"codigo": e.codigo, **e.detalle})


@router.get("/catalogo", response_model=CatalogoOut, dependencies=[Depends(_limite_lecturas)])
def catalogo() -> CatalogoOut:
    """Lo que se puede elegir: las mayores empresas y el S&P 500, con su primer día con datos."""
    return activos.lista_en_cache()


@router.get("/calculo", response_model=ActivosOut, dependencies=[Depends(_limite_calculos)])
def calculo(consulta: ConsultaActivos = Depends(_consulta)) -> ActivosOut:
    """Resultado de comprar `importe` del `ticker` en `compra` y venderlo en `venta`."""
    try:
        return activos.calcular(consulta)
    except ErrorActivos as e:
        raise _rechazo(e) from e


@router.get("/ejemplo", response_model=EjemploOut, dependencies=[Depends(_limite_lecturas)])
def ejemplo(moneda: Moneda = "EUR") -> EjemploOut:
    """El ejemplo fijo con el que la web arranca: con datos reales o `estado: sin_datos`."""
    return activos.ejemplo_en_cache(moneda)
