-- liga_092 · Nombres de referencia de la ultima tanda de cada universo, para que el rol
-- anonimo los lea sin tocar las tablas del escaneo (mismo patron que liga_090).
set lock_timeout = '5s'; set statement_timeout = '30s';

create view liga.v_pantallas_nombres_referencia as
    select ticker, name, 'universe_ticker' as universo
    from public.universe_ticker
    where name is not null and name <> ''
      and synced_at = (select max(synced_at) from public.universe_ticker)
    union all
    select ticker, name, 'nasdaq_snapshot_ticker' as universo
    from public.nasdaq_snapshot_ticker
    where name is not null and name <> ''
      and snapshot_at = (select max(snapshot_at) from public.nasdaq_snapshot_ticker);

grant select on liga.v_pantallas_nombres_referencia to anon, authenticated;
