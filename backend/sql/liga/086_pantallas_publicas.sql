-- liga_086 · Copia pública mensual por ticker y snapshots precalculados de las pantallas públicas.
-- Solo lectura pública (la API los lee como anon); los escribe el proceso de cierre del escaneo
-- mensual. Sin LLM en petición ni agregados al vuelo.
set lock_timeout = '5s'; set statement_timeout = '30s';

create table liga.foto_publica (
  id bigint generated always as identity primary key,
  scan_run_id bigint not null,
  scan_at timestamptz not null,
  ticker text not null check (ticker = btrim(ticker) and char_length(ticker) between 1 and 12),
  nombre text,
  sector text,
  industria text,
  jev_fundamentals numeric(4,2) not null check (jev_fundamentals between 0 and 9),
  jev_fundamentals_conf numeric(4,3) check (jev_fundamentals_conf between 0 and 1),
  jev_valuation numeric(4,2) not null check (jev_valuation between 0 and 9),
  jev_valuation_conf numeric(4,3) check (jev_valuation_conf between 0 and 1),
  jev_financing numeric(4,2) not null check (jev_financing between 0 and 9),
  jev_financing_conf numeric(4,3) check (jev_financing_conf between 0 and 1),
  jev_catalyst numeric(4,2) not null check (jev_catalyst between 0 and 9),
  jev_catalyst_conf numeric(4,3) check (jev_catalyst_conf between 0 and 1),
  pesos jsonb not null check (jsonb_typeof(pesos) = 'object'),
  nota_combinada numeric(5,2) not null check (nota_combinada between 0 and 100),
  per double precision,
  per_percentil numeric(5,2) check (per_percentil between 0 and 100),
  capitalizacion_usd numeric(22,2),
  rango_cap integer check (rango_cap > 0),
  roe numeric(12,6),
  deuda_pn_pct numeric(12,4),
  margen_neto numeric(12,6),
  crecimiento_ventas numeric(12,6),
  caja_total numeric(24,2),
  deuda_total numeric(24,2),
  beneficio_neto numeric(24,2),
  creado_en timestamptz not null default now(),
  creado_por uuid default auth.uid() references auth.users (id) on delete set null,
  actualizado_en timestamptz,
  actualizado_por uuid references auth.users (id) on delete set null,
  unique (scan_run_id, ticker)
);
create index foto_publica_scan on liga.foto_publica (scan_run_id, scan_at desc);
create index foto_publica_ticker on liga.foto_publica (ticker, scan_at desc);
create trigger traza before update on liga.foto_publica
  for each row execute function liga.tocar_auditoria();

alter table liga.foto_publica enable row level security;
revoke all on table liga.foto_publica from public, anon, authenticated;
grant select on table liga.foto_publica to anon, authenticated;
create policy leer on liga.foto_publica for select to anon, authenticated using (true);

create table liga.pantallas_snapshot (
  clave text not null check (clave ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  scan_run_id bigint not null,
  scan_at timestamptz not null,
  slug_es text not null check (slug_es ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  slug_en text not null check (slug_en ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  resumen jsonb not null default '{}'::jsonb check (jsonb_typeof(resumen) = 'object'),
  miembros jsonb not null default '[]'::jsonb check (jsonb_typeof(miembros) = 'array'),
  filas_top jsonb not null default '[]'::jsonb check (jsonb_typeof(filas_top) = 'array'),
  entradas jsonb not null default '[]'::jsonb check (jsonb_typeof(entradas) = 'array'),
  salidas jsonb not null default '[]'::jsonb check (jsonb_typeof(salidas) = 'array'),
  creado_en timestamptz not null default now(),
  creado_por uuid default auth.uid() references auth.users (id) on delete set null,
  actualizado_en timestamptz,
  actualizado_por uuid references auth.users (id) on delete set null,
  primary key (clave, scan_run_id)
);
create index pantallas_snapshot_fecha on liga.pantallas_snapshot (scan_at desc);
create index pantallas_snapshot_slugs on liga.pantallas_snapshot (slug_es, slug_en);
create trigger traza before update on liga.pantallas_snapshot
  for each row execute function liga.tocar_auditoria();

alter table liga.pantallas_snapshot enable row level security;
revoke all on table liga.pantallas_snapshot from public, anon, authenticated;
grant select on table liga.pantallas_snapshot to anon, authenticated;
create policy leer on liga.pantallas_snapshot for select to anon, authenticated using (true);
