-- liga_093 · Seguimiento F3: ventas y dividendos junto a las compras en liga.compras.
-- Las filas existentes son compras (tipo por defecto). El código ya desplegado sigue
-- funcionando: inserta sin tipo ni importe y lee las mismas columnas de siempre.
-- Con tipo='dividendo' no hay acciones ni precio: el importe cobrado va en importe.
set lock_timeout = '5s'; set statement_timeout = '30s';

alter table liga.compras
  add column tipo text not null default 'compra'
    check (tipo in ('compra', 'venta', 'dividendo')),
  add column importe numeric(18,6) check (importe is null or importe > 0);

alter table liga.compras
  alter column acciones drop not null,
  alter column precio drop not null;

alter table liga.compras
  drop constraint compras_acciones_check,
  drop constraint compras_precio_check,
  add constraint compras_acciones_check check (acciones is null or acciones > 0),
  add constraint compras_precio_check check (precio is null or precio > 0),
  add constraint compras_tipo_datos check (
    (tipo in ('compra', 'venta') and acciones is not null and precio is not null and importe is null)
    or (tipo = 'dividendo' and acciones is null and precio is null and importe is not null)
  );
