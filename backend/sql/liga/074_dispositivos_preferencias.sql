-- liga_074 · Dispositivos de la app nativa y preferencias de aviso. Un dispositivo es el token de
-- Expo Push de una instalación; cada cuenta tiene como mucho 5 (el tope vive en la base, así no
-- se salta con dos peticiones a la vez). Cada cuenta ve, crea, actualiza y borra solo lo suyo.
set lock_timeout = '5s'; set statement_timeout = '30s';

create table liga.dispositivos (
  id bigint generated always as identity primary key,
  usuario_id uuid not null references auth.users (id) on delete cascade,
  plataforma text not null check (plataforma in ('ios', 'android')),
  token text not null unique check (token ~ '^ExponentPushToken\[.{10,200}\]$'),
  ultimo_visto timestamptz not null default now(),
  creado_en timestamptz not null default now(),
  creado_por uuid default auth.uid() references auth.users (id) on delete set null,
  actualizado_en timestamptz,
  actualizado_por uuid references auth.users (id) on delete set null
);
create index dispositivos_usuario on liga.dispositivos (usuario_id);

create or replace function liga.tope_dispositivos()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('liga.dispositivos:' || new.usuario_id::text));
  if (select count(*) from liga.dispositivos where usuario_id = new.usuario_id) >= 5 then
    raise exception 'tope de dispositivos alcanzado' using errcode = 'check_violation';
  end if;
  return new;
end
$$;
revoke execute on function liga.tope_dispositivos() from public;

create trigger tope before insert on liga.dispositivos
  for each row execute function liga.tope_dispositivos();
create trigger traza before update on liga.dispositivos
  for each row execute function liga.tocar_auditoria();

alter table liga.dispositivos enable row level security;
revoke all on table liga.dispositivos from public, anon, authenticated;
grant select, insert, delete on table liga.dispositivos to authenticated;
grant update (ultimo_visto) on table liga.dispositivos to authenticated;

create policy propio_lee on liga.dispositivos for select to authenticated
  using (usuario_id = (select auth.uid()));
create policy propio_crea on liga.dispositivos for insert to authenticated
  with check (usuario_id = (select auth.uid()));
create policy propio_visto on liga.dispositivos for update to authenticated
  using (usuario_id = (select auth.uid())) with check (usuario_id = (select auth.uid()));
create policy propio_borra on liga.dispositivos for delete to authenticated
  using (usuario_id = (select auth.uid()));

create table liga.preferencias_avisos (
  usuario_id uuid primary key references auth.users (id) on delete cascade,
  cartera_lista boolean not null default true,
  cambios_cierran boolean not null default true,
  resumen_cierre boolean not null default true,
  incidencias boolean not null default true,
  creado_en timestamptz not null default now(),
  creado_por uuid default auth.uid() references auth.users (id) on delete set null,
  actualizado_en timestamptz,
  actualizado_por uuid references auth.users (id) on delete set null
);

create trigger traza before update on liga.preferencias_avisos
  for each row execute function liga.tocar_auditoria();

alter table liga.preferencias_avisos enable row level security;
revoke all on table liga.preferencias_avisos from public, anon, authenticated;
grant select, insert on table liga.preferencias_avisos to authenticated;
grant update (cartera_lista, cambios_cierran, resumen_cierre, incidencias)
  on table liga.preferencias_avisos to authenticated;

create policy propias_lee on liga.preferencias_avisos for select to authenticated
  using (usuario_id = (select auth.uid()));
create policy propias_crea on liga.preferencias_avisos for insert to authenticated
  with check (usuario_id = (select auth.uid()));
create policy propias_cambia on liga.preferencias_avisos for update to authenticated
  using (usuario_id = (select auth.uid())) with check (usuario_id = (select auth.uid()));
