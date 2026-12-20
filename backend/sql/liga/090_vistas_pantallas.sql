-- liga_090 · Vistas de solo lectura para que el rol anonimo calcule las pantallas sin tocar las tablas del escaneo.
-- Solo columnas minimas: sin datos de usuarios, solo conteos agregados por ticker.
set lock_timeout = '5s'; set statement_timeout = '30s';

create view liga.v_pantallas_escaneos as
    select id, scan_at, foto_id
    from public.scan_runs
    where decide = true and error is null;

create view liga.v_pantallas_escaneadas as
    select id, scan_run_id, ticker, sector,
           jev_fundamentals, jev_fundamentals_conf,
           jev_valuation, jev_valuation_conf,
           jev_financing, jev_financing_conf,
           jev_catalyst, jev_catalyst_conf
    from public.scan_audit
    where jev_fundamentals is not null and jev_valuation is not null
      and jev_financing is not null and jev_catalyst is not null;

create view liga.v_pantallas_fundamentales as
    select id, foto_id, ticker, name, sector, industry,
           pe_trailing, price, market_cap_usd, metricas
    from public.fundamentals_snapshot;

create view liga.v_pantallas_posiciones as
    select i.jornada_id, p.ticker,
           count(*) as veces,
           count(distinct i.estrategia_id) as estrategias
    from liga.posiciones p
    join liga.inscripciones i on i.id = p.inscripcion_id
    group by i.jornada_id, p.ticker;

create view liga.v_pantallas_totales as
    select i.jornada_id,
           count(*) as filas,
           count(distinct p.ticker) as empresas,
           count(distinct i.id) as inscripciones
    from liga.posiciones p
    join liga.inscripciones i on i.id = p.inscripcion_id
    group by i.jornada_id;

grant select on liga.v_pantallas_escaneos, liga.v_pantallas_escaneadas,
    liga.v_pantallas_fundamentales, liga.v_pantallas_posiciones,
    liga.v_pantallas_totales to anon, authenticated;
