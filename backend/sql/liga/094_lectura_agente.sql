-- 094 · Lectura externa para Alpha: un rol que solo lee la foto de fundamentales.
-- La contraseña del rol no va aquí: se pone aparte (`alter role vennett_lectura_agente password ...`).
set lock_timeout = '5s'; set statement_timeout = '30s';

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'vennett_lectura_agente') then
    create role vennett_lectura_agente login noinherit;
  end if;
end $$;
alter role vennett_lectura_agente set default_transaction_read_only = on;
alter role vennett_lectura_agente set statement_timeout = '30s';

grant usage on schema public to vennett_lectura_agente;
grant select on public.scan_runs, public.fundamentals_snapshot to vennett_lectura_agente;

-- Las dos tablas tienen RLS: sin política el rol leería cero filas.
drop policy if exists lectura_agente on public.scan_runs;
create policy lectura_agente on public.scan_runs
  for select to vennett_lectura_agente using (true);
drop policy if exists lectura_agente on public.fundamentals_snapshot;
create policy lectura_agente on public.fundamentals_snapshot
  for select to vennett_lectura_agente using (true);
