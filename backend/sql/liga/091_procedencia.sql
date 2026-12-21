-- liga_091 · Procedencia de cada cuenta nueva (primera página, referente, utm, idioma y plataforma).
-- Solo se escribe una vez en la primera hora tras el alta; sin escritura directa desde clientes.
set lock_timeout = '5s'; set statement_timeout = '30s';

create table liga.procedencias (
  usuario_id uuid primary key references auth.users (id) on delete cascade,
  plataforma text not null check (plataforma in ('web', 'ios', 'android')),
  idioma text check (idioma in ('es', 'en')),
  ruta text check (ruta ~ '^/[a-z0-9/_-]{0,119}$'),
  referente text check (referente ~ '^[a-z0-9.-]{1,100}$'),
  utm_source text check (utm_source ~ '^[a-z0-9._-]{1,60}$'),
  utm_medium text check (utm_medium ~ '^[a-z0-9._-]{1,60}$'),
  utm_campaign text check (utm_campaign ~ '^[a-z0-9._-]{1,60}$'),
  creado_en timestamptz not null default now(),
  creado_por uuid default auth.uid() references auth.users (id) on delete set null,
  actualizado_en timestamptz,
  actualizado_por uuid references auth.users (id) on delete set null
);

create trigger traza before update on liga.procedencias
  for each row execute function liga.tocar_auditoria();

alter table liga.procedencias enable row level security;
revoke all on table liga.procedencias from public, anon, authenticated;
grant select on table liga.procedencias to authenticated;

create policy propio_lee on liga.procedencias for select to authenticated
  using (usuario_id = (select auth.uid()));
create policy admin_lee on liga.procedencias for select to authenticated
  using ((select liga.es_admin()));

create function liga.anotar_procedencia_de(p_uid uuid, p jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into liga.procedencias (
    usuario_id, plataforma, idioma, ruta, referente, utm_source, utm_medium, utm_campaign,
    creado_por
  )
  select f.id, p->>'plataforma', p->>'idioma', p->>'ruta', p->>'referente',
         p->>'utm_source', p->>'utm_medium', p->>'utm_campaign', f.id
  from liga.perfiles f
  where f.id = p_uid and f.creado > now() - interval '1 hour'
  on conflict (usuario_id) do nothing
$$;

create function liga.anotar_procedencia(p jsonb) returns void
language sql security definer set search_path = '' as $$
  select liga.anotar_procedencia_de(auth.uid(), p)
$$;

revoke all on function liga.anotar_procedencia_de(uuid, jsonb) from public, anon, authenticated;
revoke all on function liga.anotar_procedencia(jsonb) from public, anon;
grant execute on function liga.anotar_procedencia(jsonb) to authenticated;

-- Cada perfil con su procedencia (si existe) y la fuente calculada sin duplicar datos.
create view liga.v_admin_procedencia with (security_invoker = true) as
select p.id as usuario_id,
       p.creado,
       pr.plataforma,
       pr.idioma,
       pr.ruta,
       pr.referente,
       pr.utm_source,
       pr.utm_medium,
       pr.utm_campaign,
       case
         when pr.usuario_id is null then 'sin_dato'
         when pr.utm_source is not null then pr.utm_source
         when pr.referente is null or pr.referente = 'interno' then 'directo'
         when pr.referente ~ '(^|\.)google\.([a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})$' then 'google'
         when pr.referente in ('linkedin.com', 'lnkd.in')
           or pr.referente like '%.linkedin.com' then 'linkedin'
         when pr.referente in ('t.co', 'x.com', 'twitter.com')
           or pr.referente like '%.x.com'
           or pr.referente like '%.twitter.com' then 'x'
         else pr.referente
       end as fuente
from liga.perfiles p
left join liga.procedencias pr on pr.usuario_id = p.id
where (select liga.es_admin());

revoke all on liga.v_admin_procedencia from public, anon;
grant select on liga.v_admin_procedencia to authenticated;
