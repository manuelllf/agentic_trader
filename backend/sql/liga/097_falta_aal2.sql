-- liga_097 · A quien tiene un factor verificado se le exige el segundo paso en cada petición
-- (E4 de la tarjeta 20261226-producto-2fa-api-no-admin). `liga.falta_aal2()` lee el estado
-- fresco del factor en auth.mfa_factors y el `aal` del JWT de esta petición: no guarda nada
-- y quien entra ya en aal2 nunca falta, así que la puerta puede saltar la consulta en ese caso.
-- Segura de aplicar antes que el código (nadie la llama hasta que `require_usuario` lo haga).
-- Reversión: drop function liga.falta_aal2();
set lock_timeout = '5s'; set statement_timeout = '30s';

create or replace function liga.falta_aal2() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
      select 1 from auth.mfa_factors f
      where f.user_id = (select auth.uid()) and f.status = 'verified'
    )
    and coalesce((select auth.jwt() ->> 'aal'), '') <> 'aal2';
$$;

comment on function liga.falta_aal2() is
  'True si la cuenta tiene un factor verificado y esta sesión no llegó a aal2.';

-- Marca de confirmación del asistente MCP desde una sesión aal2 (E4, revisión): el token
-- OAuth es siempre aal1, así que la puerta deja pasar a un asistente con factor solo si su
-- permiso tiene esta marca. La escribe únicamente el servidor (sesión de sistema) desde el
-- nivel de la sesión que confirma: `authenticated` no tiene UPDATE sobre esta columna
-- (el grant de la 078 solo cubre `borradores`), así que ni el cliente ni un update directo
-- pueden ponerla. Idempotente.
alter table liga.mcp_permisos
  add column if not exists confirmado_aal2_en timestamptz;

-- Tampoco por INSERT: el grant de la 078 era de tabla e incluía la columna nueva, así que
-- un insert directo como la persona podía poner la marca. Pasa a grant por columnas (las
-- tres del consentimiento normal); la reversa es `grant insert on table
-- liga.mcp_permisos to authenticated` más revocar el grant por columnas.
revoke insert on table liga.mcp_permisos from authenticated;
grant insert (usuario_id, client_id, borradores) on table liga.mcp_permisos to authenticated;

comment on column liga.mcp_permisos.confirmado_aal2_en is
  'Momento en que la persona confirmó este asistente desde una sesión aal2; solo lo escribe el servidor.';

revoke all on function liga.falta_aal2() from public;
grant execute on function liga.falta_aal2() to authenticated;
