-- liga_096 · Corrección del dividendo del último día de la última ronda cerrada. La tabla sigue
-- siendo de solo añadir, salvo la rentabilidad que rehace el proceso como sistema en la misma
-- transacción que la deja auditada: lo marca con un ajuste local de la transacción
-- (`app.corregir_resultados = '1'`). Sin ese distintivo, o sin ser el dueño, nada cambia.
-- Reversión: volver a apuntar el disparador a liga.solo_anadir() y borrar esta función.
set lock_timeout = '5s'; set statement_timeout = '30s';

create function liga.resultados_guarda() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and current_user = 'postgres'
     and current_setting('app.corregir_resultados', true) = '1'
     and new.inscripcion_id is not distinct from old.inscripcion_id
     and new.puntos is not distinct from old.puntos then
    return new;
  end if;
  raise exception '%.% es de solo añadir', tg_table_schema, tg_table_name
    using errcode = 'P0001';
end $$;

drop trigger solo_anadir on liga.resultados;
create trigger solo_anadir before update or delete on liga.resultados
  for each row execute function liga.resultados_guarda();
