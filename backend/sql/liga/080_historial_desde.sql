-- liga_080 · Fecha desde la que cuenta y se muestra el historial de una estrategia.
-- Sirve para ocultar el historial del Alpha anterior al agente vivo sin tocar `liga.resultados`
-- (tabla de solo añadir). La primera jornada del agente vivo es la 7 (`dia_base = 2026-12-04`).
set lock_timeout = '5s'; set statement_timeout = '30s';

alter table liga.estrategias add column if not exists historial_desde date;

update liga.estrategias
set historial_desde = date '2026-12-04'
where casa_clave = 'alpha' and historial_desde is null;

create or replace view liga.v_clasificacion with (security_invoker = 'true') as
select i.estrategia_id,
       j.temporada_id,
       (sum(r.puntos))::integer as puntos,
       (count(*))::integer as jornadas,
       (count(*) filter (where (r.puntos = 3)))::integer as ganadas,
       (count(*) filter (where (r.puntos = 1)))::integer as empatadas,
       (count(*) filter (where (r.puntos = 0)))::integer as perdidas,
       round(((exp(sum(ln(greatest(((1)::numeric + (r.rentabilidad / (100)::numeric)), 0.000000001)))) -
               exp(sum(ln(greatest(((1)::numeric + (j.sp_rentabilidad / (100)::numeric)), 0.000000001))))) * (100)::numeric), 4) as dif_sp
from liga.resultados r
join liga.inscripciones i on i.id = r.inscripcion_id
join liga.jornadas j on j.id = i.jornada_id
join liga.temporadas t on t.id = j.temporada_id
join liga.estrategias e on e.id = i.estrategia_id
where t.cuenta and j.estado = 'cerrada'
  and (e.historial_desde is null or j.dia_base >= e.historial_desde)
group by i.estrategia_id, j.temporada_id;
