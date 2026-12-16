-- agente_010 · La caja del agente al cierre de un día, para que la casa Alpha de la liga juegue con su caja.
-- Devuelve la parte del valor total que estaba en caja (0 a 1), o nulo si ese día no hay valor guardado.
-- Mismo rol de solo lectura y mismas condiciones que `foto_cartera` (agente_008).
set lock_timeout = '5s'; set statement_timeout = '30s';

create or replace function agente.caja_cartera(p_fecha date)
returns numeric
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select greatest(0, least(1, caja / nullif(caja + valor_posiciones, 0)))
  from agente.valor_diario where fecha = p_fecha
$$;

revoke all on function agente.caja_cartera(date) from public;
grant execute on function agente.caja_cartera(date) to vennett_lectura;
