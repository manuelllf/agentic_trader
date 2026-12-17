-- liga_081 · Permite resultados sin puntos al retirar el sistema de puntos 3/1/0.
-- Se conservan los datos antiguos, la restricción de valores y la vista `liga.v_clasificacion`.
set lock_timeout = '5s'; set statement_timeout = '30s';

alter table liga.resultados alter column puntos drop not null;
