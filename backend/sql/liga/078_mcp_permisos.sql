-- liga_078: permisos por asistente OAuth (client_id) para crear borradores privados via MCP.
-- Tope de 20 filas por cuenta en la base con candado por usuario; cada cuenta solo toca lo suyo.
set lock_timeout = '5s'; set statement_timeout = '30s';

create table liga.mcp_permisos (
  usuario_id uuid not null references auth.users (id) on delete cascade,
  client_id text not null check (char_length(client_id) between 1 and 200),
  borradores boolean not null default false,
  creado_en timestamptz not null default now(),
  creado_por uuid default auth.uid() references auth.users (id) on delete set null,
  actualizado_en timestamptz,
  actualizado_por uuid references auth.users (id) on delete set null,
  primary key (usuario_id, client_id)
);

create or replace function liga.tope_mcp_permisos()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('liga.mcp_permisos:' || new.usuario_id::text));
  if not exists (
       select 1 from liga.mcp_permisos
       where usuario_id = new.usuario_id and client_id = new.client_id
     )
     and (select count(*) from liga.mcp_permisos where usuario_id = new.usuario_id) >= 20 then
    raise exception 'Como mucho 20 asistentes configurados por cuenta'
      using errcode = 'check_violation';
  end if;
  return new;
end
$$;
revoke execute on function liga.tope_mcp_permisos() from public;

create trigger tope before insert on liga.mcp_permisos
  for each row execute function liga.tope_mcp_permisos();
create trigger traza before update on liga.mcp_permisos
  for each row execute function liga.tocar_auditoria();

alter table liga.mcp_permisos enable row level security;
revoke all on table liga.mcp_permisos from public, anon, authenticated;
grant select, insert, delete on table liga.mcp_permisos to authenticated;
grant update (borradores) on table liga.mcp_permisos to authenticated;

create policy propio_lee on liga.mcp_permisos for select to authenticated
  using (usuario_id = (select auth.uid()));
create policy propio_crea on liga.mcp_permisos for insert to authenticated
  with check (usuario_id = (select auth.uid()));
create policy propio_cambia on liga.mcp_permisos for update to authenticated
  using (usuario_id = (select auth.uid())) with check (usuario_id = (select auth.uid()));
create policy propio_borra on liga.mcp_permisos for delete to authenticated
  using (usuario_id = (select auth.uid()));
