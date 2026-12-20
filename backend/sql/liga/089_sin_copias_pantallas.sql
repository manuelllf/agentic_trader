-- liga_089 · Las pantallas públicas se calculan al vuelo desde el escaneo; se retiran sus copias.
-- Sin tablas que mantener ni escribir al cerrar el escaneo.
set lock_timeout = '5s'; set statement_timeout = '30s';

drop table liga.pantallas_snapshot;
drop table liga.foto_publica;
