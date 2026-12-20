-- agente_012 · Tarea semanal de exploración del universo (viernes tras el cierre).
set lock_timeout = '5s'; set statement_timeout = '30s';

alter table agente.ejecuciones drop constraint ejecuciones_tarea_check;
alter table agente.ejecuciones add constraint ejecuciones_tarea_check
  check (tarea in ('vigia_previo', 'ejecucion', 'preparacion', 'despertar', 'consolidacion',
                   'exploracion'));
