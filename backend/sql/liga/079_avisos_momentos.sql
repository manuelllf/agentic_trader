-- liga_079 · Tres avisos de momento (primer resultado, primera vez por debajo del S&P, informe de tres meses).
-- Salen en lugar del resumen de esa jornada y quedan en la lista de avisos como cualquier otro.
set lock_timeout = '5s'; set statement_timeout = '30s';

alter table liga.avisos drop constraint avisos_tipo_check;
alter table liga.avisos add constraint avisos_tipo_check check (tipo = any (array[
  'cartera_lista', 'quitadas_vaciadas', 'sin_pregunta', 'cambios_cierran', 'empieza',
  'resumen_semanal', 'resumen_cierre',
  'primer_resultado', 'bajo_sp', 'informe_tres_meses']));
