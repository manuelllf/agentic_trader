-- liga_087 · Membresía del S&P 500 según el fichero diario de participaciones de SPY (State Street).
-- Cada fila mapea el ticker de la fuente al ticker de nuestro universo NASDAQ (formato y clases dobles).
-- La refresca el proceso de cierre del escaneo; si la descarga falla, el generador usa la última fecha guardada.
set lock_timeout = '5s'; set statement_timeout = '30s';

create table liga.membresia_sp500 (
  id bigint generated always as identity primary key,
  fuente text not null check (fuente = btrim(fuente) and char_length(fuente) between 1 and 32),
  fecha_corte date not null,
  ticker_fuente text not null check (ticker_fuente = btrim(ticker_fuente) and char_length(ticker_fuente) between 1 and 12),
  ticker_universo text not null check (ticker_universo = btrim(ticker_universo) and char_length(ticker_universo) between 1 and 12),
  nombre text,
  cusip text,
  creado_en timestamptz not null default now(),
  creado_por uuid default auth.uid() references auth.users (id) on delete set null,
  actualizado_en timestamptz,
  actualizado_por uuid references auth.users (id) on delete set null,
  unique (fuente, fecha_corte, ticker_fuente)
);
create index membresia_sp500_fecha on liga.membresia_sp500 (fecha_corte desc);
create trigger traza before update on liga.membresia_sp500
  for each row execute function liga.tocar_auditoria();

alter table liga.membresia_sp500 enable row level security;
revoke all on table liga.membresia_sp500 from public, anon, authenticated;
grant select on table liga.membresia_sp500 to anon, authenticated;
create policy leer on liga.membresia_sp500 for select to anon, authenticated using (true);
