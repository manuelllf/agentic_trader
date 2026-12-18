-- liga_085 · Seguimiento de la cuenta: carteras propias con sus compras y versiones de
-- posiciones, listas de seguimiento con sus items. Privado por cuenta, sin liga ni publicación;
-- cada cuenta solo lee, crea, edita y borra lo suyo, y en tablas hijas se resuelve por la padre.
set lock_timeout = '5s'; set statement_timeout = '30s';

create table liga.carteras_propias (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references auth.users (id) on delete cascade,
  nombre text not null check (char_length(btrim(nombre)) between 1 and 60),
  estrategia_id uuid references liga.estrategias (id) on delete set null,
  creada_en timestamptz not null default now()
);

create table liga.compras (
  id uuid primary key default gen_random_uuid(),
  cartera_id uuid not null references liga.carteras_propias (id) on delete cascade,
  ticker text not null check (ticker = btrim(ticker) and char_length(btrim(ticker)) between 1 and 12),
  acciones numeric(18,6) not null check (acciones > 0),
  precio numeric(18,6) not null check (precio > 0),
  fecha date not null,
  origen text not null default 'manual' check (origen in ('manual','importada')),
  hash_fila text,
  creada_en timestamptz not null default now()
);
create index compras_cartera on liga.compras (cartera_id);
create index compras_hash on liga.compras (hash_fila) where hash_fila is not null;

create table liga.carteras_versiones (
  id uuid primary key default gen_random_uuid(),
  cartera_id uuid not null references liga.carteras_propias (id) on delete cascade,
  vigente_desde date not null,
  posiciones jsonb not null default '[]'::jsonb,
  creada_en timestamptz not null default now()
);
create index carteras_versiones_cartera on liga.carteras_versiones (cartera_id, vigente_desde desc);

create table liga.listas_seguimiento (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references auth.users (id) on delete cascade,
  nombre text not null check (char_length(btrim(nombre)) between 1 and 60),
  creada_en timestamptz not null default now()
);

create table liga.listas_items (
  id uuid primary key default gen_random_uuid(),
  lista_id uuid not null references liga.listas_seguimiento (id) on delete cascade,
  ticker text not null,
  creada_en timestamptz not null default now(),
  unique (lista_id, ticker)
);

alter table liga.carteras_propias enable row level security;
revoke all on table liga.carteras_propias from public, anon, authenticated;
grant select, insert, update, delete on table liga.carteras_propias to authenticated;

create policy propio_lee on liga.carteras_propias for select to authenticated
  using (usuario_id = (select auth.uid()));
create policy propio_crea on liga.carteras_propias for insert to authenticated
  with check (usuario_id = (select auth.uid()));
create policy propio_edita on liga.carteras_propias for update to authenticated
  using (usuario_id = (select auth.uid()))
  with check (usuario_id = (select auth.uid()));
create policy propio_borra on liga.carteras_propias for delete to authenticated
  using (usuario_id = (select auth.uid()));

alter table liga.compras enable row level security;
revoke all on table liga.compras from public, anon, authenticated;
grant select, insert, update, delete on table liga.compras to authenticated;

create policy propio_lee on liga.compras for select to authenticated
  using (exists (
    select 1 from liga.carteras_propias c
    where c.id = cartera_id and c.usuario_id = (select auth.uid())
  ));
create policy propio_crea on liga.compras for insert to authenticated
  with check (exists (
    select 1 from liga.carteras_propias c
    where c.id = cartera_id and c.usuario_id = (select auth.uid())
  ));
create policy propio_edita on liga.compras for update to authenticated
  using (exists (
    select 1 from liga.carteras_propias c
    where c.id = cartera_id and c.usuario_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from liga.carteras_propias c
    where c.id = cartera_id and c.usuario_id = (select auth.uid())
  ));
create policy propio_borra on liga.compras for delete to authenticated
  using (exists (
    select 1 from liga.carteras_propias c
    where c.id = cartera_id and c.usuario_id = (select auth.uid())
  ));

alter table liga.carteras_versiones enable row level security;
revoke all on table liga.carteras_versiones from public, anon, authenticated;
grant select, insert on table liga.carteras_versiones to authenticated;

create policy propio_lee on liga.carteras_versiones for select to authenticated
  using (exists (
    select 1 from liga.carteras_propias c
    where c.id = cartera_id and c.usuario_id = (select auth.uid())
  ));
create policy propio_crea on liga.carteras_versiones for insert to authenticated
  with check (exists (
    select 1 from liga.carteras_propias c
    where c.id = cartera_id and c.usuario_id = (select auth.uid())
  ));

alter table liga.listas_seguimiento enable row level security;
revoke all on table liga.listas_seguimiento from public, anon, authenticated;
grant select, insert, update, delete on table liga.listas_seguimiento to authenticated;

create policy propio_lee on liga.listas_seguimiento for select to authenticated
  using (usuario_id = (select auth.uid()));
create policy propio_crea on liga.listas_seguimiento for insert to authenticated
  with check (usuario_id = (select auth.uid()));
create policy propio_edita on liga.listas_seguimiento for update to authenticated
  using (usuario_id = (select auth.uid()))
  with check (usuario_id = (select auth.uid()));
create policy propio_borra on liga.listas_seguimiento for delete to authenticated
  using (usuario_id = (select auth.uid()));

alter table liga.listas_items enable row level security;
revoke all on table liga.listas_items from public, anon, authenticated;
grant select, insert, update, delete on table liga.listas_items to authenticated;

create policy propio_lee on liga.listas_items for select to authenticated
  using (exists (
    select 1 from liga.listas_seguimiento l
    where l.id = lista_id and l.usuario_id = (select auth.uid())
  ));
create policy propio_crea on liga.listas_items for insert to authenticated
  with check (exists (
    select 1 from liga.listas_seguimiento l
    where l.id = lista_id and l.usuario_id = (select auth.uid())
  ));
create policy propio_edita on liga.listas_items for update to authenticated
  using (exists (
    select 1 from liga.listas_seguimiento l
    where l.id = lista_id and l.usuario_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from liga.listas_seguimiento l
    where l.id = lista_id and l.usuario_id = (select auth.uid())
  ));
create policy propio_borra on liga.listas_items for delete to authenticated
  using (exists (
    select 1 from liga.listas_seguimiento l
    where l.id = lista_id and l.usuario_id = (select auth.uid())
  ));
