-- liga_083 · El cupo de las ligas privadas pasa a 250 por defecto y como máximo.
-- Las ligas ya creadas quedan también en 250.
set lock_timeout = '5s'; set statement_timeout = '30s';

alter table liga.ligas_privadas alter column cupo set default 250;
alter table liga.ligas_privadas drop constraint ligas_privadas_cupo_check;
alter table liga.ligas_privadas add constraint ligas_privadas_cupo_check check (cupo between 2 and 250);
update liga.ligas_privadas set cupo = 250 where cupo <> 250;
