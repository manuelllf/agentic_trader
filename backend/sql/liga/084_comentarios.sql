-- liga_084 · Comentarios de la cuenta («Enviar comentarios» en Cuenta). Texto libre privado:
-- se guarda tal cual, sin estados ni publicación. Cada cuenta solo inserta y lee lo suyo;
-- la revisión la hace el panel con la clave de servicio, que no pasa por estas políticas.
set lock_timeout = '5s'; set statement_timeout = '30s';

create table liga.comentarios (
  id bigint generated always as identity primary key,
  usuario_id uuid not null references auth.users (id) on delete cascade,
  texto text not null check (char_length(btrim(texto)) between 1 and 2000),
  creado_en timestamptz not null default now()
);
create index comentarios_usuario on liga.comentarios (usuario_id);

alter table liga.comentarios enable row level security;
revoke all on table liga.comentarios from public, anon, authenticated;
grant select, insert on table liga.comentarios to authenticated;

create policy propio_lee on liga.comentarios for select to authenticated
  using (usuario_id = (select auth.uid()));
create policy propio_crea on liga.comentarios for insert to authenticated
  with check (usuario_id = (select auth.uid()));
