-- liga_088 · La tabla de membresía del índice pasa a llamarse componentes_sp500, como se le llama en finanzas.
-- Solo renombra tabla, índices y restricciones; no toca los datos.
alter table liga.membresia_sp500 rename to componentes_sp500;
alter index liga.membresia_sp500_fecha rename to componentes_sp500_fecha;
alter table liga.componentes_sp500 rename constraint membresia_sp500_pkey to componentes_sp500_pkey;
alter table liga.componentes_sp500 rename constraint membresia_sp500_fuente_fecha_corte_ticker_fuente_key
  to componentes_sp500_fuente_fecha_corte_ticker_fuente_key;
alter sequence liga.membresia_sp500_id_seq rename to componentes_sp500_id_seq;
